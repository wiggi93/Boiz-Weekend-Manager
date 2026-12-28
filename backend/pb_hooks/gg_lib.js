/// <reference path="../pb_data/types.d.ts" />

// "Gleich gedacht" helpers. require()d INSIDE hook handlers (JSVM scope
// isolation, see jeopardy_lib.js). The gg_games row is only ever changed via
// mutate(), i.e. read-modify-write inside a transaction — PocketBase
// serialises write transactions, so parallel submissions / host actions
// never overwrite each other.

function parseJson(record, field, fallback) {
  try {
    const s = record.getString(field);
    if (s) { const v = JSON.parse(s); if (v !== null && v !== undefined) return v; }
  } catch (_) {}
  return fallback;
}

const runningGame = (games) => {
  const g = games[games.length - 1];
  return g && !g.finishedAt ? g : null;
};
const lastRound = (game) => (game && Array.isArray(game.rounds) && game.rounds.length ? game.rounds[game.rounds.length - 1] : null);
const roundOpen = (r) => !!(r && !r.revealedAt);
const gameMembers = (game) => {
  const out = [];
  for (const t of ((game && game.teams) || [])) for (const u of (t.members || [])) if (out.indexOf(u) === -1) out.push(u);
  return out;
};

// fn(games, row) → { error } | anything. Throwing aborts the transaction.
function mutate(app, eventId, fn) {
  let out = null;
  app.runInTransaction((tx) => {
    let row;
    try { row = tx.findFirstRecordByFilter("gg_games", "event = {:ev}", { ev: eventId }); }
    catch (_) {
      row = new Record(tx.findCollectionByNameOrId("gg_games"));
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

function memberIds(app, eventId) {
  try {
    return app.findRecordsByFilter("event_members", "event = {:ev}", "", 500, 0, { ev: eventId }).map(m => m.getString("user"));
  } catch (_) { return []; }
}

// Host actions. Returns { error } or { ok, push? }.
function action(app, eventId, actor, a) {
  const members = memberIds(app, eventId);
  const now = new Date().toISOString();
  let push = null;

  const res = mutate(app, eventId, (games, row, tx) => {
    const game = runningGame(games);
    const r = lastRound(game);

    if (a.action === "startGame") {
      if (game) return { error: "Es läuft schon eine Partie." };
      const teams = (Array.isArray(a.teams) ? a.teams : []).map((t, i) => ({
        id: String((t && t.id) || `t${i + 1}`).slice(0, 20),
        name: String((t && t.name) || `Team ${i + 1}`).slice(0, 30),
        members: ((t && t.members) || []).filter(u => typeof u === "string" && members.indexOf(u) !== -1),
      })).filter(t => t.members.length > 0);
      if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
      if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
      games.push({ id: String(Date.now()), startedAt: now, finishedAt: null, by: actor, teams, rounds: [] });
      return { ok: true };
    }

    if (a.action === "setPoints") {
      const pts = (Array.isArray(a.pointsPerPosition) ? a.pointsPerPosition : []).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 10);
      row.set("pointsPerPosition", pts);
      return { ok: true };
    }

    if (a.action === "deleteGame") {
      const idx = games.findIndex(g => g && g.id === a.gameId && g.finishedAt);
      if (idx === -1) return { error: "Partie nicht gefunden." };
      games.splice(idx, 1);
      return { ok: true };
    }

    if (!game) return { error: "Es läuft keine Partie." };

    if (a.action === "newRound") {
      const category = String(a.category || "").trim().slice(0, 60);
      if (!category) return { error: "Kategorie fehlt." };
      if (roundOpen(r)) return { error: "Die aktuelle Runde ist noch nicht aufgelöst." };
      const round = { id: String(Date.now()) + $security.randomString(4), category, startedAt: now, by: actor, submitted: [], answers: null, merges: {} };
      game.rounds.push(round);
      push = { users: gameMembers(game), category, url: `/?event=${eventId}&goto=gleich_gedacht`, tag: `gg-${round.id}` };
      return { ok: true };
    }

    if (a.action === "reveal") {
      if (!roundOpen(r)) return { error: "Keine offene Runde." };
      const answers = {};
      try {
        const rows = tx.findRecordsByFilter("gg_answers", "event = {:ev} && round = {:r}", "", 500, 0, { ev: eventId, r: r.id });
        for (const x of rows) answers[x.getString("user")] = x.getString("text");
      } catch (_) {}
      r.answers = answers;
      r.revealedAt = now;
      return { ok: true };
    }

    if (a.action === "cancelRound") {
      if (!roundOpen(r)) return { error: "Keine offene Runde." };
      game.rounds.pop();
      try {
        for (const x of tx.findRecordsByFilter("gg_answers", "event = {:ev} && round = {:r}", "", 500, 0, { ev: eventId, r: r.id })) tx.delete(x);
      } catch (_) {}
      return { ok: true };
    }

    if (a.action === "merge") {
      const round = (game.rounds || []).find(x => x.id === a.roundId);
      if (!round || !round.revealedAt) return { error: "Runde nicht gefunden." };
      round.merges = round.merges || {};
      const key = String(a.key || "").slice(0, 80);
      for (const u of (Array.isArray(a.uids) ? a.uids : [])) {
        if (typeof u !== "string") continue;
        if (key) round.merges[u] = key; else delete round.merges[u];
      }
      return { ok: true };
    }

    if (a.action === "finishGame") {
      if (roundOpen(r)) game.rounds.pop(); // an unrevealed round doesn't count
      if (!game.rounds.length) games.pop();   // nothing played → drop it
      else game.finishedAt = now;
      return { ok: true };
    }

    return { error: "Unbekannte Aktion." };
  });

  if (!res.error && push) {
    try {
      require(`${__hooks}/push_lib.js`).notify(app, {
        users: push.users, event: eventId, category: "game", actor,
        title: "🧠 Gleich gedacht: neue Kategorie",
        body: `„${push.category}": Schreib deinen Begriff auf!`,
        url: push.url, tag: push.tag,
      });
    } catch (err) { console.log("[gg] push:", err); }
  }
  return res;
}

// Validate a player's answer write: only for the open round of the running
// game, only by someone who plays in it. Returns an error string or "".
function checkAnswer(app, rec) {
  let row;
  try { row = app.findFirstRecordByFilter("gg_games", "event = {:ev}", { ev: rec.getString("event") }); }
  catch (_) { return "Keine Partie."; }
  const game = runningGame(parseJson(row, "games", []));
  const r = lastRound(game);
  if (!roundOpen(r) || r.id !== rec.getString("round")) return "Die Runde ist schon aufgelöst.";
  if (gameMembers(game).indexOf(rec.getString("user")) === -1) return "Du spielst in dieser Partie nicht mit.";
  return "";
}

function markSubmitted(app, eventId, roundId, uid) {
  mutate(app, eventId, (games) => {
    const r = lastRound(runningGame(games));
    if (!r || r.id !== roundId || r.revealedAt) return { error: "stale" };
    r.submitted = r.submitted || [];
    if (r.submitted.indexOf(uid) !== -1) return { error: "noop" };
    r.submitted.push(uid);
    return { ok: true };
  });
}

module.exports = { action, checkAnswer, markSubmitted };
