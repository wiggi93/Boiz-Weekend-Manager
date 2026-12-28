/// <reference path="../pb_data/types.d.ts" />

// Event invitations. On create → ping the invitee (push + email) with a link to
// accept/decline. Plus a contacts endpoint so a host only sees friends and
// people they've shared an event with (not the whole user base).

// --- New invite → push + email the invitee ---
onRecordAfterCreateSuccess((e) => {
  try {
    const push = require(`${__hooks}/push_lib.js`);
    const rec = e.record;
    const invitedUser = rec.get("invitedUser");
    const invitedBy = rec.get("invitedBy");
    const eventId = rec.get("event");
    const nameOf = (col, id, field) => { try { return e.app.findRecordById(col, id).get(field) || ""; } catch (_) { return ""; } };
    const evName = nameOf("events", eventId, "name") || "einem Event";
    const hostName = nameOf("users", invitedBy, "displayName") || "Jemand";
    const url = `/?invite=${rec.id}`;

    push.notify(e.app, {
      users: [invitedUser], category: "event", actor: invitedBy,
      title: "🎉 Einladung: " + evName,
      body: `${hostName} lädt dich zu "${evName}" ein — tippen zum Beitreten.`,
      url: url,
      tag: `invite-${rec.id}`,
    });

    try {
      const settings = e.app.settings();
      if (settings.smtp && settings.smtp.enabled) {
        const to = nameOf("users", invitedUser, "email");
        if (to) {
          const front = ($os.getenv("APP_FRONTEND_URL") || "https://boiz.dr-disco.eu").replace(/\/$/, "");
          const link = front + url;
          const html =
            `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">` +
            `<h2 style="color:#d93a71">🍻 Du bist eingeladen!</h2>` +
            `<p style="font-size:15px;line-height:1.5;color:#222"><b>${hostName}</b> lädt dich zum Event <b>„${evName}"</b> ein.</p>` +
            `<p style="margin:24px 0"><a href="${link}" style="background:#d93a71;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Zum Event & beitreten</a></p>` +
            `<p style="font-size:13px;color:#666">Oder öffne die App und schau unter deinen Einladungen. Kein Interesse? Einfach ignorieren.</p>` +
            `<hr style="border:none;border-top:1px solid #ddd;margin:20px 0">` +
            `<div style="font-size:12px;color:#888">Automatische Nachricht vom Boiz Weekend Manager.</div>` +
            `</div>`;
          e.app.newMailClient().send(new MailerMessage({
            from: { address: settings.meta.senderAddress, name: settings.meta.senderName },
            to: [{ address: to }],
            subject: `🍻 Einladung zu „${evName}"`,
            html: html,
          }));
        }
      }
    } catch (err) { console.log("[invite] email:", err); }
  } catch (err) { console.log("[invite] notify:", err); }
  e.next();
}, "invites");

// --- Answer → tell whoever invited ---
onRecordAfterUpdateSuccess((e) => {
  try {
    const rec = e.record;
    const status = rec.getString("status");
    if (status !== rec.original().getString("status") && (status === "accepted" || status === "declined")) {
      const nameOf = (col, id, field) => { try { return e.app.findRecordById(col, id).getString(field); } catch (_) { return ""; } };
      const who = nameOf("users", rec.getString("invitedUser"), "displayName") || "Jemand";
      const evName = nameOf("events", rec.getString("event"), "name");
      require(`${__hooks}/push_lib.js`).notify(e.app, {
        users: [rec.getString("invitedBy")], event: rec.getString("event"), category: "event", actor: rec.getString("invitedUser"),
        title: status === "accepted" ? `🎉 ${who} ist dabei` : `${who} hat abgesagt`,
        body: evName, url: `/?event=${rec.getString("event")}&goto=crew`, tag: `invite-${rec.id}`,
      });
    }
  } catch (err) { console.log("[invite] answer:", err); }
  e.next();
}, "invites");

// --- Contacts: friends and people the host has shared any event with (minus current members
//     and already-pending invites). POST { eventId }. Host only. ---
routerAdd("POST", "/api/invite/contacts", (e) => {
  if (!e.auth) return e.unauthorizedError("auth required", null);
  const data = new DynamicModel({ eventId: "" });
  e.bindBody(data);
  if (!data.eventId) return e.badRequestError("eventId required", null);
  const gate = require(`${__hooks}/jeopardy_lib.js`).jeoAuthOk(e, data.eventId);
  if (gate.err) return gate.err;

  try {
    // Friends first, then everybody from shared events.
    const p = require(`${__hooks}/friends_lib.js`).people(e.app, e.auth.id);
    const skip = {};
    for (const m of e.app.findRecordsByFilter("event_members", "event = {:e}", "", 1000, 0, { e: data.eventId })) skip[m.get("user")] = true;
    for (const inv of e.app.findRecordsByFilter("invites", 'event = {:e} && status = "pending"', "", 1000, 0, { e: data.eventId })) skip[inv.get("invitedUser")] = true;
    const out = Object.keys(p.users)
      .filter((id) => !skip[id] && (p.known[id] || p.friends.indexOf(id) !== -1))
      .map((id) => ({ id, displayName: p.users[id].displayName, emoji: p.users[id].emoji, friend: p.friends.indexOf(id) !== -1, last: (p.known[id] || {}).last || "" }))
      .sort((a, b) => (b.friend - a.friend) || a.displayName.localeCompare(b.displayName));
    return e.json(200, { contacts: out });
  } catch (err) { console.log("[invite] contacts:", err); return e.internalServerError("contacts failed", null); }
});
