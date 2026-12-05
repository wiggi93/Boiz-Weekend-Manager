/// <reference path="../pb_data/types.d.ts" />

// Chat + personal inbox.
//
// messages — per-event chat. `to` empty = the group chat of the event, set =
//   a direct message. Only event members can read the group chat; a DM is
//   visible to its two people only. Realtime honours these rules, so a DM is
//   never streamed to anyone else.
//
// inbox — one row PER RECIPIENT (unlike the old event-wide `notifications`
//   feed, which stays as data but is no longer shown). Written server-side by
//   push_lib.notify(); the owner can mark rows read or delete them.
//
// users.notifPrefs — per-category push switches, e.g. {"group": false}.
//   A missing key means "on", so nobody silently loses pushes.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const member = '@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id';

  const messages = new Collection({
    name: "messages",
    type: "base",
    fields: [
      { name: "event",   type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "sender",  type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: false },
      { name: "to",      type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "text",    type: "text", required: true, max: 2000 },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE INDEX idx_msg_event ON messages (event, created)",
      "CREATE INDEX idx_msg_to ON messages (`to`)",
    ],
    listRule:   '@request.auth.id != "" && ((to = "" && ' + member + ') || to = @request.auth.id || sender = @request.auth.id)',
    viewRule:   '@request.auth.id != "" && ((to = "" && ' + member + ') || to = @request.auth.id || sender = @request.auth.id)',
    createRule: '@request.auth.id != "" && sender = @request.auth.id && ' + member,
    updateRule: null,
    deleteRule: '@request.auth.id != "" && sender = @request.auth.id',
  });
  app.save(messages);

  const inbox = new Collection({
    name: "inbox",
    type: "base",
    fields: [
      { name: "user",     type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "event",    type: "relation", collectionId: events.id, maxSelect: 1, cascadeDelete: true },
      { name: "category", type: "text", max: 20 },   // challenge | game | money | event
      { name: "title",    type: "text", required: true, max: 140 },
      { name: "body",     type: "text", max: 600 },
      { name: "url",      type: "text", max: 300 },
      { name: "actor",    type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "read",     type: "bool" },
      { name: "created",  type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_inbox_user ON inbox (user, created)"],
    listRule:   'user = @request.auth.id',
    viewRule:   'user = @request.auth.id',
    createRule: null, // server-side only (push_lib.notify uses app.save)
    updateRule: 'user = @request.auth.id && @request.body.user:isset = false',
    deleteRule: 'user = @request.auth.id',
  });
  app.save(inbox);

  users.fields.add(new JSONField({ name: "notifPrefs", maxSize: 2000 }));
  app.save(users);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("inbox")); } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("messages")); } catch (_) {}
  try {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("notifPrefs");
    app.save(users);
  } catch (_) {}
});
