/// <reference path="../pb_data/types.d.ts" />

// Shared push helpers. NOTE: PocketBase JSVM runs every hook handler in an
// ISOLATED scope — top-level functions defined in a *.pb.js file are NOT
// visible inside its hook callbacks (that caused "sendPushToUsers is not
// defined"). The supported way to share code is a plain .js module (not
// *.pb.js, so it isn't auto-registered) pulled in with require() *inside*
// each handler. JSVM globals ($http, $os) are available here.

// Collect subscriptions for the given user ids and POST them to the
// push-sender sidecar. Prunes subscriptions the push service reports dead.
function sendPushToUsers(app, userIds, payload) {
  try {
    const url = $os.getenv("PUSH_SENDER_URL");
    // Returns { targeted, reachable, sent } so callers can tell the user how
    // many people a notification actually got to — a silent no-op looks like a
    // bug when in truth nobody had notifications enabled.
    const result = { targeted: Array.isArray(userIds) ? userIds.length : 0, reachable: [], sent: 0 };
    if (!url) { console.log("[push] PUSH_SENDER_URL not set — skip"); return result; }
    if (!Array.isArray(userIds) || userIds.length === 0) { console.log("[push] no target users"); return result; }

    const subs = [];
    const subIdByEndpoint = {};
    for (const uid of userIds) {
      if (!uid) continue;
      let records = [];
      try { records = app.findRecordsByFilter("push_subs", `user = "${uid}"`, "", 50, 0); }
      catch (err) { console.log("[push] subs lookup failed for", uid, err); continue; }
      for (const r of records) {
        const endpoint = r.get("endpoint");
        if (!endpoint) continue;
        // PocketBase returns a json field in a form that doesn't always
        // JSON.stringify back into a plain { p256dh, auth } object (it can
        // come through as a string / JSONRaw), which left web-push without
        // usable encryption keys → every send "failed". Normalise to a plain
        // object with the two string keys it needs.
        const raw = r.get("keys");
        let parsed = null;
        if (raw && typeof raw === "object" && (raw.p256dh || raw.auth)) {
          parsed = { p256dh: raw.p256dh, auth: raw.auth };
        } else {
          // string / JSONRaw / []byte — coerce to text, then parse
          try {
            const s = typeof raw === "string" ? raw : String(raw);
            if (s && s.indexOf("{") !== -1) parsed = JSON.parse(s);
          } catch (_) {}
        }
        const p256dh = parsed && parsed.p256dh;
        const auth = parsed && parsed.auth;
        if (!p256dh || !auth) { console.log("[push] sub missing keys, skip"); continue; }
        subs.push({ endpoint: endpoint, keys: { p256dh: String(p256dh), auth: String(auth) } });
        subIdByEndpoint[endpoint] = r.id;
        if (result.reachable.indexOf(uid) === -1) result.reachable.push(uid);
      }
    }
    console.log("[push] target users " + JSON.stringify(userIds) + " -> " + subs.length + " subscription(s)");
    if (subs.length === 0) return result;

    const res = $http.send({
      url: url.replace(/\/$/, "") + "/send",
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": "Bearer " + ($os.getenv("PUSH_SENDER_TOKEN") || ""),
      },
      body: JSON.stringify({ subscriptions: subs, payload: payload }),
      timeout: 20,
    });

    const bodyStr = typeof res.body === "string" ? res.body : toString(res.body);
    console.log("[push] sidecar status " + res.statusCode + " body " + (bodyStr || "").slice(0, 120));
    try {
      const out = JSON.parse(bodyStr);
      result.sent = Number(out.sent) || 0;
      for (const ep of out.gone || []) {
        const id = subIdByEndpoint[ep];
        if (!id) continue;
        try { app.delete(app.findRecordById("push_subs", id)); } catch (_) {}
      }
    } catch (_) {}
    return result;
  } catch (err) {
    console.log("[push] send failed:", err);
    return { targeted: 0, reachable: [], sent: 0 };
  }
}

// Member ids of an event (excluding `exceptId` when given).
function eventMemberIds(app, eventId, exceptId) {
  const ids = [];
  try {
    const members = app.findRecordsByFilter("event_members", `event = "${eventId}"`, "", 500, 0);
    for (const m of members) {
      const uid = m.get("user");
      if (uid && uid !== exceptId) ids.push(uid);
    }
  } catch (_) {}
  return ids;
}

// Read a JSON-array field reliably. PocketBase's record.get() on a json field
// can hand back a real array, a JSON string, OR a raw byte array (JSONRaw) —
// the last one made `participants` iterate over bytes (target users came out
// as [91,34,109,…] = the JSON text's char codes). Normalise to a JS array.
function parseArr(record, field) {
  try {
    const s = record.getString(field);
    if (s && s.charAt(0) === "[") { const v = JSON.parse(s); if (Array.isArray(v)) return v; }
  } catch (_) {}
  try {
    const v = record.get(field);
    if (Array.isArray(v)) {
      if (v.length === 0) return v;
      if (typeof v[0] !== "number") return v; // real array of strings/objects
      let s = ""; for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
      const p = JSON.parse(s); return Array.isArray(p) ? p : [];
    }
    if (typeof v === "string") { const p = JSON.parse(v); return Array.isArray(p) ? p : []; }
    const s = String(v); if (s && s.charAt(0) === "[") { const p = JSON.parse(s); return Array.isArray(p) ? p : []; }
  } catch (_) {}
  return [];
}

// Append an entry to the in-app notification feed (mirrors a push). Best-effort.
function logNotif(app, n) {
  try {
    const col = app.findCollectionByNameOrId("notifications");
    const rec = new Record(col);
    rec.set("event", n.event);
    rec.set("type", n.type || "");
    rec.set("title", n.title || "");
    rec.set("body", n.body || "");
    rec.set("url", n.url || "");
    if (n.createdBy) rec.set("createdBy", n.createdBy);
    app.save(rec);
  } catch (err) { console.log("[notif] log:", err); }
}

// ---- notify(): the ONE way to tell people something -----------------------
// Writes a row into each recipient's personal inbox (the bell) and sends a
// push to those who haven't switched the category off in their profile.
//   n = { users:[uid], event, category, title, body, url, tag, actor,
//         inbox: false → push only (chat messages live in the chat, not the bell) }
// Categories: challenge | message (DMs) | group (group chat) | friend | game | money | event
// Returns the sendPushToUsers result.
function pushAllowed(app, uid, category) {
  try {
    const s = app.findRecordById("users", uid).getString("notifPrefs");
    if (!s || s.charAt(0) !== "{") return true;
    const prefs = JSON.parse(s);
    return prefs[category] !== false;
  } catch (_) { return true; }
}

function notify(app, n) {
  const seen = {};
  const users = (Array.isArray(n.users) ? n.users : []).filter((u) => {
    if (!u || u === n.actor || seen[u]) return false;
    seen[u] = true; return true;
  });
  if (!users.length) return { targeted: 0, reachable: [], sent: 0 };

  if (n.inbox !== false) {
    let col = null;
    try { col = app.findCollectionByNameOrId("inbox"); } catch (err) { console.log("[notify] no inbox:", err); }
    if (col) {
      for (const uid of users) {
        try {
          const rec = new Record(col);
          rec.set("user", uid);
          if (n.event) rec.set("event", n.event);
          rec.set("category", n.category || "event");
          rec.set("title", String(n.title || "").slice(0, 140));
          rec.set("body", String(n.body || "").slice(0, 600));
          rec.set("url", String(n.url || "").slice(0, 300));
          if (n.actor) rec.set("actor", n.actor);
          rec.set("read", false);
          app.save(rec);
        } catch (err) { console.log("[notify] inbox row:", err); }
      }
    }
  }

  const pushTo = users.filter((u) => pushAllowed(app, u, n.category || "event"));
  if (!pushTo.length) return { targeted: users.length, reachable: [], sent: 0 };
  return sendPushToUsers(app, pushTo, {
    title: n.title || "",
    body: n.body || "",
    url: n.url || "/",
    tag: n.tag || ("n-" + Date.now()),
  });
}

// What each participant owes for ONE kitty expense. Mirrors expenseShares()
// in src/lib/points.js (and mcp-server/tools.js) — keep the three in sync.
// Without a `shares` map this is a plain even split, i.e. the old behaviour.
function expenseShares(exp) {
  const parts = Array.isArray(exp.participants) ? exp.participants.filter(Boolean) : [];
  if (parts.length === 0) return {};
  const amount = Number(exp.amount) || 0;
  const shares = (exp.shares && typeof exp.shares === "object") ? exp.shares : {};
  const out = {};
  const evenly = [];
  let allocated = 0;
  for (const pid of parts) {
    const s = shares[pid];
    const val = s ? Number(s.value) : NaN;
    if (s && s.type === "fixed" && val > 0) { out[pid] = val; allocated += val; }
    else if (s && s.type === "percent" && val > 0) { const a = amount * val / 100; out[pid] = a; allocated += a; }
    else evenly.push(pid);
  }
  if (evenly.length) {
    const each = Math.max(0, amount - allocated) / evenly.length;
    for (const pid of evenly) out[pid] = each;
  }
  return out;
}

module.exports = { sendPushToUsers, eventMemberIds, parseArr, logNotif, notify, pushAllowed, expenseShares };
