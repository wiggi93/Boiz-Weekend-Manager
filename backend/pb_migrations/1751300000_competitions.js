/// <reference path="../pb_data/types.d.ts" />

// Wettkämpfe: one generic points module replaces Flunkyball and the "eigene
// Module" (Beer Pong, Padel, …). A competition is either a duel (sides, the
// winning side gets pointsWin each) or a ranking (placements → placePoints).
// Results are separate rows so recording one is a single small insert, and
// anyone in the event may record — the creator or a host may fix/delete.
//
// Data migration: every decided flunky game and every decided custom-module
// set (current + archived games) becomes a duel match, so nobody loses points.
// Old collections stay untouched (hidden in the app) as a safety net.
// Drinks (beer/mische) no longer score — that module is gone.

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");
  const hostRule = '@request.auth.role = "admin" || event.createdBy = @request.auth.id || event.hostUsers ~ @request.auth.id';

  const competitions = new Collection({
    name: "competitions",
    type: "base",
    fields: [
      { name: "event",       type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "name",        type: "text", required: true, max: 60 },
      { name: "emoji",       type: "text", max: 16 },
      { name: "format",      type: "select", maxSelect: 1, required: true, values: ["duel", "ranking"] },
      { name: "pointsWin",   type: "number", min: 0, max: 1000 },
      { name: "placePoints", type: "json", maxSize: 2000 },
      { name: "createdBy",   type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "created",     type: "autodate", onCreate: true },
      { name: "updated",     type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_comp_event ON competitions (event)"],
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.id != "" && createdBy = @request.auth.id',
    updateRule: '@request.auth.id != "" && (createdBy = @request.auth.id || ' + hostRule + ')',
    deleteRule: '@request.auth.id != "" && (createdBy = @request.auth.id || ' + hostRule + ')',
  });
  app.save(competitions);

  const matches = new Collection({
    name: "competition_matches",
    type: "base",
    fields: [
      { name: "competition", type: "relation", collectionId: competitions.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "event",       type: "relation", collectionId: events.id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "sides",       type: "json", maxSize: 20000 },  // [[uid,…],[uid,…]] (duel)
      { name: "winner",      type: "number", min: -1, max: 50 }, // side index, -1 = draw
      { name: "score",       type: "json", maxSize: 1000 },   // [a, b] optional
      { name: "places",      type: "json", maxSize: 20000 },  // [uid,…] in finishing order (ranking)
      { name: "createdBy",   type: "relation", collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "created",     type: "autodate", onCreate: true },
      { name: "updated",     type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_cmatch_event ON competition_matches (event)",
      "CREATE INDEX idx_cmatch_comp ON competition_matches (competition)",
    ],
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.id != "" && createdBy = @request.auth.id',
    updateRule: '@request.auth.id != "" && (createdBy = @request.auth.id || ' + hostRule + ')',
    deleteRule: '@request.auth.id != "" && (createdBy = @request.auth.id || ' + hostRule + ')',
  });
  app.save(matches);

  // ---- data migration ----------------------------------------------------
  // JSON fields come back from rec.get() as raw bytes in the JSVM — read the
  // string form and parse it (same approach as push_lib.parseArr).
  const arr = (rec, f) => {
    try {
      const s = rec.getString(f);
      if (s && s.charAt(0) === "[") { const v = JSON.parse(s); if (Array.isArray(v)) return v; }
    } catch (_) {}
    return [];
  };
  const findAll = (name) => { try { return app.findAllRecords(name); } catch (err) { console.log("[competitions migration] read " + name + ":", err); return []; } };
  const creatorOf = (eventId) => { try { return app.findRecordById("events", eventId).get("createdBy") || ""; } catch (_) { return ""; } };
  const needsModule = {};

  const newComp = (eventId, name, emoji, pointsWin) => {
    const c = new Record(competitions);
    c.set("event", eventId);
    c.set("name", name);
    c.set("emoji", emoji || "🏆");
    c.set("format", "duel");
    c.set("pointsWin", Number(pointsWin) || 0);
    c.set("placePoints", [5, 3, 1]);
    const by = creatorOf(eventId);
    if (by) c.set("createdBy", by);
    app.save(c);
    needsModule[eventId] = true;
    return c;
  };
  const newMatch = (comp, sides, winner) => {
    const m = new Record(matches);
    m.set("competition", comp.id);
    m.set("event", comp.get("event"));
    m.set("sides", sides);
    m.set("winner", winner);
    m.set("score", []);
    m.set("places", []);
    if (comp.get("createdBy")) m.set("createdBy", comp.get("createdBy"));
    app.save(m);
  };

  // Flunkyball: games[{teamA, teamB, winner:'A'|'B'}]
  for (const f of findAll("flunky")) {
    const done = arr(f, "games").filter((g) => g && (g.winner === "A" || g.winner === "B"));
    if (!done.length) continue;
    const comp = newComp(f.get("event"), "Flunkyball", "🎳", f.get("pointsPerWin") || 3);
    for (const g of done) newMatch(comp, [g.teamA || [], g.teamB || []], g.winner === "A" ? 0 : 1);
  }

  // Custom modules: sets[{winner}] where winner = team id (teams mode) or uid (solo)
  for (const cm of findAll("custom_modules")) {
    const comp = newComp(cm.get("event"), cm.get("name") || "Wettkampf", cm.get("icon") || "🏆", cm.get("pointsPerWin") || 0);
    const games = [{ mode: cm.get("mode"), teams: arr(cm, "teams"), participants: arr(cm, "participants"), sets: arr(cm, "sets") }];
    for (const g of arr(cm, "games")) games.push(g || {});
    for (const g of games) {
      const mode = g.mode || cm.get("mode");
      const sets = Array.isArray(g.sets) ? g.sets : [];
      if (mode === "teams") {
        const teams = (Array.isArray(g.teams) ? g.teams : []).filter((t) => t && Array.isArray(t.members) && t.members.length);
        const sides = teams.map((t) => t.members);
        for (const s of sets) {
          const idx = teams.findIndex((t) => s && t.id === s.winner);
          if (idx >= 0) newMatch(comp, sides, idx);
        }
      } else {
        const players = Array.isArray(g.participants) ? g.participants.filter(Boolean) : [];
        for (const s of sets) {
          if (!s || !s.winner) continue;
          const roster = players.includes(s.winner) ? players : players.concat([s.winner]);
          newMatch(comp, roster.map((u) => [u]), roster.indexOf(s.winner));
        }
      }
    }
  }

  // events.modules: drop removed modules, switch on Wettkämpfe where needed.
  const removed = ["drinks", "flunky", "wine", "mostlikely", "werewolf"];
  for (const ev of findAll("events")) {
    const mods = arr(ev, "modules");
    let next = mods.filter((m) => removed.indexOf(m) === -1);
    if ((needsModule[ev.id] || mods.indexOf("flunky") !== -1) && next.indexOf("competitions") === -1) next = ["competitions"].concat(next);
    if (JSON.stringify(next) !== JSON.stringify(mods)) {
      ev.set("modules", next);
      app.saveNoValidate(ev);
    }
  }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("competition_matches")); } catch (_) {}
  try { app.delete(app.findCollectionByNameOrId("competitions")); } catch (_) {}
});
