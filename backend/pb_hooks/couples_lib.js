/// <reference path="../pb_data/types.d.ts" />

// Couples of an event: events.couples = [[userA, userB], …]. Everybody is in
// at most one couple. Hosts can pair anyone, members only themselves.

const { parseArr, eventMemberIds, notify } = require(`${__hooks}/push_lib.js`);

function read(ev) {
  return parseArr(ev, "couples").filter((c) => Array.isArray(c) && c.length === 2 && c[0] && c[1] && c[0] !== c[1]);
}

const partnerOf = (couples, uid) => {
  for (const c of couples) { if (c[0] === uid) return c[1]; if (c[1] === uid) return c[0]; }
  return null;
};

// partner "" → split up.
function setCouple(app, eventId, auth, user, partner) {
  let out = null, isHost = false;
  app.runInTransaction((tx) => {
    const ev = tx.findRecordById("events", eventId);
    const members = eventMemberIds(tx, eventId, null);
    isHost = auth.get("role") === "admin" || ev.get("createdBy") === auth.id || parseArr(ev, "hostUsers").indexOf(auth.id) !== -1;
    if (!isHost && members.indexOf(auth.id) === -1) { out = { error: "Du bist nicht in diesem Event." }; return; }
    if (members.indexOf(user) === -1 || (partner && members.indexOf(partner) === -1)) { out = { error: "Die Person ist nicht in diesem Event." }; return; }
    if (user === partner) { out = { error: "Ein Pärchen braucht zwei Personen." }; return; }
    let couples = read(ev);
    if (!partner) {
      const old = partnerOf(couples, user);
      if (!isHost && user !== auth.id && old !== auth.id) { out = { error: "Das können nur die beiden oder der Host ändern." }; return; }
      couples = couples.filter((c) => c.indexOf(user) === -1);
    } else {
      if (!isHost && user !== auth.id && partner !== auth.id) { out = { error: "Das können nur die beiden oder der Host ändern." }; return; }
      if (partnerOf(couples, user) === partner) { out = { couples }; return; }
      if (!isHost && (partnerOf(couples, user) || partnerOf(couples, partner))) { out = { error: "Eine der beiden Personen ist schon in einem Pärchen." }; return; }
      couples = couples.filter((c) => c.indexOf(user) === -1 && c.indexOf(partner) === -1);
      couples.push([user, partner]);
    }
    ev.set("couples", couples);
    tx.save(ev);
    out = { couples, changed: true };
  });
  if (out.changed && partner) {
    const nameOf = (id) => { try { return app.findRecordById("users", id).get("displayName") || "Jemand"; } catch (_) { return "Jemand"; } };
    for (const [a, b] of [[user, partner], [partner, user]]) {
      notify(app, {
        users: [a], event: eventId, category: "event", actor: auth.id,
        title: `💞 Du und ${nameOf(b)}`,
        body: "Ihr seid hier als Pärchen eingetragen und bekommt eure Challenges zusammen.",
        url: `/?event=${eventId}&goto=crew`, tag: `couple-${eventId}-${a}`,
      });
    }
  }
  return out;
}

// Somebody joined: if they were a couple at their latest other event and the
// partner is here too, pair them again.
function autoPair(app, eventId, uid) {
  const members = eventMemberIds(app, eventId, uid);
  if (!members.length) return;
  let partner = null, newest = "";
  for (const m of app.findRecordsByFilter("event_members", "user = {:u} && event != {:e}", "", 500, 0, { u: uid, e: eventId })) {
    try {
      const ev = app.findRecordById("events", m.get("event"));
      const p = partnerOf(read(ev), uid);
      const at = ev.getString("created");
      if (p && at > newest) { newest = at; partner = p; }
    } catch (_) {}
  }
  if (!partner || members.indexOf(partner) === -1) return;
  app.runInTransaction((tx) => {
    const ev = tx.findRecordById("events", eventId);
    const couples = read(ev);
    if (partnerOf(couples, uid) || partnerOf(couples, partner)) return;
    couples.push([partner, uid]);
    ev.set("couples", couples);
    tx.save(ev);
  });
}

function dropMember(app, eventId, uid) {
  let ev;
  try { ev = app.findRecordById("events", eventId); } catch (_) { return; } // event itself is gone
  const couples = read(ev);
  if (!partnerOf(couples, uid)) return;
  ev.set("couples", couples.filter((c) => c.indexOf(uid) === -1));
  app.save(ev);
}

module.exports = { read, partnerOf, setCouple, autoPair, dropMember };
