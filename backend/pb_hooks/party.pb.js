/// <reference path="../pb_data/types.d.ts" />

// Party games — POST /api/party/action { eventId, kind, action, ... }.
// Shared handling in party_lib.js, rules per game in <kind>_lib.js
// (require()d inside the handler, JSVM scope isolation).
routerAdd("POST", "/api/party/action", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  let a = {};
  try { a = JSON.parse(JSON.stringify(e.requestInfo().body || {})); } catch (_) {}
  if (!a.eventId || !a.kind || !a.action) return e.badRequestError("eventId + kind + action required", null);
  const r = require(`${__hooks}/party_lib.js`).action(e.app, String(a.eventId), e.auth, String(a.kind), a);
  if (r.error) return e.json(r.status || 400, { status: r.status || 400, message: r.error, data: {} });
  return e.json(200, { ok: true });
});
