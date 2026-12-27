/// <reference path="../pb_data/types.d.ts" />

// Jeopardy "Farbgedächtnis": every player dials the missing colour of a logo
// or flag in secret. jeo_color_guesses holds one guess per player and tile
// (`qkey` = roundId:questionIndex) until the host reveals; only the hooks
// write it (/api/jeopardy/color), and everybody reads only their own row.
// On reveal the guesses are copied into the round and the rows deleted.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    name: "jeo_color_guesses",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "qkey",    type: "text", required: true, max: 60 },
      { name: "user",    type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "color",   type: "json", maxSize: 500 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_jeo_color_q_user ON jeo_color_guesses (qkey, user)"],
    listRule: 'user = @request.auth.id', viewRule: 'user = @request.auth.id',
    createRule: null, updateRule: null, deleteRule: null,
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("jeo_color_guesses")); } catch (_) {}
});
