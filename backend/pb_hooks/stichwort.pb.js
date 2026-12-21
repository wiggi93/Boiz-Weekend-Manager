/// <reference path="../pb_data/types.d.ts" />

// "Stichwort" — POST /api/sw/action { eventId, action, ... }. Logic and
// per-action permissions in sw_lib.js (require()d inside the handler, JSVM
// scope isolation).
//   host:      startGame{teams, turnsPerTeam (= turn limit in co-op), local} | skip | finishGame |
//              deleteGame{gameId} | setPoints{pointsPerPosition}
//   tippgeber: clue{word, n}
//   team:      guess{word, turnId} | stop{turnId}
routerAdd("POST", "/api/sw/action", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({
    eventId: "", action: "", teams: [], turnsPerTeam: 0, local: false, word: "", n: 0, turnId: "", gameId: "", pointsPerPosition: [],
  });
  e.bindBody(data);
  if (!data.eventId || !data.action) return e.badRequestError("eventId + action required", null);
  const r = require(`${__hooks}/sw_lib.js`).action(e.app, data.eventId, e.auth, {
    action: data.action, teams: data.teams, turnsPerTeam: data.turnsPerTeam, local: data.local, word: data.word, n: data.n,
    turnId: data.turnId, gameId: data.gameId, pointsPerPosition: data.pointsPerPosition,
  });
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true, res: r.res || null });
});
