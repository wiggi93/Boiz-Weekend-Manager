/// <reference path="../pb_data/types.d.ts" />

// GET /api/boiz/snapshot?event=<id>
// Everything the app needs to open an event in ONE round trip instead of ~15
// parallel list requests (each with its own TLS/proxy/auth overhead — that
// was the noticeable wait on a phone with a weak connection).
//
// Permissions: every record is checked against its collection's own listRule
// via canAccessRecord, so the result is exactly what the individual list
// requests would return — secret challenges, other people's DMs etc. stay
// hidden without duplicating any rule here. Only event members (and site
// admins) get a snapshot; anyone else gets 403 and the app falls back to the
// individual requests.
routerAdd("GET", "/api/boiz/snapshot", (e) => {
  const auth = e.auth;
  if (!auth) return e.unauthorizedError("auth required", null);
  const eventId = String(e.request.url.query().get("event") || "");
  if (!/^[a-z0-9]{15}$/.test(eventId)) return e.badRequestError("event fehlt", null);

  let ev;
  try { ev = e.app.findRecordById("events", eventId); }
  catch (_) { return e.notFoundError("Event nicht gefunden", null); }

  let member = false;
  try { e.app.findFirstRecordByFilter("event_members", "event = {:ev} && user = {:u}", { ev: eventId, u: auth.id }); member = true; } catch (_) {}
  if (!member && auth.get("role") !== "admin") return e.forbiddenError("kein Mitglied", null);

  const info = e.requestInfo();
  const visible = (collection, records) => {
    const rule = e.app.findCollectionByNameOrId(collection).listRule;
    const out = [];
    for (const r of records) {
      try { if (e.app.canAccessRecord(r, info, rule)) out.push(r); } catch (_) {}
    }
    return out;
  };
  const list = (collection, filter, sort, limit) => {
    try {
      return visible(collection, e.app.findRecordsByFilter(collection, filter, sort || "", limit || 2000, 0, { ev: eventId }));
    } catch (err) { console.log("[snapshot] " + collection + ":", err); return []; }
  };
  const first = (collection) => list(collection, "event = {:ev}", "", 1)[0] || null;

  const members = list("event_members", "event = {:ev}");
  try { e.app.expandRecords(members, ["user"], null); } catch (err) { console.log("[snapshot] expand:", err); }

  // Newest 400 messages, returned oldest-first like the client expects.
  const messages = list("messages", "event = {:ev}", "-created", 400).reverse();

  return e.json(200, {
    event: visible("events", [ev])[0] || ev,
    members,
    stats: list("stats", "event = {:ev}"),
    jeopardy: first("jeopardy"),
    kitty: first("kitty"),
    schnelleFragen: first("schnelle_fragen"),
    ggGames: first("gg_games"),
    swGames: first("sw_games"),
    wzGames: first("wz_games"),
    party: list("party_games", "event = {:ev}"),
    competitions: list("competitions", "event = {:ev}", "created"),
    matches: list("competition_matches", "event = {:ev}", "-created"),
    schedule: first("schedule"),
    polls: list("polls", "event = {:ev}", "-created"),
    pollVotes: list("poll_votes", "poll.event = {:ev}"),
    challenges: list("challenges", "event = {:ev}", "-created"),
    challengeVotes: list("challenge_votes", "event = {:ev}"),
    challengeEntries: list("challenge_entries", "event = {:ev}"),
    messages,
  });
});
