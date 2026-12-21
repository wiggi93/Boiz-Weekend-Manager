/// <reference path="../pb_data/types.d.ts" />

// "Stichwort" game logic. require()d INSIDE hook handlers (JSVM scope
// isolation). The sw_games row only changes through mutate() — a
// read-modify-write inside a transaction, so parallel guesses can't clobber
// each other (PocketBase serialises write transactions).
//
// Rules (own design):
//   - Board of 20 words. Each turn the server deals the clue giver 3 secret
//     targets + 1 trap from the board.
//   - Clue giver rotates inside the team; teams alternate.
//   - Clue = one word (not on the board) + a number 1–3.
//   - Teammates guess up to that many words: target +1, all 3 of a
//     3-clue +1 bonus, any other word ends the turn, the trap costs 2 and
//     ends the turn. Guessers may stop after one guess.
//   - Found words and a hit trap are replaced from the deck.
//   - After turnsPerTeam turns per team the Partie ends; teams get
//     leaderboard points by place. One team = co-op (no leaderboard).

const BOARD_SIZE = 20;
const TARGETS = 3;
const TRAP_PENALTY = 2;
const FULL_BONUS = 1;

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

// Why a clue is not allowed, or "".
function clueProblem(word, board) {
  const w = String(word || "").trim();
  if (!w) return "Hinweis fehlt.";
  if (/\s/.test(w)) return "Nur ein Wort als Hinweis.";
  const n = norm(w);
  if (n.length < 2) return "Hinweis zu kurz.";
  for (const b of board) {
    const bn = norm(b);
    if (n === bn) return `„${b}" liegt auf dem Brett.`;
    if (bn.length >= 3 && n.length >= 3 && (n.indexOf(bn) !== -1 || bn.indexOf(n) !== -1)) return `Zu nah an „${b}" auf dem Brett.`;
  }
  return "";
}

// Start the next turn: next team, next clue giver of that team, fresh secret.
function dealTurn(tx, eventId, game, now, pushes) {
  const teams = game.teams || [];
  const n = (game.turns || []).length;
  const team = teams[n % teams.length];
  const teamTurns = (game.turns || []).filter(t => t.team === team.id).length;
  const tipper = team.members[teamTurns % team.members.length];
  const picks = shuffle(game.board.slice());
  const targets = picks.slice(0, TARGETS);
  const trap = picks[TARGETS];
  const turn = { id: String(Date.now()) + $security.randomString(5), team: team.id, tipper, startedAt: now, clue: null, guesses: [], endedAt: null, pts: 0, revealed: null };
  game.turns.push(turn);
  const sec = new Record(tx.findCollectionByNameOrId("sw_secrets"));
  sec.set("event", eventId);
  sec.set("turn", turn.id);
  sec.set("user", tipper);
  sec.set("targets", targets);
  sec.set("trap", trap);
  tx.save(sec);
  pushes.push({ users: [tipper], title: "🗝️ Stichwort: Du gibst den Hinweis", body: "Deine geheimen Ziele warten. Finde ein Wort, das sie verbindet.", tag: `sw-${turn.id}` });
}

function secretOf(tx, turnId) {
  try { return tx.findFirstRecordByFilter("sw_secrets", "turn = {:t}", { t: turnId }); } catch (_) { return null; }
}

// Close the turn: reveal, score, refill the board, deal the next one (or end).
function endTurn(tx, eventId, game, turn, reason, now, pushes) {
  const sec = secretOf(tx, turn.id);
  const targets = sec ? parseJson(sec, "targets", []) : [];
  const trap = sec ? sec.getString("trap") : "";
  turn.revealed = { targets, trap };
  turn.endedAt = now;
  turn.end = reason;
  game.scores = game.scores || {};
  game.scores[turn.team] = (game.scores[turn.team] || 0) + (turn.pts || 0);
  for (const g of turn.guesses || []) {
    if (g.res !== "hit" && g.res !== "trap") continue;
    const i = game.board.indexOf(g.w);
    if (i !== -1 && game.deck.length) game.board[i] = game.deck.shift();
  }
  if (sec) { try { tx.delete(sec); } catch (_) {} }
  const total = (game.teams || []).length * (game.turnsPerTeam || 5);
  if (game.turns.length >= total) { game.finishedAt = now; return; }
  dealTurn(tx, eventId, game, now, pushes);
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
        members: shuffle(((t && t.members) || []).filter(u => typeof u === "string" && members.indexOf(u) !== -1)),
      })).filter(t => t.members.length > 0);
      if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
      if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
      const words = shuffle(require(`${__hooks}/sw_words.js`).SW_WORDS.slice());
      const g = {
        id: String(Date.now()), startedAt: now, finishedAt: null, by: auth.id,
        teams: shuffle(teams), turnsPerTeam: Math.max(1, Math.min(20, Number(a.turnsPerTeam) || 5)),
        board: words.slice(0, BOARD_SIZE), deck: words.slice(BOARD_SIZE), turns: [], scores: {},
      };
      for (const t of g.teams) g.scores[t.id] = 0;
      games.push(g);
      dealTurn(tx, eventId, g, now, pushes);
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
      if (turn) {
        const sec = secretOf(tx, turn.id);
        if (sec) { try { tx.delete(sec); } catch (_) {} }
        game.turns.pop();
      }
      if (!game.turns.length) games.pop();
      else game.finishedAt = now;
      return { ok: true };
    }

    if (!turn) return { error: "Gerade ist kein Zug offen." };
    if (a.turnId && a.turnId !== turn.id) return { error: "Der Zug ist schon vorbei." };
    const team = teamById(game, turn.team);

    if (a.action === "skip") {
      endTurn(tx, eventId, game, turn, "skip", now, pushes);
      return { ok: true };
    }

    if (a.action === "clue") {
      if (auth.id !== turn.tipper) return { error: "Du bist nicht mit dem Hinweis dran.", status: 403 };
      if (turn.clue) return { error: "Hinweis steht schon." };
      const why = clueProblem(a.word, game.board);
      if (why) return { error: why };
      const n = Math.max(1, Math.min(TARGETS, Math.round(Number(a.n) || 1)));
      turn.clue = { word: String(a.word).trim().slice(0, 40), n, at: now };
      const guessers = (team.members || []).filter(u => u !== turn.tipper);
      pushes.push({ users: guessers, title: `🗝️ Hinweis für euch: „${turn.clue.word}" · ${n}`, body: "Ratet die passenden Wörter auf dem Brett.", tag: `sw-${turn.id}` });
      return { ok: true };
    }

    const guesser = (team.members || []).indexOf(auth.id) !== -1 && auth.id !== turn.tipper;
    if (a.action === "guess" || a.action === "stop") {
      if (!guesser) return { error: "Nur das Team am Zug rät, ohne den Tippgeber.", status: 403 };
      if (!turn.clue) return { error: "Noch kein Hinweis." };
    }

    if (a.action === "stop") {
      if (!turn.guesses.length) return { error: "Erst mindestens ein Wort raten." };
      endTurn(tx, eventId, game, turn, "stop", now, pushes);
      return { ok: true };
    }

    if (a.action === "guess") {
      const w = String(a.word || "");
      if (game.board.indexOf(w) === -1) return { error: "Das Wort liegt nicht auf dem Brett." };
      if (turn.guesses.some(g => g.w === w)) return { error: "Schon geraten." };
      const sec = secretOf(tx, turn.id);
      const targets = sec ? parseJson(sec, "targets", []) : [];
      const trap = sec ? sec.getString("trap") : "";
      const res = targets.indexOf(w) !== -1 ? "hit" : w === trap ? "trap" : "miss";
      turn.guesses.push({ w, res, by: auth.id, at: now });
      if (res === "hit") turn.pts = (turn.pts || 0) + 1;
      if (res === "trap") turn.pts = (turn.pts || 0) - TRAP_PENALTY;
      const hits = turn.guesses.filter(g => g.res === "hit").length;
      if (res !== "hit") endTurn(tx, eventId, game, turn, res, now, pushes);
      else if (hits >= turn.clue.n) {
        if (turn.clue.n === TARGETS) turn.pts += FULL_BONUS;
        endTurn(tx, eventId, game, turn, "done", now, pushes);
      }
      return { ok: true, res };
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
