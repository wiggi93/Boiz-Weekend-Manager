/// <reference path="../pb_data/types.d.ts" />

// Web-Push triggers. The actual Web Push protocol (VAPID ES256 signing +
// payload encryption) is impossible in the JSVM, so sending is delegated to
// the push-sender sidecar (see /push-sender) reachable on the internal
// Docker network. Everything here is best-effort: a push failure must never
// break the actual write that triggered it.
//
// IMPORTANT: each hook handler runs in an isolated JSVM scope, so the shared
// helpers can't be file-level functions here — they live in push_lib.js and
// are require()d INSIDE each handler.
//
// Env (backend container):
//   VAPID_PUBLIC_KEY   — served to the frontend for pushManager.subscribe()
//   PUSH_SENDER_URL    — e.g. http://boiz-weekend-push:8030
//   PUSH_SENDER_TOKEN  — shared secret, must match the sidecar

// Frontend fetches the VAPID public key from here (so it lives in the HTPC
// .env, not in the repo / JS bundle).
routerAdd("GET", "/api/push/pubkey", (e) => {
  const key = $os.getenv("VAPID_PUBLIC_KEY") || "";
  return e.json(200, { key });
});

// Self-test: push ONLY to the caller's own devices. Nobody else is disturbed,
// so it's safe to fire any time — and it answers "is push broken, or does that
// person simply have none registered?" without guessing from logs.
routerAdd("POST", "/api/push/test", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  try {
    const push = require(`${__hooks}/push_lib.js`);
    const subs = e.app.findRecordsByFilter("push_subs", `user = "${e.auth.id}"`, "", 50, 0);
    const r = push.sendPushToUsers(e.app, [e.auth.id], {
      title: "🔔 Test-Benachrichtigung",
      body: "Wenn du das siehst, funktionieren Push-Nachrichten auf diesem Gerät.",
      url: "/",
      tag: `selftest-${Date.now()}`,
    });
    return e.json(200, {
      ok: true,
      devices: subs.length,
      reachable: (r && r.reachable ? r.reachable.length : 0),
      sent: (r && r.sent) || 0,
    });
  } catch (err) {
    console.log("[push] selftest:", err);
    return e.internalServerError("selftest failed: " + err, null);
  }
});

// ---- Trigger 1: new challenge → the challenged player, and (non-secret) the
// rest of the crew so they vote on the points. Everyone gets ONE personal
// inbox row that says what THEY should do. -------------------------------------
onRecordAfterCreateSuccess((e) => {
  try {
    const push = require(`${__hooks}/push_lib.js`);
    const rec = e.record;
    const toUser = rec.get("toUser");
    const fromUser = rec.get("fromUser");
    const eventId = rec.get("event");
    const secret = !!rec.get("secret");
    const group = !!rec.get("group");
    const text = rec.get("text") || "";
    const nameOf = (id) => { try { return e.app.findRecordById("users", id).get("displayName") || "Jemand"; } catch (_) { return "Jemand"; } };
    const fromName = nameOf(fromUser);
    const url = `/?event=${eventId}&goto=challenges&challenge=${rec.id}`;

    if (group) {
      const reward = Number(rec.get("reward")) || 0;
      push.notify(e.app, {
        users: push.parseArr(rec, "participants"), event: eventId, category: "challenge", actor: fromUser,
        title: (rec.get("couples") ? "💞 Pärchen-Challenge von " : "🎯 Challenge von ") + fromName,
        body: `${text} (${reward} ${reward === 1 ? "Punkt" : "Punkte"}${rec.get("couples") ? " für euch beide" : ""})`,
        url, tag: `chal-${rec.id}`,
      });
      e.next();
      return;
    }

    if (toUser && toUser !== fromUser) {
      push.notify(e.app, {
        users: [toUser], event: eventId, category: "challenge", actor: fromUser,
        title: "🎯 " + fromName + " fordert dich heraus",
        body: secret ? text : text + " — die Gruppe legt gerade die Punkte fest.",
        url, tag: `chal-${rec.id}`,
      });
    }
    if (!secret) {
      const voters = push.eventMemberIds(e.app, eventId, null).filter((id) => id !== toUser && id !== fromUser);
      push.notify(e.app, {
        users: voters, event: eventId, category: "challenge", actor: fromUser,
        title: "🗳️ Wie viele Punkte? " + fromName + " → " + nameOf(toUser),
        body: text, url, tag: `chalvote-${rec.id}`,
      });
    }
  } catch (err) { console.log("[push] challenge trigger:", err); }
  e.next();
}, "challenges");

// ---- Trigger 2: event flips to active → all members -----------------------
onRecordUpdateRequest((e) => {
  let wasActive = true;
  try {
    const original = e.app.findRecordById("events", e.record.id);
    wasActive = !!original.get("active");
  } catch (_) {}
  const nowActive = !!e.record.get("active");
  const actor = e.auth ? e.auth.id : null;
  e.next(); // persist first — only notify when the update actually succeeded
  try {
    if (!wasActive && nowActive) {
      const lib = require(`${__hooks}/push_lib.js`);
      lib.notify(e.app, {
        users: lib.eventMemberIds(e.app, e.record.id, actor), event: e.record.id, category: "event", actor,
        title: "🍻 Es geht los!", body: `„${e.record.get("name")}" ist jetzt live — rein da!`,
        url: `/?event=${e.record.id}`, tag: `event-live-${e.record.id}`,
      });
    }
  } catch (err) { console.log("[push] event trigger:", err); }
}, "events");

// ---- Trigger 3 (jeopardy round) is handled directly in the /start-round
//      route (jeopardy.pb.js).

// ---- Trigger 4a: new kitty expense → everyone who shares in it, each with
// THEIR own share in the message. -------------------------------------------
onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/push_lib.js`);
  let prev = [];
  try { prev = lib.parseArr(e.app.findRecordById("kitty", e.record.id), "expenses"); }
  catch (_) {}
  const next = lib.parseArr(e.record, "expenses");
  const eventId = e.record.get("event");
  e.next(); // persist first — only notify about writes that actually landed
  try {
    const known = {};
    for (const x of prev) if (x && x.id) known[x.id] = true;
    const added = next.filter((x) => x && x.id && !known[x.id]);
    if (added.length === 0) return;

    const nameOf = (id) => { try { return e.app.findRecordById("users", id).get("displayName") || "Jemand"; } catch (_) { return "Jemand"; } };
    const eur = (n) => (Math.round(n * 100) / 100).toFixed(2).replace(".", ",") + " €";

    for (const exp of added) {
      const payer = nameOf(exp.paidBy);
      const author = exp.createdBy || exp.paidBy;
      const owed = lib.expenseShares(exp);
      const desc = exp.desc || "Ausgabe";
      const total = Number(exp.amount) || 0;
      for (const uid of Object.keys(owed)) {
        const share = owed[uid];
        if (!uid || uid === author || !(share > 0.005)) continue;
        lib.notify(e.app, {
          users: [uid], event: eventId, category: "money", actor: author,
          title: `💸 ${desc} — dein Anteil ${eur(share)}`,
          body: `${payer} hat ${eur(total)} ausgelegt.`,
          url: `/?event=${eventId}&goto=kitty`, tag: `kitty-exp-${exp.id}`,
        });
      }
    }
  } catch (err) { console.log("[push] kitty expense trigger:", err); }
}, "kitty");

// ---- Trigger 4b: kitty — everyone marked done → all members ---------------
onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/push_lib.js`);
  let prevDone = [];
  try { prevDone = lib.parseArr(e.app.findRecordById("kitty", e.record.id), "done"); } catch (_) {}
  const nextDone = lib.parseArr(e.record, "done");
  const eventId = e.record.get("event");
  e.next();
  try {
    const memberIds = lib.eventMemberIds(e.app, eventId, null);
    const wasComplete = memberIds.length > 0 && memberIds.every((id) => prevDone.includes(id));
    const isComplete = memberIds.length > 0 && memberIds.every((id) => nextDone.includes(id));
    if (!wasComplete && isComplete) {
      lib.notify(e.app, {
        users: memberIds, event: eventId, category: "money",
        title: "💸 Kassensturz komplett",
        body: "Alle Ausgaben sind drin — ihr könnt jetzt ausgleichen.",
        url: `/?event=${eventId}&goto=kitty`, tag: `kitty-done-${e.record.id}`,
      });
    }
  } catch (err) { console.log("[push] kitty trigger:", err); }
}, "kitty");

// ---- Trigger 5: chat message → DM partner or the rest of the group --------
// Push only: messages live in the chat (with their own unread badge), not in
// the bell. One tag per conversation so a burst collapses into one banner.
onRecordAfterCreateSuccess((e) => {
  try {
    const lib = require(`${__hooks}/push_lib.js`);
    const rec = e.record;
    const sender = rec.get("sender");
    const to = rec.get("to");
    const eventId = rec.get("event");
    let name = "Jemand", emoji = "";
    try { const u = e.app.findRecordById("users", sender); name = u.get("displayName") || name; emoji = u.get("emoji") || ""; } catch (_) {}
    const text = String(rec.get("text") || "").slice(0, 180);
    if (to) {
      lib.notify(e.app, {
        users: [to], event: eventId, category: "message", actor: sender, inbox: false,
        title: `💬 ${emoji ? emoji + " " : ""}${name}`, body: text,
        url: `/?event=${eventId}&goto=chat&chat=${sender}`, tag: `msg-${eventId}-${sender}`,
      });
    } else {
      let evName = "Gruppe";
      try { evName = e.app.findRecordById("events", eventId).get("name") || evName; } catch (_) {}
      lib.notify(e.app, {
        users: lib.eventMemberIds(e.app, eventId, sender), event: eventId, category: "group", actor: sender, inbox: false,
        title: `💬 ${evName}`, body: `${name}: ${text}`,
        url: `/?event=${eventId}&goto=chat&chat=all`, tag: `msg-${eventId}-all`,
      });
    }
  } catch (err) { console.log("[push] message trigger:", err); }
  e.next();
}, "messages");

// A DM may only go to someone in the same event (the create rule already
// checks the sender's own membership).
onRecordCreateRequest((e) => {
  const to = e.record.get("to");
  if (to) {
    let ok = false;
    try { e.app.findFirstRecordByFilter("event_members", `event = "${e.record.get("event")}" && user = "${to}"`); ok = true; } catch (_) {}
    if (!ok) throw new BadRequestError("Die Person ist nicht in diesem Event.");
  }
  e.next();
}, "messages");
