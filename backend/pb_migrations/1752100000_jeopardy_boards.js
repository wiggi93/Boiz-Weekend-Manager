/// <reference path="../pb_data/types.d.ts" />

// Jeopardy "2 Boards": a game can have a second board with other categories
// and doubled values (200-1000), so trailing players can catch up. The host's
// choice (1 or 2) is remembered on the jeopardy row; the board split itself
// lives in the round json (`boards`, `board`, `split`, questions' `board`).

migrate((app) => {
  const j = app.findCollectionByNameOrId("jeopardy");
  if (!j.fields.getByName("boards")) {
    j.fields.add(new NumberField({ name: "boards", onlyInt: true, min: 0, max: 2 }));
    app.save(j);
  }
}, (app) => {
  const j = app.findCollectionByNameOrId("jeopardy");
  if (j.fields.getByName("boards")) {
    j.fields.removeByName("boards");
    app.save(j);
  }
});
