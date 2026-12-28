/// <reference path="../pb_data/types.d.ts" />

// Jeopardy "Farbgedächtnis", watching live: once a player has handed in their
// colour, they see how the others are still dialing theirs. One row per player
// and tile (`qkey` = roundId:questionIndex) with the current colour, written
// only by the hooks (/api/jeopardy/color-live). `viewers` = user ids allowed
// to see it: whoever has handed in, plus members who don't play. Nobody can
// peek before handing in. Deleted once the guesses are shown.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const read = '@request.auth.id != "" && viewers ~ @request.auth.id';
  app.save(new Collection({
    name: "jeo_color_live",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "qkey",    type: "text", required: true, max: 60 },
      { name: "user",    type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "hex",     type: "text", max: 6 },
      { name: "done",    type: "bool" },
      { name: "viewers", type: "json", maxSize: 20000 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_jeo_color_live_q_user ON jeo_color_live (qkey, user)"],
    listRule: read, viewRule: read,
    createRule: null, updateRule: null, deleteRule: null,
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("jeo_color_live")); } catch (_) {}
});
