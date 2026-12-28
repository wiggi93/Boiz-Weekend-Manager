/// <reference path="../pb_data/types.d.ts" />

// Jeopardy rounds. The heavy lifting + the auth gate live in jeopardy_lib.js
// and are require()d INSIDE each handler — PocketBase runs route handlers in
// an isolated JSVM scope, so file-level functions here are NOT visible inside
// them (that caused "jeoAuthOk is not defined").

// POST /api/jeopardy/start-round
//   { eventId, categories:[ordered names], aiCategories:[subset to AI-gen],
//     flagQuestions:"[...]" (JSON string, prebuilt offline), surprise:bool,
//     wait:bool (default true), boards:1|2, split:n (2 boards: the first n
//     categories are board 1, the rest board 2 with doubled values) }
// Categories with enough unseen catalog questions are served instantly; the
// rest are generated in parallel in the background (jeopardy.gen shows the
// progress via realtime). wait=false returns 202 right away — the app does
// that; wait=true (MCP) blocks until the round is there or ~2 min passed.
routerAdd("POST", "/api/jeopardy/start-round", (e) => {
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  const data = new DynamicModel({ eventId: "", categories: [], aiCategories: [], flagQuestions: "", surprise: false, wait: true, boards: 0, split: 0 });
  e.bindBody(data);
  if (!data.eventId) return e.badRequestError("eventId required", null);
  const gate = lib.jeoAuthOk(e, data.eventId);
  if (gate.err) return gate.err;

  let jrec;
  try { jrec = e.app.findFirstRecordByFilter("jeopardy", "event = {:ev}", { ev: data.eventId }); }
  catch (_) { return e.notFoundError("jeopardy state not found", null); }

  const clean = (arr) => (Array.isArray(arr) ? arr : [])
    .filter(c => typeof c === "string" && c.trim().length > 0).map(c => c.trim());

  let fqRaw = [];
  try { fqRaw = JSON.parse(data.flagQuestions || "[]"); } catch (_) { fqRaw = []; }
  const flagQuestions = (Array.isArray(fqRaw) ? fqRaw : [])
    .filter(f => f && f.flagCode && f.category)
    .map(f => ({
      category: String(f.category), level: Number(f.level) || 1, type: "flag", flagCode: String(f.flagCode),
      q: String(f.q || "Welches Land zeigt diese Flagge?"), a: String(f.a || ""),
    }));

  const r = lib.startRound(e.app, {
    jrec, actor: gate.auth.id, surprise: !!data.surprise, boards: Number(data.boards) || 1, split: Number(data.split) || 0,
    categories: clean(data.categories), aiCategories: clean(data.aiCategories), flagQuestions,
  });
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  if (r.done) return e.json(200, { ok: true, instant: true, roundId: r.roundId, push: r.push });
  if (!data.wait) return e.json(202, { ok: true, pending: true, jobId: r.jobId });

  const w = lib.waitForJob(e.app, jrec.id, r.jobId, 140000);
  if (w.error) return e.internalServerError(w.error, null);
  if (w.pending) return e.json(202, { ok: true, pending: true, jobId: r.jobId });
  return e.json(200, { ok: true, roundId: w.roundId, push: w.push || {} });
});

// Internal: generate ONE category of a job (or refill the pool). Fired by
// startRound at the server itself; guarded by an in-memory token.
routerAdd("POST", "/api/jeopardy/_part", (e) => {
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  const data = new DynamicModel({ mode: "job", jrecId: "", jobId: "", category: "", items: "" });
  e.bindBody(data);
  if (e.request.header.get("x-jeo-internal") !== lib.internalToken(e.app)) return e.forbiddenError("nope", null);
  if (data.mode !== "fan" && (!data.jrecId || !data.category)) return e.badRequestError("missing", null);
  try { lib.runPart(e.app, { mode: data.mode, jrecId: data.jrecId, jobId: data.jobId, category: data.category, items: data.items }); }
  catch (err) { console.log("[jeopardy] part crashed:", err); }
  return e.json(200, { ok: true });
});

// POST /api/jeopardy/generate { eventId, category, level, exclude:[answers], replaceCid }
// Replacement for ONE question ("Frage taugt nicht"): an unseen catalog
// question if there is one (instant), otherwise a fresh generation.
// Returns { questions: [q] }. Legacy body { categories:[c], avoid } still works.
routerAdd("POST", "/api/jeopardy/generate", (e) => {
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  const data = new DynamicModel({ eventId: "", category: "", categories: [], level: 0, exclude: [], avoid: [], replaceCid: "" });
  e.bindBody(data);
  if (!data.eventId) return e.badRequestError("eventId required", null);
  const gate = lib.jeoAuthOk(e, data.eventId);
  if (gate.err) return gate.err;
  let jrec;
  try { jrec = e.app.findFirstRecordByFilter("jeopardy", "event = {:ev}", { ev: data.eventId }); }
  catch (_) { return e.notFoundError("jeopardy state not found", null); }

  const category = String(data.category || (Array.isArray(data.categories) && data.categories[0]) || "").trim();
  if (!category) return e.badRequestError("category required", null);
  const exclude = [].concat(Array.isArray(data.exclude) ? data.exclude : [], Array.isArray(data.avoid) ? data.avoid : [])
    .filter(x => typeof x === "string");
  const r = lib.replaceQuestion(e.app, {
    jrec, actor: gate.auth.id, category, level: Math.min(5, Math.max(1, Number(data.level) || 1)),
    exclude, replaceCid: String(data.replaceCid || ""),
  });
  if (r.error) return e.internalServerError(r.error, null);
  return e.json(200, { questions: [r.question] });
});

// GET /api/jeopardy/categories → { groups: [{ group, cats: [{ name, surprise }] }] }
// The one category catalog; the app's dice roll from it.
routerAdd("GET", "/api/jeopardy/categories", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  return e.json(200, { groups: lib.categoryGroups() });
});

// Farbgedächtnis: a player's secret colour guess for an open colour tile
// { eventId, roundId, qi, h, s, b } (HSB). Once everybody has guessed, the
// guesses are shown to everybody by themselves.
routerAdd("POST", "/api/jeopardy/color", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  const data = new DynamicModel({ eventId: "", roundId: "", qi: -1, h: 0, s: 0, b: 0 });
  e.bindBody(data);
  let jrec;
  try { jrec = e.app.findFirstRecordByFilter("jeopardy", "event = {:ev}", { ev: data.eventId }); }
  catch (_) { return e.notFoundError("jeopardy state not found", null); }
  const r = lib.colorGuess(e.app, { jrec, actor: e.auth.id, roundId: data.roundId, qi: Number(data.qi), h: data.h, s: data.s, b: data.b });
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true, revealed: !!r.all });
});

// Farbgedächtnis: the colour I'm dialing, for those who have handed in.
routerAdd("POST", "/api/jeopardy/color-live", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({ eventId: "", roundId: "", qi: -1, h: 0, s: 0, b: 0 });
  e.bindBody(data);
  const r = require(`${__hooks}/jeopardy_lib.js`).colorLive(e.app, { eventId: data.eventId, actor: e.auth.id, roundId: data.roundId, qi: Number(data.qi), h: data.h, s: data.s, b: data.b });
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true });
});

// Farbgedächtnis, host only: step "show" uncovers everybody's guess (before
// all have guessed), step "reveal" scores them and books the points.
routerAdd("POST", "/api/jeopardy/color-reveal", (e) => {
  const lib = require(`${__hooks}/jeopardy_lib.js`);
  const data = new DynamicModel({ eventId: "", roundId: "", qi: -1, step: "reveal" });
  e.bindBody(data);
  const gate = lib.jeoAuthOk(e, data.eventId);
  if (gate.err) return gate.err;
  let jrec;
  try { jrec = e.app.findFirstRecordByFilter("jeopardy", "event = {:ev}", { ev: data.eventId }); }
  catch (_) { return e.notFoundError("jeopardy state not found", null); }
  const o = { jrec, roundId: data.roundId, qi: Number(data.qi) };
  const r = data.step === "show" ? lib.colorShow(e.app, o) : lib.colorReveal(e.app, o);
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true });
});
