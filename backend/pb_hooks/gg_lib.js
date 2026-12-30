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

// fn(games, row) → { error } | { skip } (nothing to save) | anything. Throwing aborts the transaction.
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
    if (out.error || out.skip) return;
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

// ---- Categories and who may do what ----
// A Partie runs in one of two ways:
//   without a host (`host` null): the server draws every category, nobody
//     types or rolls one; all players move the game on.
//   with a host (`host` = user id, not in a team): the host picks or types
//     the categories.
// `total` = number of rounds (null = open end, only with a host). Partien from
// before this have no `total` key: open end, and an event host may still send
// a category.
const catNorm = (c) => String(c || "").trim().toLowerCase();

// A category not played at this event yet (once all are used up: not one of
// the most recent ones).
function drawCategory(games, not) {
  const all = require(`${__hooks}/gg_cats.js`).GG_CATS;
  const used = [];
  for (const g of games) for (const r of ((g && g.rounds) || [])) used.push(catNorm(r.category));
  if (not) used.push(catNorm(not));
  let pool = all.filter(c => used.indexOf(catNorm(c)) === -1);
  if (!pool.length) { const recent = used.slice(-Math.floor(all.length / 2)); pool = all.filter(c => recent.indexOf(catNorm(c)) === -1); }
  return pool[Math.floor(Math.random() * pool.length)];
}

const everybodyIn = (game, r) => gameMembers(game).every(u => ((r && r.submitted) || []).indexOf(u) !== -1);
const roundsDone = (game, r) => !!(game.total && game.rounds.length >= game.total && r && r.revealedAt);

// "" or why this person can't do that in the running Partie.
function denied(game, r, actor, eventHost, what) {
  if (game.host) {
    if (actor === game.host) return "";
    if (what === "newRound" || what === "rollCategory") return "Die Kategorien kommen vom Host dieser Partie.";
    return eventHost ? "" : "Das macht der Host dieser Partie.";
  }
  if (what === "rollCategory") return "Die Kategorien kommen in dieser Partie von allein.";
  if (eventHost) return "";
  if (gameMembers(game).indexOf(actor) === -1) return "Du spielst in dieser Partie nicht mit.";
  if (what === "newRound") return "";
  if (what === "reveal") return everybodyIn(game, r) ? "" : "Es haben noch nicht alle abgegeben.";
  if (what === "finishGame") return roundsDone(game, r) ? "" : "Vorzeitig beenden kann nur ein Event-Host.";
  return "Das kann nur ein Event-Host.";
}

// a.eventHost = the caller is a host of the event (checked by the route).
// Returns { error } or { ok, … }.
function action(app, eventId, actor, a) {
  const members = memberIds(app, eventId);
  const now = new Date().toISOString();
  let pushTo = null; // only when a Partie starts, never per round

  const res = mutate(app, eventId, (games, row, tx) => {
    const game = runningGame(games);
    const r = lastRound(game);
    const openRound = (g, category) => {
      const round = { id: String(Date.now()) + $security.randomString(4), category, startedAt: now, by: actor, submitted: [], answers: null, merges: {} };
      g.rounds.push(round);
    };

    if (["startGame", "setPoints", "deleteGame"].indexOf(a.action) !== -1 && !a.eventHost) return { error: "Das kann nur ein Event-Host." };

    if (a.action === "startGame") {
      if (game) return { error: "Es läuft schon eine Partie." };
      const teams = (Array.isArray(a.teams) ? a.teams : []).map((t, i) => ({
        id: String((t && t.id) || `t${i + 1}`).slice(0, 20),
        name: String((t && t.name) || `Team ${i + 1}`).slice(0, 30),
        members: ((t && t.members) || []).filter(u => typeof u === "string" && members.indexOf(u) !== -1),
      })).filter(t => t.members.length > 0);
      if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
      if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
      const host = String(a.host || "") || null;
      if (host && members.indexOf(host) === -1) return { error: "Der Host ist nicht in diesem Event." };
      if (host && teams.some(t => t.members.indexOf(host) !== -1)) return { error: "Der Host kennt die Kategorien und kann nicht mitspielen." };
      const n = Math.round(Number(a.total) || 0);
      const total = n > 0 ? Math.min(50, n) : host ? null : 10;
      const g = { id: String(Date.now()), startedAt: now, finishedAt: null, by: actor, host, total, teams, rounds: [] };
      if (!host) openRound(g, drawCategory(games));
      games.push(g);
      pushTo = gameMembers(g).concat(host ? [host] : []);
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

    // Several people can move the game on: whoever taps second changes nothing.
    if (a.gameId && (!game || game.id !== a.gameId)) return { ok: true, skip: true };
    if (!game) return { error: "Es läuft keine Partie." };
    const why = denied(game, r, actor, a.eventHost, a.action);

    if (a.action === "newRound") {
      if (a.after && (!r || r.id !== a.after)) return { ok: true, skip: true };
      if (why) return { error: why };
      if (roundOpen(r)) return { error: "Die aktuelle Runde ist noch nicht aufgelöst." };
      if (roundsDone(game, r)) return { error: "Alle Runden sind gespielt." };
      const typed = String(a.category || "").trim().slice(0, 60);
      const free = game.host || (game.total === undefined && a.eventHost);
      openRound(game, (free && typed) || drawCategory(games));
      return { ok: true };
    }

    if (a.action === "rollCategory") {
      if (why) return { error: why };
      return { ok: true, skip: true, category: drawCategory(games, a.category) };
    }

    if (a.action === "reveal") {
      if (a.roundId && (!r || r.id !== a.roundId || !roundOpen(r))) return { ok: true, skip: true };
      if (why) return { error: why };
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

    if (why) return { error: why };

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

  if (!res.error && pushTo) {
    try {
      require(`${__hooks}/push_lib.js`).notify(app, {
        users: pushTo, event: eventId, category: "game", actor,
        title: "🧠 Gleich gedacht startet",
        body: "Schnapp dir dein Handy und denk wie die anderen.",
        url: `/?event=${eventId}&goto=gleich_gedacht`, tag: `gg-${eventId}`,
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
