/// <reference path="../pb_data/types.d.ts" />

// "Wortzirkus" — party game played together in one room: every turn one
// player explains (with 5 forbidden words), draws (live on the phone) or
// mimes a term for their team, against the clock.
//
// wz_games   — one row per event; `games` = Partien (teams, settings, turns,
//   scores, result). Written ONLY by the hooks (/api/wz/action).
// wz_cards   — the current term, one row per person allowed to see it (the
//   performer; in explain turns also the other teams, who watch the
//   forbidden words). Deleted when the turn ends (the term is then written
//   into the turn).
// wz_strokes — the live drawing: small append-only chunks written by the
//   drawing player (hook-guarded), streamed to everybody via realtime.
//   Only the latest turn's drawing is kept.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const member = '@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id';
  const read = '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')';

  app.save(new Collection({
    name: "wz_games",
    type: "base",
    fields: [
      { name: "event",             type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "games",             type: "json", maxSize: 4000000 },
      { name: "pointsPerPosition", type: "json", maxSize: 2000 },
      { name: "created",           type: "autodate", onCreate: true },
      { name: "updated",           type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_wz_games_event ON wz_games (event)"],
    listRule: read, viewRule: read, createRule: null, updateRule: null, deleteRule: null,
  }));

  app.save(new Collection({
    name: "wz_cards",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "turn",    type: "text", required: true, max: 40 },
      { name: "user",    type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "word",    type: "text", max: 80 },
      { name: "tabu",    type: "json", maxSize: 2000 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_wz_card_turn_user ON wz_cards (turn, user)"],
    listRule: 'user = @request.auth.id', viewRule: 'user = @request.auth.id',
    createRule: null, updateRule: null, deleteRule: null,
  }));

  app.save(new Collection({
    name: "wz_strokes",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "turn",    type: "text", required: true, max: 40 },
      { name: "seq",     type: "number", onlyInt: true },
      { name: "data",    type: "json", maxSize: 30000 },
    ],
    indexes: ["CREATE INDEX idx_wz_strokes_turn ON wz_strokes (turn, seq)"],
    listRule: read, viewRule: read,
    createRule: '@request.auth.id != ""', // + hook guard: only the drawing player of the running turn
    updateRule: null, deleteRule: null,
  }));
}, (app) => {
  for (const n of ["wz_strokes", "wz_cards", "wz_games"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
