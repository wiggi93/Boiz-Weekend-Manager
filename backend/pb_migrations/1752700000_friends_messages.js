/// <reference path="../pb_data/types.d.ts" />

// Friends + messages beyond a single event.
//
// friends — one row per pair, `a` asked `b`. Written only by the hooks
//   (POST /api/friends/action); both people can read it.
//
// messages — direct messages no longer belong to an event (`event` is empty
//   when `to` is set), so a conversation is the same one everywhere and
//   survives a deleted event. Who may write to whom is checked in
//   friends.pb.js (friends, or people who share an event). New: a photo and
//   `reactions` ({ userId: emoji }, written by POST /api/chat/react).

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  app.save(new Collection({
    name: "friends",
    type: "base",
    fields: [
      { name: "a",      type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "b",      type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "status", type: "select", values: ["pending", "accepted"], required: true, maxSelect: 1 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_friends_pair ON friends (a, b)",
      "CREATE INDEX idx_friends_b ON friends (b)",
    ],
    listRule: '@request.auth.id != "" && (a = @request.auth.id || b = @request.auth.id)',
    viewRule: '@request.auth.id != "" && (a = @request.auth.id || b = @request.auth.id)',
    createRule: null,
    updateRule: null,
    deleteRule: null,
  }));

  const messages = app.findCollectionByNameOrId("messages");
  messages.fields.getByName("event").required = false;
  messages.fields.getByName("text").required = false;
  messages.fields.add(new FileField({
    name: "photo", maxSelect: 1, maxSize: 8 * 1024 * 1024, protected: true, thumbs: ["480x0"],
    mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  }));
  messages.fields.add(new JSONField({ name: "reactions", maxSize: 4000 }));
  messages.createRule = '@request.auth.id != "" && sender = @request.auth.id && (to != "" || (@collection.event_members.event ?= event && @collection.event_members.user ?= @request.auth.id))';
  app.save(messages);
  app.db().newQuery("UPDATE messages SET event = '' WHERE `to` != ''").execute();
}, (app) => {
  // Direct messages without an event stay readable, so only the additions go.
  const messages = app.findCollectionByNameOrId("messages");
  messages.fields.removeByName("photo");
  messages.fields.removeByName("reactions");
  app.save(messages);
  try { app.delete(app.findCollectionByNameOrId("friends")); } catch (_) {}
});
