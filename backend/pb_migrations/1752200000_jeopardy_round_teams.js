/// <reference path="../pb_data/types.d.ts" />

// Jeopardy rounds now keep the team split they were played with
// (`round.teams`), so reshuffling teams later no longer rewrites the scores
// and leaderboard points of finished rounds. Older rounds get the current
// split frozen in, the best guess there is.

migrate((app) => {
  const parse = (rec, field) => {
    try { const s = rec.getString(field); if (s && (s[0] === "[" || s[0] === "{")) return JSON.parse(s); } catch (_) {}
    return null;
  };
  for (const j of app.findAllRecords("jeopardy")) {
    const rounds = parse(j, "rounds");
    if (!Array.isArray(rounds) || !rounds.length) continue;
    const teams = (parse(j, "teams") || []).filter(t => t && t.id && Array.isArray(t.members));
    let changed = false;
    for (const r of rounds) {
      if (r && !Array.isArray(r.teams)) { r.teams = teams; changed = true; }
    }
    if (!changed) continue;
    j.set("rounds", rounds);
    app.saveNoValidate(j);
  }
}, () => {});
