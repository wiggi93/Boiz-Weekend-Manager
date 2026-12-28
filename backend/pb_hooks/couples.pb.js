/// <reference path="../pb_data/types.d.ts" />

// Couples (see couples_lib.js).

// { eventId, user, partner } — partner "" splits the couple up.
routerAdd("POST", "/api/couples/set", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const d = new DynamicModel({ eventId: "", user: "", partner: "" });
  e.bindBody(d);
  if (!d.eventId || !d.user) return e.badRequestError("eventId und user erforderlich", null);
  let r;
  try { r = require(`${__hooks}/couples_lib.js`).setCouple(e.app, d.eventId, e.auth, d.user, d.partner); }
  catch (err) { console.log("[couples] set:", err); return e.badRequestError("Konnte das nicht speichern.", null); }
  if (r.error) return e.badRequestError(r.error, null);
  return e.json(200, { couples: r.couples });
});

// The field only changes through the route above; a normal event update never
// touches it (also keeps a stale client from writing an old list back).
onRecordUpdateRequest((e) => {
  try {
    const lib = require(`${__hooks}/couples_lib.js`);
    e.record.set("couples", lib.read(e.app.findRecordById("events", e.record.id)));
  } catch (err) { console.log("[couples] guard:", err); }
  e.next();
}, "events");

onRecordAfterCreateSuccess((e) => {
  try { require(`${__hooks}/couples_lib.js`).autoPair(e.app, e.record.get("event"), e.record.get("user")); }
  catch (err) { console.log("[couples] auto:", err); }
  e.next();
}, "event_members");

onRecordAfterDeleteSuccess((e) => {
  try { require(`${__hooks}/couples_lib.js`).dropMember(e.app, e.record.get("event"), e.record.get("user")); }
  catch (err) { console.log("[couples] leave:", err); }
  e.next();
}, "event_members");
