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
//   - The performer picks the difficulty (1/2/3 points per term), then starts
//     the clock. Until the time is up: guessed → points, next term; skipped →
//     next term, no points (at most SKIPS per turn). Forbidden word said in an explain turn: the
//     other teams call "Tabu!", the term doesn't count, next term.
//   - Time up: the performer says whether the last term still made it, then
//     the turn is over.
//   - Open rounds (optional, 2+ teams, about every 5th turn): everybody
//     guesses, the team that gets a term first takes its points.
//   - The current term lives in wz_cards under the card key `turnId.n`
//     (n = 1, 2, …); drawings in wz_strokes use the same key, so the board is
//     empty for every new term.
//   - First team to reach the target wins (or the host ends the Partie;
//     places by points). One team = co-op, just for fun.

const MODES = ["explain", "draw", "mime"];
const SKIPS = 3; // skips per turn
const GRACE_MS = 1500; // taps that left the phone right at the buzzer still count

// Key of the current term (cards + strokes). Turns from before multi-term
// play (no n) used the bare turn id.
const cardKey = (turn) => (turn.n ? `${turn.id}.${turn.n}` : turn.id);
const expired = (game, turn) => !!turn.goAt && Date.now() > Date.parse(turn.goAt) + (game.seconds || 60) * 1000 + GRACE_MS;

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
    phase: "pick", lvl: 0, n: 0, cards: [], startedAt: now, goAt: null, endedAt: null,
  });
}

// Draw the next term for the turn and hand it to everybody allowed to see it.
// Returns { word, tabu }.
function dealCard(tx, eventId, games, game, turn) {
  const all = require(`${__hooks}/wz_words.js`).WZ_WORDS.filter(c => c[1] === turn.lvl);
  const used = {};
  for (const g of games) for (const t of (g.turns || [])) {
    if (t.word) used[t.word] = true;
    for (const c of (t.cards || [])) used[c.w] = true;
  }
  const mine = {};
  for (const c of (turn.cards || [])) mine[c.w] = true;
  let pool = all.filter(c => !used[c[0]]);
  if (!pool.length) pool = all.filter(c => !mine[c[0]]); // catalog used up: repeats, but not within the turn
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
    r.set("turn", cardKey(turn));
    r.set("user", u);
    r.set("word", card[0]);
    r.set("tabu", card[2] || []);
    tx.save(r);
  }
  return { key: cardKey(turn), word: card[0], tabu: card[2] || [] };
}

function currentWord(tx, turn) {
  try { return tx.findFirstRecordByFilter("wz_cards", "turn = {:t} && user = {:u}", { t: cardKey(turn), u: turn.performer }).getString("word"); }
  catch (_) { return ""; }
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

// Close the turn (points are booked per term already), maybe finish, else
// next turn. The drawing of the last term stays for "Zeichnung ansehen".
function endTurn(tx, eventId, game, turn, now, reason) {
  turn.endedAt = now;
  turn.phase = "done";
  turn.result = reason; // time | skip | target
  turn.pts = (turn.cards || []).filter(c => c.res === "ok").length * turn.lvl;
  if (turn.mode === "draw" && turn.n) turn.drawKey = cardKey(turn);
  clearCards(tx, eventId);
  clearStrokes(tx, eventId, turn.mode === "draw" ? cardKey(turn) : "");
  if (reason === "target") { finish(tx, eventId, game, now, "target"); return; }
  startTurn(game, turn.team, now);
}

// Record the current term, then next term — or end the turn when the time
// is up (or the performer says it's the last one).
function resolveCard(tx, eventId, games, game, turn, now, entry, last) {
  entry.w = currentWord(tx, turn) || "?";
  turn.cards = (turn.cards || []).concat([entry]);
  if (entry.res === "ok") {
    game.scores[entry.team] = (game.scores[entry.team] || 0) + turn.lvl;
    if (game.target > 0 && game.scores[entry.team] >= game.target) { endTurn(tx, eventId, game, turn, now, "target"); return null; }
  }
  if (last || expired(game, turn)) { endTurn(tx, eventId, game, turn, now, "time"); return null; }
  turn.n = (turn.n || 0) + 1;
  return dealCard(tx, eventId, games, game, turn);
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
        target: Math.max(0, Math.min(300, Math.round(Number(a.target) || 0))),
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

    // Host: end the turn now. Terms already guessed keep their points.
    if (a.action === "skip") {
      endTurn(tx, eventId, game, turn, now, "skip");
      return { ok: true };
    }

    if (a.action === "pick") {
      if (!performer) return { error: "Du bist nicht dran.", status: 403 };
      if (turn.phase !== "pick" && turn.phase !== "ready") return { error: "Die Zeit läuft schon." };
      const lvl = Math.round(Number(a.lvl));
      if ([1, 2, 3].indexOf(lvl) === -1) return { error: "Schwierigkeit 1, 2 oder 3." };
      turn.lvl = lvl;
      turn.phase = "ready";
      return { ok: true };
    }

    if (a.action === "go") {
      if (!performer) return { error: "Du bist nicht dran.", status: 403 };
      if (turn.phase !== "ready") return { error: "Erst die Schwierigkeit wählen." };
      turn.phase = "run";
      turn.goAt = now;
      turn.n = 1;
      turn.cards = [];
      return { ok: true, card: dealCard(tx, eventId, games, game, turn) };
    }

    // The term on the table belongs to card n; a tap meant for an earlier
    // term (two phones at once) is dropped.
    if (["card", "tabu"].indexOf(a.action) !== -1) {
      if (turn.phase !== "run") return { error: "Die Zeit läuft noch nicht." };
      if (a.n && turn.n && Number(a.n) !== turn.n) return { error: "Schon beim nächsten Begriff." };
    }

    if (a.action === "card") {
      if (!performer && !host) return { error: "Nur wer dran ist (oder der Host) wertet.", status: 403 };
      let team = null;
      if (a.ok) {
        team = turn.open && a.team ? a.team : turn.team;
        if (!teamById(game, team)) return { error: "Team nicht gefunden." };
      }
      if (!a.ok && !a.last && (turn.cards || []).filter(c => c.res === "skip").length >= SKIPS) return { error: `Nur ${SKIPS}× überspringen pro Zug.` };
      const entry = a.ok ? { res: "ok", team } : { res: a.last ? "miss" : "skip" };
      const next = resolveCard(tx, eventId, games, game, turn, now, entry, !!a.last);
      return { ok: true, card: performer ? next : null };
    }

    if (a.action === "tabu") {
      if (turn.mode !== "explain" || turn.open) return { error: "Tabu gibt's nur beim Erklären." };
      const opponent = (game.teams || []).some(t => t.id !== turn.team && (t.members || []).indexOf(auth.id) !== -1);
      if (!opponent && !host) return { error: "Tabu rufen nur die anderen Teams.", status: 403 };
      resolveCard(tx, eventId, games, game, turn, now, { res: "tabu", by: auth.id }, false);
      return { ok: true };
    }

    return { error: "Unbekannte Aktion." };
  });

  if (!res.error && pushTo && pushTo.length) {
    try {
      require(`${__hooks}/push_lib.js`).notify(app, {
        users: pushTo, event: eventId, category: "game", actor: auth.id,
        title: "🎪 BoizTivity startet", body: "Erklären, zeichnen, vormachen: schnapp dir dein Handy.",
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
  if (!turn || cardKey(turn) !== record.getString("turn")) return "Der Zug ist vorbei.";
  if (turn.mode !== "draw" || turn.phase !== "run") return "Gerade wird nicht gezeichnet.";
  if (turn.performer !== auth.id) return "Du zeichnest gerade nicht.";
  return "";
}

module.exports = { action, checkStroke };
