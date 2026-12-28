/// <reference path="../pb_data/types.d.ts" />

// Shared part of the party games. require()d INSIDE hook handlers (JSVM scope
// isolation). A party_games row only changes through action() — a
// read-modify-write inside a transaction.
//
// A game lib (<kind>_lib.js) exports:
//   HOST            actions only hosts may do
//   start(ctx, a)   → the new Partie, or { error }
//   act(ctx, a)     → { ok } or { error } for everything game specific
//   finish(ctx)     → sets ctx.game.result (places per team / player), or
//                     returns { drop: true } if nothing was played
//   push            { title, body } for the start notification
// ctx = { tx, eventId, kind, games, game, members, host, uid, now }

const KINDS = ["skala", "imposter"];

function parseJson(record, field, fallback) {
  try {
    const s = record.getString(field);
    if (s) { const v = JSON.parse(s); if (v !== null && v !== undefined) return v; }
  } catch (_) {}
  return fallback;
}

function isHost(app, auth, eventId) {
  if (auth.get("role") === "admin") return true;
  try {
    const ev = app.findRecordById("events", eventId);
    return ev.get("createdBy") === auth.id || parseJson(ev, "hostUsers", []).indexOf(auth.id) !== -1;
  } catch (_) { return false; }
}

function memberIds(app, eventId) {
  try { return app.findRecordsByFilter("event_members", "event = {:ev}", "", 500, 0, { ev: eventId }).map(m => m.getString("user")); }
  catch (_) { return []; }
}

const shuffle = (list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
  return a;
};
const newId = () => String(Date.now()) + $security.randomString(5);
const text = (v, max) => String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);

// --- secrets (user "" = server only) ---
function setSecret(ctx, key, user, data) {
  let r;
  try { r = ctx.tx.findFirstRecordByFilter("party_secrets", "key = {:k} && user = {:u}", { k: key, u: user }); }
  catch (_) {
    r = new Record(ctx.tx.findCollectionByNameOrId("party_secrets"));
    r.set("event", ctx.eventId); r.set("kind", ctx.kind); r.set("key", key); r.set("user", user);
  }
  r.set("data", data);
  ctx.tx.save(r);
}
function getSecret(ctx, key, user) {
  try { return parseJson(ctx.tx.findFirstRecordByFilter("party_secrets", "key = {:k} && user = {:u}", { k: key, u: user }), "data", null); }
  catch (_) { return null; }
}
function clearSecrets(ctx) {
  try { for (const r of ctx.tx.findRecordsByFilter("party_secrets", "event = {:ev} && kind = {:k}", "", 1000, 0, { ev: ctx.eventId, k: ctx.kind })) ctx.tx.delete(r); }
  catch (err) { console.log("[party] clearSecrets:", err); }
}

// { id: points } → { id: place }, ties share the better place.
function placesOf(ids, scores) {
  const places = {};
  for (const id of ids) places[id] = 1 + ids.filter(o => (scores[o] || 0) > (scores[id] || 0)).length;
  return places;
}

// Teams from the setup, members checked and shuffled. → { teams } | { error }
function readTeams(ctx, raw) {
  const seen = {};
  const teams = (Array.isArray(raw) ? raw : []).map((t, i) => ({
    id: text(t && t.id, 20) || `t${i + 1}`,
    name: text(t && t.name, 30) || `Team ${i + 1}`,
    members: shuffle(((t && t.members) || []).filter(u => {
      if (typeof u !== "string" || seen[u] || ctx.members.indexOf(u) === -1) return false;
      seen[u] = true;
      return true;
    })),
    next: 0,
  })).filter(t => t.members.length);
  if (!teams.length) return { error: "Mindestens ein Team mit Spielern." };
  if (teams.length > 6) return { error: "Höchstens 6 Teams." };
  if (teams.some(t => t.members.length < 2)) return { error: "Jedes Team braucht mindestens 2 Spieler." };
  return { teams };
}

function finishGame(ctx, lib) {
  const r = lib.finish(ctx) || {};
  if (r.drop) ctx.games.pop();
  else ctx.game.finishedAt = ctx.now;
  clearSecrets(ctx);
}

function action(app, eventId, auth, kind, a) {
  if (KINDS.indexOf(kind) === -1) return { error: "Unbekanntes Spiel." };
  const lib = require(`${__hooks}/${kind}_lib.js`);
  const host = isHost(app, auth, eventId);
  const members = memberIds(app, eventId);
  if (!host && members.indexOf(auth.id) === -1) return { error: "Du bist nicht in diesem Event.", status: 403 };
  const hostOnly = ["startGame", "finishGame", "deleteGame", "setPoints"].concat(lib.HOST || []);
  if (hostOnly.indexOf(a.action) !== -1 && !host) return { error: "Nur Hosts dürfen das.", status: 403 };

  let out = {};
  let pushTo = [];
  app.runInTransaction((tx) => {
    let row;
    try { row = tx.findFirstRecordByFilter("party_games", "event = {:ev} && kind = {:k}", { ev: eventId, k: kind }); }
    catch (_) {
      row = new Record(tx.findCollectionByNameOrId("party_games"));
      row.set("event", eventId); row.set("kind", kind);
      row.set("games", []); row.set("pointsPerPosition", [5, 3, 2, 1]);
    }
    const games = parseJson(row, "games", []);
    const last = games[games.length - 1];
    const ctx = { tx, eventId, kind, games, game: last && !last.finishedAt ? last : null, members, host, uid: auth.id, now: new Date().toISOString() };

    out = (() => {
      if (a.action === "setPoints") {
        row.set("pointsPerPosition", (Array.isArray(a.pointsPerPosition) ? a.pointsPerPosition : []).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 10));
        return { ok: true };
      }
      if (a.action === "deleteGame") {
        const i = games.findIndex(g => g && g.id === a.gameId && g.finishedAt);
        if (i === -1) return { error: "Partie nicht gefunden." };
        games.splice(i, 1);
        return { ok: true };
      }
      if (a.action === "startGame") {
        if (ctx.game) return { error: "Es läuft schon eine Partie." };
        ctx.game = { id: newId(), startedAt: ctx.now, finishedAt: null, by: auth.id };
        clearSecrets(ctx);
        const r = lib.start(ctx, a) || {};
        if (r.error) return r;
        games.push(ctx.game);
        pushTo = (r.players || []).filter(u => u !== auth.id);
        return { ok: true };
      }
      if (!ctx.game) return { error: "Es läuft keine Partie." };
      if (a.action === "finishGame") { finishGame(ctx, lib); return { ok: true }; }
      const r = lib.act(ctx, a) || {};
      if (!r.error && r.finish) finishGame(ctx, lib);
      return r;
    })();
    if (out.error) return;
    row.set("games", games);
    tx.save(row);
  });

  if (!out.error && pushTo.length) {
    try {
      require(`${__hooks}/push_lib.js`).notify(app, {
        users: pushTo, event: eventId, category: "game", actor: auth.id,
        title: lib.push.title, body: lib.push.body,
        url: `/?event=${eventId}&goto=${kind}`, tag: `${kind}-${eventId}`,
      });
    } catch (err) { console.log("[party] push:", err); }
  }
  return out;
}

module.exports = { action, shuffle, newId, text, setSecret, getSecret, clearSecrets, placesOf, readTeams };
