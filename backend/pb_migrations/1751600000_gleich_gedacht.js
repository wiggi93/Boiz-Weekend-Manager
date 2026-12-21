/// <reference path="../pb_data/types.d.ts" />

// "Gleich gedacht" — team word-association game (in the spirit of Herd
// Mentality / Unanimo, but matching happens INSIDE each team): everybody
// writes one word for a category, a team scores as many points as its
// largest group of identical answers (2 of 3 wrote "Apfel" → 2 points).
//
// gg_games — one row per event. `games` = list of matches ("Partien"), each
//   with a team snapshot and its rounds. Written ONLY by the hooks
//   (/api/gg/action, in transactions), so concurrent actions can't clobber
//   each other; members just read it (realtime).
// gg_answers — one row per player and round. Readable only by its author,
//   so nobody can peek before the reveal; the reveal copies the answers into
//   the round on gg_games.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const member = '@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id';

  const games = new Collection({
    name: "gg_games",
    type: "base",
    fields: [
      { name: "event",             type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "games",             type: "json", maxSize: 2000000 },
      { name: "pointsPerPosition", type: "json", maxSize: 2000 },
      { name: "created",           type: "autodate", onCreate: true },
      { name: "updated",           type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_gg_games_event ON gg_games (event)"],
    listRule: '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')',
    viewRule: '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')',
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
  app.save(games);

  const answers = new Collection({
    name: "gg_answers",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "round",   type: "text", required: true, max: 40 },
      { name: "user",    type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "text",    type: "text", required: true, max: 60 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_gg_answer ON gg_answers (round, user)"],
    listRule: 'user = @request.auth.id',
    viewRule: 'user = @request.auth.id',
    createRule: '@request.auth.id != "" && user = @request.auth.id && ' + member,
    updateRule: 'user = @request.auth.id && @request.body.user:isset = false && @request.body.round:isset = false && @request.body.event:isset = false',
    deleteRule: null,
  });
  app.save(answers);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("gg_answers")); } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("gg_games")); } catch (_) {}
});
