/// <reference path="../pb_data/types.d.ts" />

// Jeopardy difficulty recalibration: 100 = really easy, 500 = hard. Catalog
// questions remember which prompt calibration wrote them (`calib`); rounds
// only reuse questions of the current calibration, so the older, too hard
// 100/200 questions stop showing up (they stay as data and for the
// "already seen" history).

migrate((app) => {
  const c = app.findCollectionByNameOrId("jeo_questions");
  if (!c.fields.getByName("calib")) {
    c.fields.add(new NumberField({ name: "calib", onlyInt: true }));
    app.save(c);
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("jeo_questions");
  if (c.fields.getByName("calib")) {
    c.fields.removeByName("calib");
    app.save(c);
  }
});
