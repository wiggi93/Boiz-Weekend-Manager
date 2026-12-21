/// <reference path="../pb_data/types.d.ts" />

// "Wortzirkus" game logic. require()d INSIDE hook handlers (JSVM scope
// isolation). The wz_games row only changes through mutate() — a
// read-modify-write inside a transaction.
//
// Rules (played together in one room):
//   - Teams take turns; inside a team the performer rotates.
//   - Every turn has a mode: explain (5 forbidden words), draw (live on the
//     phone) or mime. Modes rotate per team over the modes chosen for the
//     Partie, so everybody gets a mix.
//   - The performer picks the difficulty (1/2/3 points), sees the term (may
//     swap it twice before the clock starts), then starts the clock.
//   - Guessed in time: the team gets the points. Forbidden word said in an
//     explain turn: the other teams call "Tabu!" and the turn is lost.
//   - Open rounds (optional, 2+ teams, about every 5th turn): everybody
//     guesses, the team that gets it first takes the points.
//   - First team to reach the target wins (or the host ends the Partie;
//     places by points). One team = co-op, just for fun.

const MODES = ["explain", "draw", "mime"];
const SWAPS = 2;

function parseJson(record, field, fallback) {
  try {
    const s = record.getString(field);
    if (s) { const v = JSON.parse(s); if (v !== null && v !== undefined) return v; }
  } catch (_) {}
  return fallback;
}

const runningGame = (games) => { const g = games[games.length - 1]; return g && !g.finishedAt ? g : null; };
const currentTurn = (game) => { const t = game && game.turns && game.turns[game.turns.length - 1]; return t && !t.endedAt ? t : null; };
const teamById = (game, id) => (game.teams || []).find(t => t.id === id) || null;

function memberIds(app, eventId) {
  try { return app.findRecordsByFilter("event_members", "event = {:ev}", "", 500, 0, { ev: eventId }).map(m => m.getString("user")); }
  catch (_) { return []; }
}

function isHost(app, auth, eventId) {
  if (!auth) return false;
  if (auth.get("role") === "admin") return true;
  try {
    const ev = app.findRecordById("events", eventId);
    if (ev.get("createdBy") === auth.id) return true;
    const hosts = ev.get("hostUsers") || [];
    return Array.isArray(hosts) && hosts.indexOf(auth.id) !== -1;
  } catch (_) { return false; }
}

function clearCards(tx, eventId) {
  try { for (const c of tx.findRecordsByFilter("wz_cards", "event = {:ev}", "", 200, 0, { ev: eventId })) tx.delete(c); } catch (_) {}
}

// Plain SQL: no realtime delete events for hundreds of drawing chunks.
function clearStrokes(tx, eventId, keepTurn) {
  try {
    tx.db().newQuery("DELETE FROM wz_strokes WHERE event = {:ev} AND turn != {:t}").bind({ ev: eventId, t: keepTurn || "" }).execute();
  } catch (err) { console.log("[wz] clearStrokes:", err); }
}

// Next turn: team after `afterTeamId`, its next performer, its next mode.
function startTurn(game, afterTeamId, now) {
  const teams = game.teams || [];
  const i = afterTeamId ? teams.findIndex(t => t.id === afterTeamId) : -1;
  const ti = (i + 1) % teams.length;
  const team = teams[ti];
  const performer = team.members[(team.next || 0) % team.members.length];
  team.next = (team.next || 0) + 1;
  const modes = game.modes && game.modes.length ? game.modes : MODES;
  const mode = modes[((team.played || 0) + ti) % modes.length];
  team.played = (team.played || 0) + 1;
  const prev = game.turns[game.turns.length - 1];
  const open = !!game.open && teams.length > 1 && game.turns.length >= 2 && !(prev && prev.open) && Math.random() < 0.2;
  game.turns.push({
    id: String(Date.now()) + $security.randomString(5), team: team.id, performer, mode, open,
    phase: "pick", lvl: 0, swaps: 0, startedAt: now, goAt: null, endedAt: null,
  });
}

// Draw a term for the turn and hand it to everybody allowed to see it.
function dealCard(tx, eventId, games, game, turn, exclude) {
  const all = require(`${__hooks}/wz_words.js`).WZ_WORDS.filter(c => c[1] === turn.lvl);
  const used = {};
  for (const g of games) for (const t of (g.turns || [])) if (t.word) used[t.word] = true;
  for (const w of (exclude || [])) used[w] = true;
  let pool = all.filter(c => !used[c[0]]);
  if (!pool.length) pool = all.filter(c => (exclude || []).indexOf(c[0]) === -1);
  if (!pool.length) pool = all;
  const card = pool[Math.floor(Math.random() * pool.length)];
  clearCards(tx, eventId);
  const viewers = [turn.performer];
  if (turn.mode === "explain" && !turn.open) {
    for (const t of game.teams) if (t.id !== turn.team) for (const u of t.members) if (viewers.indexOf(u) === -1) viewers.push(u);
  }
  const col = tx.findCollectionByNameOrId("wz_cards");
  for (const u of viewers) {
    const r = new Record(col);
    r.set("event", eventId);
    r.set("turn", turn.id);
    r.set("user", u);
    r.set("word", card[0]);
    r.set("tabu", card[2] || []);
    tx.save(r);
  }
}

function placesOf(game) {
  const teams = game.teams || [];
  const s = game.scores || {};
  const places = {};
  for (const t of teams) places[t.id] = 1 + teams.filter(o => (s[o.id] || 0) > (s[t.id] || 0)).length;
  return places;
}

function finish(tx, eventId, game, now, reason) {
  game.finishedAt = now;
  const s = game.scores || {};
  let winner = null;
  if ((game.teams || []).length > 1) {
    const best = Math.max.apply(null, game.teams.map(t => s[t.id] || 0));
    const top = game.teams.filter(t => (s[t.id] || 0) === best);
    if (top.length === 1 && best > 0) winner = top[0].id;
  }
  game.result = { reason, winner, places: (game.teams || []).length > 1 ? placesOf(game) : null };
  clearCards(tx, eventId);
  clearStrokes(tx, eventId, "");
}

// Close the turn: publish the term, book points, maybe finish, else next.
function endTurn(tx, eventId, game, turn, now, outcome) {
  let card = null;
  try { card = tx.findFirstRecordByFilter("wz_cards", "turn = {:t} && user = {:u}", { t: turn.id, u: turn.performer }); } catch (_) {}
  if (card) { turn.word = card.getString("word"); turn.tabu = parseJson(card, "tabu", []); }
  turn.endedAt = now;
  turn.phase = "done";
  turn.result = outcome.result; // ok | fail | tabu | skip
  turn.winner = outcome.winner || null;
  turn.pts = outcome.winner ? turn.lvl : 0;
  if (outcome.winner) game.scores[outcome.winner] = (game.scores[outcome.winner] || 0) + turn.lvl;
  clearCards(tx, eventId);
  clearStrokes(tx, eventId, turn.mode === "draw" ? turn.id : "");
  if (game.target > 0 && outcome.winner && game.scores[outcome.winner] >= game.target) { finish(tx, eventId, game, now, "target"); return; }
  startTurn(game, turn.team, now);
}

function mutate(app, eventId, fn) {
  let out = null;
  app.runInTransaction((tx) => {
    let row;
    try { row = tx.findFirstRecordByFilter("wz_games", "event = {:ev}", { ev: eventId }); }
    catch (_) {
      row = new Record(tx.findCollectionByNameOrId("wz_games"));
      row.set("event", eventId);
      row.set("games", []);
      row.set("pointsPerPosition", [5, 3, 2, 1]);
    }
    const games = parseJson(row, "games", []);
    out = fn(games, row, tx) || {};
    if (out.error) return;
    row.set("games", games);
    tx.save(row);
  });
  return out;
}

function action(app, eventId, auth, a) {
  const host = isHost(app, auth, eventId);
  const members = memberIds(app, eventId);
  if (!host && members.indexOf(auth.id) === -1) return { error: "Du bist nicht in diesem Event.", status: 403 };
  const hostOnly = ["startGame", "skip", "finishGame", "deleteGame", "setPoints"];
  if (hostOnly.indexOf(a.action) !== -1 && !host) return { error: "Nur Hosts dürfen das.", status: 403 };

  const now = new Date().toISOString();
  let pushTo = null;

  const res = mutate(app, eventId, (games, row, tx) => {
    const game = runningGame(games);
    const turn = currentTurn(game);

    if (a.action === "startGame") {
      if (game) return { error: "Es läuft schon eine Partie." };
      const teams = (Array.isArray(a.teams) ? a.teams : []).map((t, i) => ({
        id: String((t && t.id) || `t${i + 1}`).slice(0, 20),
        name: String((t && t.name) || `Team ${i + 1}`).slice(0, 30),
        members: ((t && t.members) || []).filter(u => typeof u === "string" && members.indexOf(u) !== -1),
        next: 0, played: 0,
      })).filter(t => t.members.length > 0);
      if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
      if (teams.length > 6) return { error: "Höchstens 6 Teams." };
      if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
      const modes = MODES.filter(m => (Array.isArray(a.modes) ? a.modes : MODES).indexOf(m) !== -1);
      if (!modes.length) return { error: "Mindestens eine Spielart auswählen." };
      for (const t of teams) {
        for (let i = t.members.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = t.members[i]; t.members[i] = t.members[j]; t.members[j] = x; }
      }
      const scores = {};
      for (const t of teams) scores[t.id] = 0;
      const g = {
        id: String(Date.now()), startedAt: now, finishedAt: null, by: auth.id,
        teams, modes,
        seconds: Math.max(20, Math.min(180, Math.round(Number(a.seconds) || 60))),
        target: Math.max(0, Math.min(100, Math.round(Number(a.target) || 0))),
        open: !!a.open && teams.length > 1,
        scores, turns: [],
      };
      games.push(g);
      startTurn(g, null, now);
      pushTo = teams.reduce((l, t) => l.concat(t.members), []).filter(u => u !== auth.id);
      return { ok: true };
    }

    if (a.action === "setPoints") {
      row.set("pointsPerPosition", (Array.isArray(a.pointsPerPosition) ? a.pointsPerPosition : []).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 10));
      return { ok: true };
    }

    if (a.action === "deleteGame") {
      const idx = games.findIndex(g => g && g.id === a.gameId && g.finishedAt);
      if (idx === -1) return { error: "Partie nicht gefunden." };
      games.splice(idx, 1);
      return { ok: true };
    }

    if (!game) return { error: "Es läuft keine Partie." };

    if (a.action === "finishGame") {
      if (turn) game.turns.pop();
      if (!game.turns.length) { games.pop(); clearCards(tx, eventId); clearStrokes(tx, eventId, ""); return { ok: true }; }
      finish(tx, eventId, game, now, "host");
      return { ok: true };
    }

    if (!turn) return { error: "Gerade ist kein Zug offen." };
    if (a.turnId && a.turnId !== turn.id) return { error: "Der Zug ist schon vorbei." };
    const performer = auth.id === turn.performer;

    if (a.action === "skip") {
      endTurn(tx, eventId, game, turn, now, { result: "skip" });
      return { ok: true };
    }

    if (a.action === "pick") {
      if (!performer) return { error: "Du bist nicht dran.", status: 403 };
      if (turn.phase !== "pick") return { error: "Schwierigkeit steht schon." };
      const lvl = Math.round(Number(a.lvl));
      if ([1, 2, 3].indexOf(lvl) === -1) return { error: "Schwierigkeit 1, 2 oder 3." };
      turn.lvl = lvl;
      turn.phase = "ready";
      dealCard(tx, eventId, games, game, turn, []);
      return { ok: true };
    }

    if (a.action === "swap") {
      if (!performer) return { error: "Du bist nicht dran.", status: 403 };
      if (turn.phase !== "ready") return { error: "Nur bevor die Zeit läuft." };
      if ((turn.swaps || 0) >= SWAPS) return { error: "Keine Tauschkarten mehr." };
      let cur = "";
      try { cur = tx.findFirstRecordByFilter("wz_cards", "turn = {:t} && user = {:u}", { t: turn.id, u: turn.performer }).getString("word"); } catch (_) {}
      turn.swaps = (turn.swaps || 0) + 1;
      turn.skipped = (turn.skipped || []).concat(cur ? [cur] : []);
      dealCard(tx, eventId, games, game, turn, turn.skipped);
      return { ok: true };
    }

    if (a.action === "go") {
      if (!performer) return { error: "Du bist nicht dran.", status: 403 };
      if (turn.phase !== "ready") return { error: "Erst die Schwierigkeit wählen." };
      turn.phase = "run";
      turn.goAt = now;
      return { ok: true };
    }

    if (a.action === "tabu") {
      if (turn.mode !== "explain" || turn.open) return { error: "Tabu gibt's nur beim Erklären." };
      if (turn.phase !== "run") return { error: "Die Zeit läuft noch nicht." };
      const opponent = (game.teams || []).some(t => t.id !== turn.team && (t.members || []).indexOf(auth.id) !== -1);
      if (!opponent && !host) return { error: "Tabu rufen nur die anderen Teams.", status: 403 };
      turn.tabuBy = auth.id;
      endTurn(tx, eventId, game, turn, now, { result: "tabu" });
      return { ok: true };
    }

    if (a.action === "result") {
      if (!performer && !host) return { error: "Nur wer dran ist (oder der Host) wertet.", status: 403 };
      if (turn.phase !== "run") return { error: "Die Zeit läuft noch nicht." };
      let winner = null;
      if (a.ok) {
        winner = turn.open && a.team ? a.team : turn.team;
        if (!teamById(game, winner)) return { error: "Team nicht gefunden." };
      }
      endTurn(tx, eventId, game, turn, now, { result: a.ok ? "ok" : "fail", winner });
      return { ok: true };
    }

    return { error: "Unbekannte Aktion." };
  });

  if (!res.error && pushTo && pushTo.length) {
    try {
      require(`${__hooks}/push_lib.js`).notify(app, {
        users: pushTo, event: eventId, category: "game", actor: auth.id,
        title: "🎪 Wortzirkus startet", body: "Erklären, zeichnen, vormachen: schnapp dir dein Handy.",
        url: `/?event=${eventId}&goto=wortzirkus`, tag: `wz-${eventId}`,
      });
    } catch (err) { console.log("[wz] push:", err); }
  }
  return res;
}

// Guard for wz_strokes creates: only the drawing player of the running turn.
function checkStroke(app, auth, record) {
  if (!auth) return "Nicht angemeldet.";
  let row;
  try { row = app.findFirstRecordByFilter("wz_games", "event = {:ev}", { ev: record.getString("event") }); }
  catch (_) { return "Keine Partie."; }
  const turn = currentTurn(runningGame(parseJson(row, "games", [])));
  if (!turn || turn.id !== record.getString("turn")) return "Der Zug ist vorbei.";
  if (turn.mode !== "draw" || turn.phase !== "run") return "Gerade wird nicht gezeichnet.";
  if (turn.performer !== auth.id) return "Du zeichnest gerade nicht.";
  return "";
}

module.exports = { action, checkStroke };
