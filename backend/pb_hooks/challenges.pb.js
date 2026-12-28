/// <reference path="../pb_data/types.d.ts" />

// Challenge flow (non-secret, single):
//   voting  → the others tap a fair point value; majority reached → open (median)
//   open    → the challenged player reports "geschafft" (→ judging) or gives up (→ failed)
//   judging → the others vote zählt / zählt nicht; majority → done / failed
// Secret challenges stay creator-resolved. Hosts can override any step.
// The automatic steps live in the challenge_votes hooks below and save via
// e.app.save(), so they bypass the request guard.

// Guard: the challenged player (toUser) may only upload the photo proof and
// move their own challenge open → judging ("geschafft") or open → failed
// ("aufgeben"). The fromUser, event hosts and site admins keep full rights.
onRecordUpdateRequest((e) => {
  try {
    const auth = e.auth;
    if (!auth) { e.next(); return; }
    if (auth.get("role") === "admin" || (auth.isSuperuser && auth.isSuperuser())) { e.next(); return; }

    const rec = e.record; // record with the requested changes applied
    if (rec.get("fromUser") === auth.id) { e.next(); return; }

    // Event host?
    let isHost = false;
    try {
      const ev = e.app.findRecordById("events", rec.get("event"));
      const hosts = ev.get("hostUsers") || [];
      isHost = ev.get("createdBy") === auth.id || (Array.isArray(hosts) && hosts.indexOf(auth.id) !== -1);
    } catch (_) {}
    if (isHost) { e.next(); return; }

    // Otherwise: must be the toUser, and only the photo may differ.
    const original = e.app.findRecordById("challenges", rec.id);
    if (original.get("toUser") !== auth.id) {
      throw new ForbiddenError("Nur der Auftraggeber oder Host darf das ändern.");
    }
    const guarded = ["text", "reward", "penalty", "secret", "isPhoto", "fromUser", "toUser", "event"];
    for (const f of guarded) {
      if (String(rec.get(f)) !== String(original.get(f))) {
        throw new ForbiddenError("Du darfst hier nur den Fotobeweis hochladen.");
      }
    }
    const from = String(original.get("status") || "");
    const to = String(rec.get("status") || "");
    if (from !== to) {
      const claim = from === "open" && to === "judging" && !original.get("secret");
      const giveUp = from === "open" && to === "failed";
      if (!claim && !giveUp) throw new ForbiddenError("Den Status entscheidet die Gruppe.");
      if (claim && original.get("isPhoto") && !original.get("photo") && !rec.get("photo")) {
        throw new ForbiddenError("Erst den Fotobeweis hochladen.");
      }
    }
  } catch (err) {
    // constructor.name is not reliable in the JSVM — rethrow our own denials by status/message.
    if (err && (err.status === 403 || /darf|entscheid|Erst den|Nur der/.test(String(err.message || err)))) throw err;
    console.log("[challenge] guard:", err);
  }
  e.next();
}, "challenges");

// Guard for group-challenge entries: a plain participant may update their own
// entry's photo proof and report it as done ("claimed"). The verdict (done /
// failed) stays with the challenge creator, event hosts and site admins.
onRecordUpdateRequest((e) => {
  try {
    const auth = e.auth;
    if (!auth) { e.next(); return; }
    if (auth.get("role") === "admin" || (auth.isSuperuser && auth.isSuperuser())) { e.next(); return; }

    const rec = e.record; // record with the requested changes applied

    // Creator / event host?
    let privileged = false;
    try {
      const chal = e.app.findRecordById("challenges", rec.get("challenge"));
      if (chal.get("fromUser") === auth.id) privileged = true;
      if (!privileged) {
        const ev = e.app.findRecordById("events", chal.get("event"));
        const hosts = ev.get("hostUsers") || [];
        privileged = ev.get("createdBy") === auth.id || (Array.isArray(hosts) && hosts.indexOf(auth.id) !== -1);
      }
    } catch (_) {}
    if (privileged) { e.next(); return; }

    // Otherwise: must be the entry's own user (or the other half of the
    // couple), and only the photo may differ.
    const original = e.app.findRecordById("challenge_entries", rec.id);
    if (original.get("user") !== auth.id && original.get("partner") !== auth.id) {
      throw new ForbiddenError("Nur der Auftraggeber oder Host darf das ändern.");
    }
    const guarded = ["user", "partner", "challenge", "event"];
    for (const f of guarded) {
      if (String(rec.get(f)) !== String(original.get(f))) {
        throw new ForbiddenError("Du darfst hier nur deinen Fotobeweis hochladen.");
      }
    }
    // A participant may report their own entry as done ("claimed") or take
    // that back; the verdict itself stays with creator/host.
    const from = String(original.get("status") || "pending");
    const to = String(rec.get("status") || "pending");
    if (from !== to && !((from === "pending" && to === "claimed") || (from === "claimed" && to === "pending"))) {
      throw new ForbiddenError("Das Ergebnis entscheidet der Auftraggeber.");
    }
  } catch (err) {
    // constructor.name is not reliable in the JSVM — rethrow our own denials by status/message.
    if (err && (err.status === 403 || /darf|entscheid|Erst den|Nur der/.test(String(err.message || err)))) throw err;
    console.log("[challenge_entry] guard:", err);
  }
  e.next();
}, "challenge_entries");

// ---- Group challenges: tell the creator when somebody reports, and the
// people of an entry how it was decided. --------------------------------------
onRecordUpdateRequest((e) => {
  let before = "pending";
  try { before = e.app.findRecordById("challenge_entries", e.record.id).getString("status") || "pending"; } catch (_) {}
  e.next();
  try {
    const rec = e.record;
    const status = rec.getString("status") || "pending";
    if (status === before) return;
    const chal = e.app.findRecordById("challenges", rec.get("challenge"));
    const lib = require(`${__hooks}/push_lib.js`);
    const nameOf = (id) => { try { return e.app.findRecordById("users", id).get("displayName") || "Jemand"; } catch (_) { return "Jemand"; } };
    const actor = e.auth ? e.auth.id : null;
    const people = [rec.get("user"), rec.get("partner")].filter(Boolean);
    const eventId = rec.get("event");
    const text = chal.get("text") || "";
    const base = { event: eventId, category: "challenge", actor, url: `/?event=${eventId}&goto=challenges&challenge=${chal.id}` };
    if (status === "claimed") {
      const from = chal.get("fromUser");
      if (people.indexOf(from) === -1) {
        lib.notify(e.app, Object.assign({}, base, {
          users: [from], title: `${rec.get("photo") ? "📸" : "🙋"} ${people.map(nameOf).join(" & ")}: geschafft!`,
          body: `„${text}" — zählt das?`, tag: `chalentry-${rec.id}`,
        }));
      }
      lib.notify(e.app, Object.assign({}, base, {
        users: people, title: `💞 ${nameOf(actor)} hat für euch gemeldet`, body: `„${text}"`, tag: `chalentry-${rec.id}`,
      }));
    } else if (status === "done" || status === "failed") {
      const reward = Number(chal.get("reward")) || 0;
      lib.notify(e.app, Object.assign({}, base, {
        users: people,
        title: status === "done" ? `🏆 +${reward} ${reward === 1 ? "Punkt" : "Punkte"}!` : "❌ Zählt nicht",
        body: `„${text}"`, tag: `chalentry-${rec.id}`,
      }));
    }
  } catch (err) { console.log("[challenge_entry] push:", err); }
}, "challenge_entries");

// ---- Push when the challenged player reports "geschafft" ------------------
onRecordUpdateRequest((e) => {
  let before = "";
  try { before = String(e.app.findRecordById("challenges", e.record.id).get("status") || ""); } catch (_) {}
  e.next();
  try {
    const rec = e.record;
    if (before !== "open" || rec.get("status") !== "judging" || rec.get("secret")) return;
    const lib = require(`${__hooks}/push_lib.js`);
    const eventId = rec.get("event");
    const toUser = rec.get("toUser");
    let name = "Jemand";
    try { name = e.app.findRecordById("users", toUser).get("displayName") || name; } catch (_) {}
    const voters = lib.eventMemberIds(e.app, eventId, null).filter((id) => id !== toUser);
    lib.notify(e.app, {
      users: voters, event: eventId, category: "challenge", actor: toUser,
      title: `✅ ${name} sagt: geschafft!`,
      body: `„${rec.get("text")}" — zählt das? Tippen zum Abstimmen.`,
      url: `/?event=${eventId}&goto=challenges&challenge=${rec.id}`,
      tag: `chaljudge-${rec.id}`,
    });
  } catch (err) { console.log("[challenge] claim push:", err); }
}, "challenges");

// ---- Auto-advance a challenge once the group has spoken --------------------
// Runs after every vote. Majority = more than half of everyone except the
// challenged player. Hooks run in isolated scopes, so the logic is inlined in
// one function that both create and update handlers call via require().
onRecordAfterCreateSuccess((e) => {
  try { require(`${__hooks}/challenge_flow.js`).afterVote(e.app, e.record); }
  catch (err) { console.log("[challenge] auto-advance:", err); }
  e.next();
}, "challenge_votes");

onRecordAfterUpdateSuccess((e) => {
  try { require(`${__hooks}/challenge_flow.js`).afterVote(e.app, e.record); }
  catch (err) { console.log("[challenge] auto-advance:", err); }
  e.next();
}, "challenge_votes");
