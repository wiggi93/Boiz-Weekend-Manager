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
  if (out.changed) syncChallenges(app, eventId);
  return out;
}

// Challenges for all couples follow the couples of the event: whoever is
// entered later gets them too, an untouched entry of a couple that no longer
// exists goes away. Entries with a photo, a report or a verdict always stay.
function syncChallenges(app, eventId) {
  const fresh = [];
  app.runInTransaction((tx) => {
    const couples = read(tx.findRecordById("events", eventId));
    const col = tx.findCollectionByNameOrId("challenge_entries");
    for (const ch of tx.findRecordsByFilter("challenges", "event = {:e} && couples = true && allCouples = true", "created", 200, 0, { e: eventId })) {
      const kept = [];
      for (const en of tx.findRecordsByFilter("challenge_entries", "challenge = {:c}", "", 500, 0, { c: ch.id })) {
        const a = en.getString("user"), b = en.getString("partner");
        const untouched = (en.getString("status") || "pending") === "pending" && !en.getString("photo");
        if (untouched && partnerOf(couples, a) !== b) tx.delete(en);
        else kept.push(a, b);
      }
      const added = couples.filter((c) => kept.indexOf(c[0]) === -1 && kept.indexOf(c[1]) === -1);
      for (const c of added) {
        const en = new Record(col);
        en.set("event", eventId); en.set("challenge", ch.id);
        en.set("user", c[0]); en.set("partner", c[1]); en.set("status", "pending");
        tx.save(en);
      }
      const people = kept.concat.apply(kept, added);
      if (added.length || people.length !== parseArr(ch, "participants").length) { ch.set("participants", people); tx.save(ch); }
      if (added.length) fresh.push({ ch, users: [].concat.apply([], added) });
    }
  });
  for (const f of fresh) {
    let from = "Jemand";
    try { from = app.findRecordById("users", f.ch.getString("fromUser")).get("displayName") || from; } catch (_) {}
    const reward = Number(f.ch.get("reward")) || 0;
    notify(app, {
      users: f.users, event: eventId, category: "challenge", actor: f.ch.getString("fromUser"),
      title: `💞 Pärchen-Challenge von ${from}`,
      body: `${f.ch.getString("text")} (${reward} ${reward === 1 ? "Punkt" : "Punkte"} für euch beide)`,
      url: `/?event=${eventId}&goto=challenges&challenge=${f.ch.id}`, tag: `chal-${f.ch.id}`,
    });
  }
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
  let paired = false;
  app.runInTransaction((tx) => {
    const ev = tx.findRecordById("events", eventId);
    const couples = read(ev);
    if (partnerOf(couples, uid) || partnerOf(couples, partner)) return;
    couples.push([partner, uid]);
    ev.set("couples", couples);
    tx.save(ev);
    paired = true;
  });
  if (paired) syncChallenges(app, eventId);
}

function dropMember(app, eventId, uid) {
  let ev;
  try { ev = app.findRecordById("events", eventId); } catch (_) { return; } // event itself is gone
  const couples = read(ev);
  if (!partnerOf(couples, uid)) return;
  ev.set("couples", couples.filter((c) => c.indexOf(uid) === -1));
  app.save(ev);
  syncChallenges(app, eventId);
}

module.exports = { read, partnerOf, setCouple, autoPair, dropMember };
