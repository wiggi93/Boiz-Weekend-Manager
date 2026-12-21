/// <reference path="../pb_data/types.d.ts" />

// "Stichwort" — word-clue team game. Each turn the server deals the clue
// giver ("Tippgeber", rotating) 3 secret target words + 1 trap from a shared
// board of 20 words; they give a one-word clue + number, their team guesses.
// Found words are replaced from the deck, so the board keeps changing.
//
// sw_games — one row per event; `games` = Partien (teams, board, deck,
//   turns, scores). Written ONLY by the hooks (/api/sw/action, in
//   transactions); members read it via realtime.
// sw_secrets — the current turn's targets + trap, readable only by that
//   turn's clue giver. Copied into the turn (`revealed`) and deleted when the
//   turn ends.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const member = '@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id';

  const games = new Collection({
    name: "sw_games",
    type: "base",
    fields: [
      { name: "event",             type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "games",             type: "json", maxSize: 4000000 },
      { name: "pointsPerPosition", type: "json", maxSize: 2000 },
      { name: "created",           type: "autodate", onCreate: true },
      { name: "updated",           type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_sw_games_event ON sw_games (event)"],
    listRule: '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')',
    viewRule: '@request.auth.id != "" && (@request.auth.role = "admin" || ' + member + ')',
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
  app.save(games);

  const secrets = new Collection({
    name: "sw_secrets",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "turn",    type: "text", required: true, max: 40 },
      { name: "user",    type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "targets", type: "json", maxSize: 2000 },
      { name: "trap",    type: "text", max: 60 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_sw_secret_turn ON sw_secrets (turn)"],
    listRule: 'user = @request.auth.id',
    viewRule: 'user = @request.auth.id',
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
  app.save(secrets);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("sw_secrets")); } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("sw_games")); } catch (_) {}
});
