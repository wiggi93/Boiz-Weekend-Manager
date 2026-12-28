/// <reference path="../pb_data/types.d.ts" />

// Couples.
//
// events.couples — [[userA, userB], …], who belongs together at this event.
//   Written only via POST /api/couples/set (couples_lib.js).
// challenges.couples — true → a group challenge handed out per couple.
// challenge_entries.partner — the second person of a couple's shared entry:
//   one entry, one photo, one verdict, points for both.

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  const events = app.findCollectionByNameOrId("events");
  events.fields.add(new JSONField({ name: "couples", maxSize: 20000 }));
  app.save(events);

  const challenges = app.findCollectionByNameOrId("challenges");
  challenges.fields.add(new BoolField({ name: "couples" }));
  app.save(challenges);

  const entries = app.findCollectionByNameOrId("challenge_entries");
  entries.fields.add(new RelationField({ name: "partner", collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
  entries.updateRule = '@request.auth.id != "" && (user = @request.auth.id || partner = @request.auth.id || challenge.fromUser = @request.auth.id || challenge.event.createdBy = @request.auth.id || challenge.event.hostUsers ~ @request.auth.id || @request.auth.role = "admin")';
  app.save(entries);
}, (app) => {
  const entries = app.findCollectionByNameOrId("challenge_entries");
  entries.updateRule = '@request.auth.id != "" && (user = @request.auth.id || challenge.fromUser = @request.auth.id || challenge.event.createdBy = @request.auth.id || challenge.event.hostUsers ~ @request.auth.id || @request.auth.role = "admin")';
  entries.fields.removeByName("partner");
  app.save(entries);
  for (const [c, f] of [["challenges", "couples"], ["events", "couples"]]) {
    const col = app.findCollectionByNameOrId(c);
    col.fields.removeByName(f);
    app.save(col);
  }
});
