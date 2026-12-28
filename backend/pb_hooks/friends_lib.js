/// <reference path="../pb_data/types.d.ts" />

// Friends: one row per pair (`a` asked `b`), independent of events. Friends
// can write to each other and be invited without sharing an event.

const { notify } = require(`${__hooks}/push_lib.js`);

const rowOf = (app, x, y) => {
  try { return app.findFirstRecordByFilter("friends", "(a = {:x} && b = {:y}) || (a = {:y} && b = {:x})", { x, y }); } catch (_) { return null; }
};

const eventsOf = (app, uid) => app.findRecordsByFilter("event_members", "user = {:u}", "", 500, 0, { u: uid }).map((m) => m.getString("event"));

function canTalk(app, x, y) {
  if (!x || !y || x === y) return false;
  const row = rowOf(app, x, y);
  if (row && row.getString("status") === "accepted") return true;
  const mine = eventsOf(app, x);
  return eventsOf(app, y).some((id) => mine.indexOf(id) !== -1);
}

function act(app, auth, action, uid) {
  let out = null, push = null;
  app.runInTransaction((tx) => {
    let other;
    try { other = tx.findRecordById("users", uid); } catch (_) { out = { error: "Diese Person gibt es nicht mehr." }; return; }
    if (uid === auth.id) { out = { error: "Mit dir selbst bist du hoffentlich schon befreundet." }; return; }
    const row = rowOf(tx, auth.id, uid);
    const pending = row && row.getString("status") === "pending";
    if (action === "request" || action === "accept") {
      if (row && !pending) { out = { status: "accepted" }; return; }
      if (pending && row.getString("a") === auth.id) { out = action === "request" ? { status: "sent" } : { error: "Die Anfrage muss die andere Person annehmen." }; return; }
      if (pending) { // they asked first → asking back is a yes
        row.set("status", "accepted"); tx.save(row);
        out = { status: "accepted" }; push = "accepted"; return;
      }
      if (action === "accept") { out = { error: "Die Anfrage gibt es nicht mehr." }; return; }
      if (!other.get("approved") && other.get("role") !== "admin") { out = { error: "Dieses Konto ist noch nicht freigeschaltet." }; return; }
      const rec = new Record(tx.findCollectionByNameOrId("friends"));
      rec.set("a", auth.id); rec.set("b", uid); rec.set("status", "pending"); tx.save(rec);
      out = { status: "sent" }; push = "request"; return;
    }
    if (action === "remove") { if (row) tx.delete(row); out = { status: "none" }; return; }
    out = { error: "Unbekannte Aktion." };
  });
  if (push) {
    const name = auth.getString("displayName") || "Jemand";
    notify(app, {
      users: [uid], category: "friend", actor: auth.id,
      title: push === "request" ? `👋 ${name} möchte mit dir befreundet sein` : `🤝 ${name} und du seid jetzt befreundet`,
      body: push === "request" ? "Dann könnt ihr euch schreiben und zu Events einladen." : "Schreib doch gleich was.",
      url: push === "request" ? "/?goto=friends" : `/?goto=chat&chat=${auth.id}`, tag: `friend-${auth.id}`,
    });
  }
  return out;
}

// Everybody I have something to do with, in one answer: friends, requests in
// both directions, people from shared events and partners of old chats.
function people(app, uid) {
  const friends = [], incoming = [], outgoing = [], known = {}, ids = {};
  for (const r of app.findRecordsByFilter("friends", "a = {:u} || b = {:u}", "", 1000, 0, { u: uid })) {
    const mineAsked = r.getString("a") === uid;
    const other = r.getString(mineAsked ? "b" : "a");
    ids[other] = true;
    if (r.getString("status") === "accepted") friends.push(other); else (mineAsked ? outgoing : incoming).push(other);
  }
  const events = [];
  for (const id of eventsOf(app, uid)) { try { events.push(app.findRecordById("events", id)); } catch (_) {} }
  events.sort((x, y) => (x.getString("created") < y.getString("created") ? 1 : -1));
  for (const ev of events) {
    for (const m of app.findRecordsByFilter("event_members", "event = {:e}", "", 500, 0, { e: ev.id })) {
      const o = m.getString("user");
      if (o === uid) continue;
      ids[o] = true;
      if (known[o]) known[o].n++; else known[o] = { n: 1, last: ev.getString("name") };
    }
  }
  const rows = arrayOf(new DynamicModel({ sender: "", to: "" }));
  app.db().newQuery("SELECT DISTINCT sender, `to` FROM messages WHERE `to` != '' AND (sender = {:u} OR `to` = {:u})").bind({ u: uid }).all(rows);
  for (const r of rows) ids[r.sender === uid ? r.to : r.sender] = true;
  const users = {};
  for (const id of Object.keys(ids)) {
    try { const u = app.findRecordById("users", id); users[id] = { id, displayName: u.getString("displayName"), emoji: u.getString("emoji") }; } catch (_) {}
  }
  const alive = (l) => l.filter((id) => users[id]);
  return { users, friends: alive(friends), incoming: alive(incoming), outgoing: alive(outgoing), known };
}

// One reaction per person and message; the same emoji again takes it back.
function react(app, auth, id, emoji) {
  if (["❤️", "😂", "👍", "🔥", "🎉", "😮", "🕺"].indexOf(emoji) === -1) return { error: "Unbekannte Reaktion." };
  let out = null;
  app.runInTransaction((tx) => {
    const m = tx.findRecordById("messages", id);
    let r = {};
    try { r = JSON.parse(m.getString("reactions")) || {}; } catch (_) {}
    if (r[auth.id] === emoji) delete r[auth.id]; else r[auth.id] = emoji;
    m.set("reactions", r); tx.save(m);
    out = { reactions: r };
  });
  return out;
}

module.exports = { canTalk, act, people, react };
