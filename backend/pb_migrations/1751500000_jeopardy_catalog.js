/// <reference path="../pb_data/types.d.ts" />

// Jeopardy question catalog + background generation state.
//
// jeo_questions — every AI question ever generated, across all events. A
//   round first takes questions from here that none of the players has seen
//   yet (instant start); only missing categories are generated. Each
//   generation writes two candidates per level, so the unused half stays in
//   the pool for the next round. `seenBy` lists the user ids who already got
//   the question on their board; `flagged` hides questions that failed the
//   lint or were replaced as "taugt nicht". No API rules: only hooks touch it.
//
// jeopardy.gen — the running generation job of an event (null when idle).
//   Clients read it via realtime to show "Fragen werden generiert … 3/5".

migrate((app) => {
  const catalog = new Collection({
    name: "jeo_questions",
    type: "base",
    fields: [
      { name: "catKey",   type: "text", required: true, max: 80 },
      { name: "category", type: "text", max: 80 },
      { name: "level",    type: "number", min: 1, max: 5, onlyInt: true },
      { name: "subtopic", type: "text", max: 120 },
      { name: "q",        type: "text", required: true, max: 800 },
      { name: "a",        type: "text", required: true, max: 200 },
      { name: "aKey",     type: "text", max: 200 },
      { name: "seenBy",   type: "json", maxSize: 20000 },
      { name: "uses",     type: "number", onlyInt: true },
      { name: "flagged",  type: "bool" },
      { name: "note",     type: "text", max: 200 },
      { name: "model",    type: "text", max: 60 },
      { name: "created",  type: "autodate", onCreate: true },
      { name: "updated",  type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_jeoq_cat ON jeo_questions (catKey, level)",
      "CREATE INDEX idx_jeoq_akey ON jeo_questions (aKey)",
    ],
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
  });
  app.save(catalog);

  const jeo = app.findCollectionByNameOrId("jeopardy");
  jeo.fields.add(new JSONField({ name: "gen", maxSize: 2000000 }));
  app.save(jeo);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("jeo_questions")); } catch (_) {}
  try {
    const jeo = app.findCollectionByNameOrId("jeopardy");
    jeo.fields.removeByName("gen");
    app.save(jeo);
  } catch (_) {}
});
