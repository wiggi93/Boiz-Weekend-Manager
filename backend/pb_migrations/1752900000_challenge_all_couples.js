/// <reference path="../pb_data/types.d.ts" />

// challenges.allCouples — true → a couple challenge for every couple of the
// event: couples that are entered later get it too (couples_lib.syncChallenges).

migrate((app) => {
  const c = app.findCollectionByNameOrId("challenges");
  c.fields.add(new BoolField({ name: "allCouples" }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("challenges");
  c.fields.removeByName("allCouples");
  app.save(c);
});
