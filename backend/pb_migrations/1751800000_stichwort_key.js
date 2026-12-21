/// <reference path="../pb_data/types.d.ts" />

// Stichwort v2: fixed 25-word board with a secret key for the whole Partie.
// sw_secrets now holds ONE row per clue giver and Partie: `turn` carries the
// Partie id, `key` maps every board word to its owner (team id | "neutral" |
// "trap"). The unique index moves from (turn) to (turn, user).

migrate((app) => {
  const c = app.findCollectionByNameOrId("sw_secrets");
  c.fields.add(new JSONField({ name: "key", maxSize: 20000 }));
  c.indexes = ["CREATE UNIQUE INDEX idx_sw_secret_game_user ON sw_secrets (turn, user)"];
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("sw_secrets");
  c.fields.removeByName("key");
  c.indexes = ["CREATE UNIQUE INDEX idx_sw_secret_turn ON sw_secrets (turn)"];
  app.save(c);
});
