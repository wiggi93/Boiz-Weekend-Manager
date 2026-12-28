/// <reference path="../pb_data/types.d.ts" />

// Shared storage for the small party games (first: "skala").
//
// party_games   — one row per event and game (`kind`); `games` = Partien.
//   Written ONLY by the hooks (/api/party/action), members read it live.
// party_secrets — what only one person may see (the number to describe, the
//   own word, the own vote …), addressed by `key` + `user`. Rows without a
//   user are for the server only. Deleted once a round is resolved.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const member = '@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id';
  const read = '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')';

  app.save(new Collection({
    name: "party_games",
    type: "base",
    fields: [
      { name: "event",             type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "kind",              type: "text", required: true, max: 30 },
      { name: "games",             type: "json", maxSize: 4000000 },
      { name: "pointsPerPosition", type: "json", maxSize: 2000 },
      { name: "created",           type: "autodate", onCreate: true },
      { name: "updated",           type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_party_games_event_kind ON party_games (event, kind)"],
    listRule: read, viewRule: read, createRule: null, updateRule: null, deleteRule: null,
  }));

  // The auth check matters: rows without a user would match an anonymous "".
  const own = '@request.auth.id != "" && user = @request.auth.id';
  app.save(new Collection({
    name: "party_secrets",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "kind",    type: "text", required: true, max: 30 },
      { name: "key",     type: "text", required: true, max: 60 },
      { name: "user",    type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { name: "data",    type: "json", maxSize: 5000 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_party_secrets_key_user ON party_secrets (key, user)"],
    listRule: own, viewRule: own, createRule: null, updateRule: null, deleteRule: null,
  }));
}, (app) => {
  for (const n of ["party_secrets", "party_games"]) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
