/// <reference path="../pb_data/types.d.ts" />

// "Stichwort" game logic (v2: fixed board). require()d INSIDE hook handlers
// (JSVM scope isolation). The sw_games row only changes through mutate() — a
// read-modify-write inside a transaction, so parallel guesses can't clobber
// each other (PocketBase serialises write transactions).
//
// Rules:
//   - 25 words for the whole Partie. A secret key gives every word an owner:
//     a team, neutral, or the trap. 2 teams: 9 / 8 / 7 neutral / 1 trap
//     (the team with 9 starts); 3 teams 7/6/6/5/1; 4 teams 6/5/5/5/3/1.
//   - Every team has ONE clue giver for the whole Partie (they see the key
//     all the time); next Partie someone else gets the role.
//   - Clue = one word (not on/too close to an uncovered board word) + n.
//     The team may tip up to n+1 words. Own word: covered, go on. Other
//     team's or neutral word: covered, turn over. Trap: that team is out
//     (2 teams: the other one wins). Guessers may stop after one guess.
//   - A team wins as soon as all its words are covered (also by mistakes of
//     the others).
//   - One team = co-op (e.g. two people): 9 own words, 2 traps, 14 neutral,
//     win by covering all 9 within the turn limit.
//   - `local` ("Vor Ort"): everybody sits together, clues are said out loud.
//     No clue step, no n+1 check (the table counts); any player who isn't a
//     clue giver (or a host) covers the words the team names; no pushes.

const TRAP_COOP = 2;

const KEY_SPLIT = {
  1: { teams: [9], neutral: 14, trap: TRAP_COOP },
  2: { teams: [9, 8], neutral: 7, trap: 1 },
  3: { teams: [7, 6, 6], neutral: 5, trap: 1 },
  4: { teams: [6, 5, 5, 5], neutral: 3, trap: 1 },
};

function parseJson(record, field, fallback) {
  try {
    const s = record.getString(field);
    if (s) { const v = JSON.parse(s); if (v !== null && v !== undefined) return v; }
  } catch (_) {}
  return fallback;
}

const norm = (s) => String(s || "").normalize("NFC").trim().toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, "");

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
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

// Why a clue is not allowed, or "". Covered words don't count any more.
function clueProblem(word, words) {
  const w = String(word || "").trim();
  if (!w) return "Hinweis fehlt.";
  if (/\s/.test(w)) return "Nur ein Wort als Hinweis.";
  const n = norm(w);
  if (n.length < 2) return "Hinweis zu kurz.";
  for (const b of words) {
    const bn = norm(b);
    if (n === bn) return `„${b}" liegt auf dem Brett.`;
    if (bn.length >= 3 && n.length >= 3 && (n.indexOf(bn) !== -1 || bn.indexOf(n) !== -1)) return `Zu nah an „${b}" auf dem Brett.`;
  }
  return "";
}

const remainingOf = (game, teamId) =>
  (game.counts[teamId] || 0) - Object.keys(game.revealed || {}).filter(w => game.revealed[w] === teamId).length;

function nextTeam(game, afterTeamId) {
  const live = (game.teams || []).filter(t => !(game.out || []).includes(t.id));
  if (!live.length) return null;
  const i = live.findIndex(t => t.id === afterTeamId);
  return live[(i + 1) % live.length];
}

function startTurn(game, team, now, pushes) {
  const turn = { id: String(Date.now()) + $security.randomString(5), team: team.id, tipper: team.tipper, startedAt: now, clue: null, guesses: [], endedAt: null };
  game.turns.push(turn);
  const coop = (game.teams || []).length === 1;
  if (!game.local) pushes.push({
    users: [team.tipper],
    title: coop ? "🗝️ BoizNames: Nächster Hinweis" : "🗝️ BoizNames: Dein Team ist dran",
    body: coop ? `Zug ${game.turns.length} von ${game.turnLimit}: gib den nächsten Hinweis.` : "Gib deinem Team den nächsten Hinweis.",
    tag: `sw-${turn.id}`,
  });
}

// Places: winner 1st, then fewest words left; teams out via the trap last.
function finish(tx, eventId, game, now, winner, reason) {
  game.finishedAt = now;
  game.result = { winner: winner || null, reason };
  const teams = game.teams || [];
  if (teams.length > 1) {
    const sorted = teams.slice().sort((a, b) => {
      const rank = (t) => (t.id === winner ? -1000 : 0) + ((game.out || []).includes(t.id) ? 1000 : 0) + remainingOf(game, t.id);
      return rank(a) - rank(b);
    });
    const places = {};
    sorted.forEach((t, i) => {
      const prev = sorted[i - 1];
      const same = prev && prev.id !== winner && t.id !== winner
        && (game.out || []).includes(prev.id) === (game.out || []).includes(t.id)
        && remainingOf(game, prev.id) === remainingOf(game, t.id);
      places[t.id] = same ? places[prev.id] : i + 1;
    });
    game.result.places = places;
  } else {
    game.result.won = winner === teams[0].id;
    game.result.turns = game.turns.length;
  }
  // Publish the key and drop the secrets.
  try {
    const secs = tx.findRecordsByFilter("sw_secrets", "event = {:ev}", "", 100, 0, { ev: eventId });
    if (secs.length && game.v === 2) game.key = parseJson(secs[0], "key", {});
    for (const s of secs) tx.delete(s);
  } catch (_) {}
}

function endTurn(tx, eventId, game, turn, reason, now, pushes) {
  turn.endedAt = now;
  turn.end = reason;
  if (game.finishedAt) return;
  const coop = (game.teams || []).length === 1;
  if (coop && game.turns.length >= (game.turnLimit || 8)) { finish(tx, eventId, game, now, null, "limit"); return; }
  startTurn(game, coop ? game.teams[0] : nextTeam(game, turn.team), now, pushes);
}

function mutate(app, eventId, fn) {
  let out = null;
  app.runInTransaction((tx) => {
    let row;
    try { row = tx.findFirstRecordByFilter("sw_games", "event = {:ev}", { ev: eventId }); }
    catch (_) {
      row = new Record(tx.findCollectionByNameOrId("sw_games"));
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
  const pushes = [];

  const res = mutate(app, eventId, (games, row, tx) => {
    const game = runningGame(games);
    const turn = currentTurn(game);

    if (a.action === "startGame") {
      if (game) return { error: "Es läuft schon eine Partie." };
      const teams = (Array.isArray(a.teams) ? a.teams : []).map((t, i) => ({
        id: String((t && t.id) || `t${i + 1}`).slice(0, 20),
        name: String((t && t.name) || `Team ${i + 1}`).slice(0, 30),
        members: ((t && t.members) || []).filter(u => typeof u === "string" && members.indexOf(u) !== -1),
      })).filter(t => t.members.length > 0);
      if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
      if (teams.length > 4) return { error: "Höchstens 4 Teams." };
      if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
      // Clue giver: whoever had the role least often in earlier Partien.
      const count = {};
      for (const g of games) for (const t of (g.teams || [])) if (t.tipper) count[t.tipper] = (count[t.tipper] || 0) + 1;
      for (const t of teams) {
        const cands = shuffle(t.members.slice()).sort((x, y) => (count[x] || 0) - (count[y] || 0));
        t.tipper = cands[0];
      }
      shuffle(teams); // the first team gets the bigger share and starts
      const split = KEY_SPLIT[teams.length];
      const words = shuffle(require(`${__hooks}/sw_words.js`).SW_WORDS.slice()).slice(0, 25);
      const owners = [];
      teams.forEach((t, i) => { for (let k = 0; k < split.teams[i]; k++) owners.push(t.id); });
      for (let k = 0; k < split.neutral; k++) owners.push("neutral");
      for (let k = 0; k < split.trap; k++) owners.push("trap");
      shuffle(owners);
      const key = {};
      words.forEach((w, i) => { key[w] = owners[i]; });
      const counts = {};
      teams.forEach((t, i) => { counts[t.id] = split.teams[i]; });
      const g = {
        v: 2, id: String(Date.now()), startedAt: now, finishedAt: null, by: auth.id,
        teams, board: words, counts, revealed: {}, out: [], turns: [],
        turnLimit: teams.length === 1 ? Math.max(3, Math.min(20, Number(a.turnsPerTeam) || 8)) : null,
        local: !!a.local,
      };
      games.push(g);
      const col = tx.findCollectionByNameOrId("sw_secrets");
      for (const t of teams) {
        const sec = new Record(col);
        sec.set("event", eventId);
        sec.set("turn", g.id); // v2: one row per Partie and clue giver
        sec.set("user", t.tipper);
        sec.set("key", key);
        tx.save(sec);
      }
      startTurn(g, teams[0], now, pushes);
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
      if (game.v !== 2) {
        // Partie from the first version (changing board): just close it.
        if (turn) game.turns.pop();
        try { for (const s of tx.findRecordsByFilter("sw_secrets", "event = {:ev}", "", 100, 0, { ev: eventId })) tx.delete(s); } catch (_) {}
        if (!game.turns.length) games.pop(); else game.finishedAt = now;
        return { ok: true };
      }
      if (turn && !turn.guesses.length) game.turns.pop();
      else if (turn) { turn.endedAt = now; turn.end = "stop"; }
      if (!Object.keys(game.revealed || {}).length) {
        try { for (const s of tx.findRecordsByFilter("sw_secrets", "event = {:ev}", "", 100, 0, { ev: eventId })) tx.delete(s); } catch (_) {}
        games.pop();
        return { ok: true };
      }
      finish(tx, eventId, game, now, null, "host");
      return { ok: true };
    }

    if (game.v !== 2) return { error: "Das ist noch eine Partie der alten Version. Bitte beenden und neu starten." };
    if (!turn) return { error: "Gerade ist kein Zug offen." };
    if (a.turnId && a.turnId !== turn.id) return { error: "Der Zug ist schon vorbei." };
    const team = teamById(game, turn.team);

    if (a.action === "skip") {
      endTurn(tx, eventId, game, turn, "skip", now, pushes);
      return { ok: true };
    }

    if (a.action === "clue") {
      if (game.local) return { error: "Vor Ort wird der Hinweis laut gesagt." };
      if (auth.id !== turn.tipper) return { error: "Du bist nicht mit dem Hinweis dran.", status: 403 };
      if (turn.clue) return { error: "Hinweis steht schon." };
      const why = clueProblem(a.word, game.board.filter(w => !game.revealed[w]));
      if (why) return { error: why };
      const left = remainingOf(game, team.id);
      const n = Math.max(1, Math.min(Math.max(1, left), Math.round(Number(a.n) || 1)));
      turn.clue = { word: String(a.word).trim().slice(0, 40), n, at: now };
      const guessers = (team.members || []).filter(u => u !== turn.tipper);
      const solo = guessers.length === 1;
      pushes.push({ users: guessers, title: `🗝️ Hinweis für ${solo ? "dich" : "euch"}: „${turn.clue.word}" · ${n}`, body: solo ? "Deck die passenden Wörter auf dem Brett auf." : "Deckt die passenden Wörter auf dem Brett auf.", tag: `sw-${turn.id}` });
      return { ok: true };
    }

    const isTipper = (game.teams || []).some(t => t.tipper === auth.id);
    const inGame = (game.teams || []).some(t => (t.members || []).indexOf(auth.id) !== -1);
    const guesser = game.local
      ? (inGame && !isTipper) || host
      : (team.members || []).indexOf(auth.id) !== -1 && auth.id !== turn.tipper;
    if (a.action === "guess" || a.action === "stop") {
      if (!guesser) return { error: game.local ? "Tippgeber decken nicht selbst ab." : "Nur das Team am Zug rät, ohne den Tippgeber.", status: 403 };
      if (!game.local && !turn.clue) return { error: "Noch kein Hinweis." };
    }

    if (a.action === "stop") {
      if (!game.local && !turn.guesses.length) return { error: "Erst mindestens ein Wort tippen." };
      endTurn(tx, eventId, game, turn, "stop", now, pushes);
      return { ok: true };
    }

    if (a.action === "guess") {
      const w = String(a.word || "");
      if (game.board.indexOf(w) === -1) return { error: "Das Wort liegt nicht auf dem Brett." };
      if (game.revealed[w]) return { error: "Schon aufgedeckt." };
      let key = {};
      try {
        const sec = tx.findFirstRecordByFilter("sw_secrets", "event = {:ev} && turn = {:g}", { ev: eventId, g: game.id });
        key = parseJson(sec, "key", {});
      } catch (_) { return { error: "Spielkarte nicht gefunden." }; }
      const owner = key[w] || "neutral";
      game.revealed[w] = owner;
      turn.guesses.push({ w, res: owner, by: auth.id, at: now });

      // Somebody complete? (also through another team's mistake)
      const done = (game.teams || []).find(t => !(game.out || []).includes(t.id) && remainingOf(game, t.id) <= 0);
      if (owner === "trap") {
        if ((game.teams || []).length === 1) { turn.endedAt = now; turn.end = "trap"; finish(tx, eventId, game, now, null, "trap"); return { ok: true, res: owner }; }
        game.out = (game.out || []).concat([team.id]);
        const live = game.teams.filter(t => !game.out.includes(t.id));
        turn.endedAt = now; turn.end = "trap";
        if (live.length <= 1) { finish(tx, eventId, game, now, live[0] ? live[0].id : null, "trap"); return { ok: true, res: owner }; }
        startTurn(game, nextTeam(game, team.id), now, pushes);
        return { ok: true, res: owner };
      }
      if (done) {
        turn.endedAt = now; turn.end = owner === team.id ? "done" : owner;
        finish(tx, eventId, game, now, done.id, "complete");
        return { ok: true, res: owner };
      }
      if (owner !== team.id) { endTurn(tx, eventId, game, turn, owner === "neutral" ? "neutral" : "other", now, pushes); return { ok: true, res: owner }; }
      if (!game.local && turn.guesses.length >= turn.clue.n + 1) endTurn(tx, eventId, game, turn, "max", now, pushes);
      return { ok: true, res: owner };
    }

    return { error: "Unbekannte Aktion." };
  });

  if (!res.error && pushes.length) {
    const notify = require(`${__hooks}/push_lib.js`).notify;
    for (const p of pushes) {
      try {
        notify(app, { users: p.users, event: eventId, category: "game", actor: auth.id, title: p.title, body: p.body, url: `/?event=${eventId}&goto=stichwort`, tag: p.tag });
      } catch (err) { console.log("[sw] push:", err); }
    }
  }
  return res;
}

module.exports = { action };
