/// <reference path="../pb_data/types.d.ts" />

// Jeopardy "Farbgedächtnis": pictures uploaded by event hosts. They extend the
// general catalog, i.e. every event can draw them; `event` only remembers for
// which event a picture was uploaded (that event gets it first).
//
// image — the original; mask — greyscale, white = the area whose colour is
// missing; hex — that colour. Both files are protected (short-lived token),
// so pictures are only visible to approved, signed-in users.
// Rows are immutable: the uploader or a site admin may delete them.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const ok = '@request.auth.id != "" && (@request.auth.approved = true || @request.auth.role = "admin")';
  app.save(new Collection({
    name: "jeo_color_images",
    type: "base",
    fields: [
      { name: "name",    type: "text", required: true, min: 2, max: 60 },
      { name: "image",   type: "file", required: true, maxSelect: 1, maxSize: 4194304, protected: true,
        mimeTypes: ["image/jpeg", "image/png", "image/webp"], thumbs: ["240x240f"] },
      { name: "mask",    type: "file", required: true, maxSelect: 1, maxSize: 2097152, protected: true,
        mimeTypes: ["image/png", "image/webp"] },
      { name: "hex",     type: "text", required: true, pattern: "^[0-9A-F]{6}$" },
      // No cascade: the picture stays in the catalog when event / user go.
      { name: "event",   type: "relation", collectionId: events.id, maxSelect: 1, cascadeDelete: false },
      { name: "by",      type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true },
    ],
    listRule: ok, viewRule: ok,
    createRule: ok + ' && by = @request.auth.id && event != "" && (@request.auth.role = "admin" || event.createdBy = @request.auth.id || event.hostUsers ~ @request.auth.id)',
    updateRule: null,
    deleteRule: '@request.auth.id != "" && (by = @request.auth.id || @request.auth.role = "admin")',
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("jeo_color_images")); } catch (_) {}
});
