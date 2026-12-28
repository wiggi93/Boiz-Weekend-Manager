/// <reference path="../pb_data/types.d.ts" />

// Friends, reactions and the checks for new chat messages.

routerAdd("GET", "/api/friends/people", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  return e.json(200, require(`${__hooks}/friends_lib.js`).people(e.app, e.auth.id));
});

routerAdd("POST", "/api/friends/action", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  if (!e.auth.get("approved") && e.auth.get("role") !== "admin") return e.forbiddenError("Dein Konto ist noch nicht freigeschaltet.", null);
  const data = new DynamicModel({ action: "", user: "" });
  e.bindBody(data);
  const r = require(`${__hooks}/friends_lib.js`).act(e.app, e.auth, String(data.action), String(data.user));
  return r.error ? e.badRequestError(r.error, null) : e.json(200, r);
});

// Anyone who can read a message can react to it.
routerAdd("POST", "/api/chat/react", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({ id: "", emoji: "" });
  e.bindBody(data);
  let m = null;
  try { m = e.app.findRecordById("messages", String(data.id)); } catch (_) {}
  if (!m || !e.app.canAccessRecord(m, e.requestInfo(), m.collection().viewRule)) return e.notFoundError("Nachricht nicht gefunden.", null);
  const r = require(`${__hooks}/friends_lib.js`).react(e.app, e.auth, m.id, String(data.emoji));
  return r.error ? e.badRequestError(r.error, null) : e.json(200, r);
});

// A direct message needs a connection between the two and never carries an
// event (older app versions still send one).
onRecordCreateRequest((e) => {
  const rec = e.record;
  const to = rec.getString("to");
  if (!rec.getString("text").trim() && !rec.getUnsavedFiles("photo").length) throw new BadRequestError("Die Nachricht ist leer.");
  rec.set("reactions", {});
  if (to) {
    rec.set("event", "");
    if (!e.auth || !require(`${__hooks}/friends_lib.js`).canTalk(e.app, e.auth.id, to)) {
      throw new BadRequestError("Ihr müsst befreundet sein oder ein gemeinsames Event haben.");
    }
  }
  e.next();
}, "messages");
