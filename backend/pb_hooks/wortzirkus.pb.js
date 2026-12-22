/// <reference path="../pb_data/types.d.ts" />

// "Wortzirkus" — POST /api/wz/action { eventId, action, ... }. Logic and
// per-action permissions in wz_lib.js (require()d inside the handler, JSVM
// scope isolation).
//   host:      startGame{teams, modes, seconds, target, open} | skip | finishGame |
//              deleteGame{gameId} | setPoints{pointsPerPosition}
//   performer: pick{lvl} | go | card{n, ok, team, last}   (host may resolve too)
//   other teams (explain turns): tabu{n}
// go/card answer the performer with the next term ({key, word, tabu}).
routerAdd("POST", "/api/wz/action", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({
    eventId: "", action: "", teams: [], modes: [], seconds: 0, target: 0, open: false,
    lvl: 0, ok: false, last: false, n: 0, team: "", turnId: "", gameId: "", pointsPerPosition: [],
  });
  e.bindBody(data);
  if (!data.eventId || !data.action) return e.badRequestError("eventId + action required", null);
  const r = require(`${__hooks}/wz_lib.js`).action(e.app, data.eventId, e.auth, {
    action: data.action, teams: data.teams, modes: data.modes, seconds: data.seconds, target: data.target, open: data.open,
    lvl: data.lvl, ok: data.ok, last: data.last, n: data.n, team: data.team, turnId: data.turnId, gameId: data.gameId, pointsPerPosition: data.pointsPerPosition,
  });
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true, res: r.res || null, card: r.card || null });
});

// Drawing chunks: only the drawing player of the running draw turn.
onRecordCreateRequest((e) => {
  const why = require(`${__hooks}/wz_lib.js`).checkStroke(e.app, e.auth, e.record);
  if (why) throw new BadRequestError(why);
  e.next();
}, "wz_strokes");
