/// <reference path="../pb_data/types.d.ts" />

// "Gleich gedacht" routes + answer guards. Logic in gg_lib.js, require()d
// inside each handler (JSVM scope isolation).

// POST /api/gg/action { eventId, action, ...args } — who may do what: denied()
// in gg_lib.js.
// actions: startGame{teams, total, host} | newRound{after, category} |
//          rollCategory{category} | reveal{roundId} | cancelRound |
//          merge{roundId, uids, key} | finishGame{gameId} |
//          deleteGame{gameId} | setPoints{pointsPerPosition}
routerAdd("POST", "/api/gg/action", (e) => {
  const lib = require(`${__hooks}/gg_lib.js`);
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({
    eventId: "", action: "", teams: [], category: "", roundId: "", uids: [], key: "", gameId: "", pointsPerPosition: [],
    total: 0, host: "", after: "",
  });
  e.bindBody(data);
  if (!data.eventId || !data.action) return e.badRequestError("eventId + action required", null);
  const eventHost = !require(`${__hooks}/jeopardy_lib.js`).jeoAuthOk(e, data.eventId).err;
  const r = lib.action(e.app, data.eventId, e.auth.id, {
    action: data.action, teams: data.teams, category: data.category, roundId: data.roundId,
    uids: data.uids, key: data.key, gameId: data.gameId, pointsPerPosition: data.pointsPerPosition,
    total: data.total, host: data.host, after: data.after, eventHost,
  });
  if (r.error) return e.json(400, { status: 400, message: r.error, data: {} });
  return e.json(200, { ok: true, category: r.category || null });
});

onRecordCreateRequest((e) => {
  const lib = require(`${__hooks}/gg_lib.js`);
  const why = lib.checkAnswer(e.app, e.record);
  if (why) throw new BadRequestError(why);
  e.next();
  try { lib.markSubmitted(e.app, e.record.getString("event"), e.record.getString("round"), e.record.getString("user")); }
  catch (err) { console.log("[gg] markSubmitted:", err); }
}, "gg_answers");

onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/gg_lib.js`);
  const why = lib.checkAnswer(e.app, e.record);
  if (why) throw new BadRequestError(why);
  e.next();
}, "gg_answers");
