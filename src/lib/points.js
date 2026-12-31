// Wettkämpfe (generic competitions: Beer Pong, Padel, Darts, Go-Kart …).
// A match is either a DUEL (sides of players, one side wins) or a RANKING
// (every player placed). Points come from the competition's settings.
export const DEFAULT_PLACE_POINTS = [5, 3, 1];

export const placePointsOf = (comp) => (Array.isArray(comp?.placePoints) && comp.placePoints.length ? comp.placePoints : DEFAULT_PLACE_POINTS);

export const matchPointsFor = (userId, comp, m) => {
  if (!comp || !m) return 0;
  if (comp.format === 'ranking') {
    const idx = (m.places || []).indexOf(userId);
    return idx >= 0 ? (Number(placePointsOf(comp)[idx]) || 0) : 0;
  }
  const sides = Array.isArray(m.sides) ? m.sides : [];
  const w = Number(m.winner);
  if (!(w >= 0) || !sides[w]) return 0;
  return sides[w].includes(userId) ? (Number(comp.pointsWin) || 0) : 0;
};

export const matchPlayers = (m) => (m?.places?.length ? m.places : (m?.sides || []).flat());

const computeCompetitionPoints = (userId, competitions, matches) => {
  if (!Array.isArray(competitions) || !Array.isArray(matches)) return 0;
  const byId = {};
  for (const c of competitions) byId[c.id] = c;
  let total = 0;
  for (const m of matches) total += matchPointsFor(userId, byId[m.competition], m);
  return total;
};

// Levels are stored as 1..5 (matches the generator prompt). Points displayed
// and scored are level × 100, so the board reads 100, 200, 300, 400, 500.
const levelPoints = (level) => {
  const n = Number(level) || 0;
  return n >= 10 ? n : n * 100;
};

// 2-board games: everything on board 2 counts double (200 … 1000).
// „Was fehlt?“ tiles are always worth 300 (board 2: 600).
const JEO_COLOR_PTS = 300;

export const qPoints = (q) => (q?.type === 'color' ? JEO_COLOR_PTS : levelPoints(q?.level)) * (q?.board === 2 ? 2 : 1);

const jeopardyTeams = (jeopardy) => (Array.isArray(jeopardy?.teams) ? jeopardy.teams : []);

export const jeopardyTeamOf = (teams, uid) => { for (const t of (teams || [])) if ((t?.members || []).includes(uid)) return t.id; return null; };

// Per-tile raw scores: winner +pts, everyone else who tried −half. Colour
// tiles can have several winners (a tie; in team mode one per winning team).
export const jeopardyRawScores = (round) => {
  const map = {};
  for (const q of round?.questions || []) {
    const pts = qPoints(q);
    const winners = Array.isArray(q.winners) ? q.winners : (q.winnerUserId ? [q.winnerUserId] : []);
    for (const w of winners) map[w] = (map[w] || 0) + pts;
    const penalty = Math.floor(pts / 2);
    for (const u of q.triedUsers || []) {
      if (!u || u === q.winnerUserId) continue;
      map[u] = (map[u] || 0) - penalty;
    }
  }
  return map;
};

// Teams a round is played with: its own snapshot (rounds since the snapshot
// was added), else the current split.
export const jeoRoundTeams = (round, jeopardy) => (Array.isArray(round?.teams)
  ? round.teams.filter(t => t && t.id && Array.isArray(t.members) && t.members.length)
  : jeopardyTeams(jeopardy));

// Per-player round scores. In team mode every team member shares the team total.
export const jeopardyRoundScores = (round, jeopardy) => {
  const raw = jeopardyRawScores(round);
  const teams = jeoRoundTeams(round, jeopardy);
  if (teams.length === 0) return raw;
  const teamTotal = {};
  for (const [uid, s] of Object.entries(raw)) { const t = jeopardyTeamOf(teams, uid) || `solo-${uid}`; teamTotal[t] = (teamTotal[t] || 0) + s; }
  const out = {};
  for (const t of teams) for (const u of (t.members || [])) out[u] = teamTotal[t.id] || 0;
  for (const uid of Object.keys(raw)) { if (!jeopardyTeamOf(teams, uid)) out[uid] = teamTotal[`solo-${uid}`] || 0; }
  return out;
};

// Per-team round scores (for ranking teams).
export const jeopardyRoundTeamScores = (round, teams) => {
  const raw = jeopardyRawScores(round);
  const ts = {};
  for (const t of teams) ts[t.id] = 0;
  for (const [uid, s] of Object.entries(raw)) { const t = jeopardyTeamOf(teams, uid); if (t) ts[t] = (ts[t] || 0) + s; }
  return ts;
};

// Place of one entry among { id: score } (0 = first). A tie shares the better
// place, like in every other game.
export const placeIndexOf = (scores, id) => (id in scores
  ? Object.values(scores).filter(v => v > scores[id]).length : -1);

export const computeJeopardyPoints = (userId, jeopardy) => {
  if (!jeopardy) return 0;
  const positionPts = Array.isArray(jeopardy.pointsPerPosition) ? jeopardy.pointsPerPosition : [];
  let total = 0;
  for (const r of jeopardy.rounds || []) {
    if (!r.finishedAt) continue;
    const teams = jeoRoundTeams(r, jeopardy);
    if (teams.length > 0) {
      const myTeam = jeopardyTeamOf(teams, userId);
      if (!myTeam) continue;
      const idx = placeIndexOf(jeopardyRoundTeamScores(r, teams), myTeam);
      if (idx >= 0 && idx < positionPts.length) total += positionPts[idx] || 0;
    } else {
      const idx = placeIndexOf(jeopardyRawScores(r), userId);
      if (idx >= 0 && idx < positionPts.length) total += positionPts[idx] || 0;
    }
  }
  return total;
};

// Peer challenges: a player earns `reward` when a challenge assigned to them
// is marked done, and loses `penalty` when it's marked failed. Open challenges
// don't count yet.
export const computeChallengePoints = (userId, challenges, entries = []) => {
  if (!Array.isArray(challenges)) return 0;
  let total = 0;
  const groupById = {};
  for (const c of challenges) {
    if (c.group) { groupById[c.id] = c; continue; } // group → scored per entry below
    const reward = Number(c.reward) || 0;
    if (c.status === 'done') {
      if (c.toUser === userId) total += reward;
      // Secret challenge: the proposer pays the reward out of their own points.
      if (c.secret && c.fromUser === userId) total -= reward;
    } else if (c.status === 'failed') {
      if (c.toUser === userId) total -= Number(c.penalty) || 0;
    }
  }
  // Group challenges: each participant (or couple) is scored by their entry's verdict.
  if (Array.isArray(entries)) {
    for (const en of entries) {
      if (en.user !== userId && en.partner !== userId) continue; // a couple shares one entry
      const c = groupById[en.challenge];
      if (!c) continue;
      if (en.status === 'done') total += Number(c.reward) || 0;
      else if (en.status === 'failed') total -= Number(c.penalty) || 0;
    }
  }
  return total;
};

export const computeTotalPoints = (userId, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party) =>
  computeCompetitionPoints(userId, competitions, matches)
  + computeJeopardyPoints(userId, jeopardy)
  + ggPointsBreakdown(userId, gg).reduce((n, x) => n + x.pts, 0)
  + swPointsBreakdown(userId, sw).reduce((n, x) => n + x.pts, 0)
  + wzPointsBreakdown(userId, wz).reduce((n, x) => n + x.pts, 0)
  + partyPoints(userId, party)
  + computeChallengePoints(userId, challenges, challengeEntries)
  + (Number(s?.bonus) || 0); // manual host adjustment

// ---------- Was fehlt? (until the end of 2026 „Farbgedächtnis“) ----------
// Colour tiles: a logo or flag with one striking colour left out (marked {C}
// in its SVG), or a picture with a mask (see colorImage.js). Everybody dials that colour in secret, the host reveals, the
// best team gets the points (see colorGuess / colorReveal in jeopardy_lib.js).

export const isJeoColorCat = (c) => /^(was fehlt\s*\??|farbged(ä|ae)chtnis)$/i.test(String(c || '').trim());
// Saved settings and older rounds may still carry the old name.
export const jeoCatName = (c) => (isJeoColorCat(c) ? 'Was fehlt?' : c);
export const isJeoQuoteCat = (c) => String(c || '').trim().toLowerCase() === 'zitate';

// Background generation of the next round (jeopardy.gen, via realtime) —
// shown to everyone, so nobody wonders whether something is happening. The
// app stays usable; the round appears by itself.
export const JEO_GEN_STALE_MS = 6 * 60 * 1000;

// ============================================================
// Kitty Split (Kassensturz)
// ============================================================

// What each participant owes for ONE expense.
//
// `exp.shares[partyId]` may pin a person to a fixed € amount or a percentage
// of the expense; everyone else splits whatever is left, equally. With no
// `shares` at all this is exactly the old "split evenly" behaviour, so older
// expenses keep their numbers.
export function expenseShares(exp, validIds) {
  const parts = (exp.participants || []).filter(pid => validIds.includes(pid));
  if (parts.length === 0) return {};
  const amount = Number(exp.amount) || 0;
  const shares = (exp.shares && typeof exp.shares === 'object') ? exp.shares : {};
  const out = {};
  const evenly = [];
  let allocated = 0;
  for (const pid of parts) {
    const s = shares[pid];
    const val = Number(s?.value);
    if (s?.type === 'fixed' && val > 0) { out[pid] = val; allocated += val; }
    else if (s?.type === 'percent' && val > 0) { const a = amount * val / 100; out[pid] = a; allocated += a; }
    else evenly.push(pid);
  }
  if (evenly.length) {
    // Never hand out negative shares if the fixed/percent parts already
    // exceed the total — the payer simply eats the difference.
    const each = Math.max(0, amount - allocated) / evenly.length;
    for (const pid of evenly) out[pid] = each;
  }
  return out;
}

export function kittySettlement(expenses, parties) {
  const balances = {};
  for (const p of parties) balances[p.id] = 0;
  const validIds = parties.map(p => p.id);
  for (const exp of expenses) {
    const owed = expenseShares(exp, validIds);
    for (const [pid, share] of Object.entries(owed)) {
      if (pid === exp.paidBy) continue;
      balances[pid] = (balances[pid] || 0) - share;
      if (balances[exp.paidBy] !== undefined) {
        balances[exp.paidBy] += share;
      }
    }
  }
  const debtors  = Object.entries(balances).filter(([, b]) => b < -0.005).map(([id, b]) => ({ id, b })).sort((a, c) => a.b - c.b);
  const creditors = Object.entries(balances).filter(([, b]) => b > 0.005).map(([id, b]) => ({ id, b })).sort((a, c) => c.b - a.b);
  const txs = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(-debtors[i].b, creditors[j].b);
    txs.push({ from: debtors[i].id, to: creditors[j].id, amount: amt });
    debtors[i].b += amt;
    creditors[j].b -= amt;
    if (Math.abs(debtors[i].b) < 0.005) i++;
    if (Math.abs(creditors[j].b) < 0.005) j++;
  }
  return txs;
}

export const ggNorm = (s) => String(s || '').normalize('NFC').trim().toLowerCase()
  .replace(/^(der|die|das|den|dem|ein|eine|einen|the|a|an)\s+/, '')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '');

// Answers of `uids` in a revealed round, grouped by (merged) key, biggest first.
export function ggGroups(round, uids) {
  const answers = round?.answers || {};
  const merges = round?.merges || {};
  const byKey = {};
  for (const u of uids) {
    const text = answers[u];
    if (!text) continue;
    const k = merges[u] || ggNorm(text) || `_${u}`;
    (byKey[k] = byKey[k] || { key: k, uids: [], texts: [] }).uids.push(u);
    const t = String(text).trim();
    if (!byKey[k].texts.some(x => x.toLowerCase() === t.toLowerCase())) byKey[k].texts.push(t);
  }
  return Object.values(byKey).sort((a, b) => b.uids.length - a.uids.length);
}

export const ggTeamRoundScore = (round, team) => {
  if (!round?.revealedAt) return 0;
  const best = ggGroups(round, team.members || [])[0];
  return best && best.uids.length >= 2 ? best.uids.length : 0;
};

export const ggGameTotals = (game) => {
  const out = {};
  for (const t of (game?.teams || [])) out[t.id] = (game.rounds || []).reduce((n, r) => n + ggTeamRoundScore(r, t), 0);
  return out;
};

// Place with ties sharing the better place (5, 5, 3 → 1., 1., 3.).
export const ggPlaceOf = (totals, teamId) => 1 + Object.values(totals).filter(v => v > (totals[teamId] || 0)).length;

// Leaderboard points per finished Partie: the team's place → pointsPerPosition.
export function ggPointsBreakdown(userId, gg) {
  const out = [];
  if (!gg) return out;
  const pts = Array.isArray(gg.pointsPerPosition) ? gg.pointsPerPosition : [5, 3, 2, 1];
  (Array.isArray(gg.games) ? gg.games : []).forEach((g, gi) => {
    if (!g?.finishedAt || (g.teams || []).length < 2) return; // one team = co-op, no ranking
    const team = (g.teams || []).find(t => (t.members || []).includes(userId));
    if (!team) return;
    const totals = ggGameTotals(g);
    const place = ggPlaceOf(totals, team.id);
    out.push({ gameNo: gi + 1, place, score: totals[team.id] || 0, pts: Number(pts[place - 1]) || 0 });
  });
  return out;
}

// ============================================================
// Stichwort — word-clue team game. Fixed board of 25 words with a secret
// key (team / neutral / trap); every team has one clue giver per Partie who
// sees the key, gives one word + a number, the team covers words. A team
// wins when all its words are covered. All writes via /api/sw/action
// (hooks); the key is readable only by the clue givers (sw_secrets).
// ============================================================

// Leaderboard points per finished Partie (team place → pointsPerPosition).
export function swPointsBreakdown(userId, sw) {
  const out = [];
  if (!sw) return out;
  const pts = Array.isArray(sw.pointsPerPosition) ? sw.pointsPerPosition : [5, 3, 2, 1];
  (Array.isArray(sw.games) ? sw.games : []).forEach((g, gi) => {
    if (!g?.finishedAt || (g.teams || []).length < 2) return; // one team = co-op
    const team = (g.teams || []).find(t => (t.members || []).includes(userId));
    if (!team) return;
    let place;
    if (g.result?.places) place = g.result.places[team.id];
    else { const s = g.scores || {}; place = 1 + Object.values(s).filter(v => v > (s[team.id] || 0)).length; } // v1 Partien
    if (!place) return;
    out.push({ gameNo: gi + 1, place, score: g.result ? swRemaining(g, team.id) : ((g.scores || {})[team.id] || 0), pts: Number(pts[place - 1]) || 0, v2: !!g.result });
  });
  return out;
}

export const swRemaining = (game, teamId) =>
  ((game?.counts || {})[teamId] || 0) - Object.values(game?.revealed || {}).filter(o => o === teamId).length;

export function swTurnInfo(sw, meId) {
  const games = Array.isArray(sw?.games) ? sw.games : [];
  const g = games[games.length - 1];
  const game = g && !g.finishedAt ? g : null;
  const last = game?.turns?.[game.turns.length - 1];
  const turn = last && !last.endedAt ? last : null;
  const team = turn ? (game.teams || []).find(t => t.id === turn.team) : null;
  return {
    games, game, turn, team,
    iTip: !!turn && turn.tipper === meId,
    iGuess: !!turn && !!team && (team.members || []).includes(meId) && turn.tipper !== meId,
  };
}

// ============================================================
// Wortzirkus — party game for one room: each turn one player explains
// (5 forbidden words), draws (live on every phone) or mimes a term against
// the clock. All writes via /api/wz/action (hooks); the term is only
// readable by the performer (and the other teams in explain turns, who
// watch the forbidden words); drawings stream through wz_strokes.
// ============================================================

export const WZ_MODE = {
  explain: { icon: '🗣️', label: 'Erklären', you: 'Du erklärst', rule: 'Erklär die Begriffe, ohne sie oder eines der Tabuwörter zu sagen. Die anderen Teams passen auf.', coopRule: 'Erklär die Begriffe, ohne sie oder eines der Tabuwörter zu sagen. Rutscht dir eins raus: überspringen.' },
  draw: { icon: '✏️', label: 'Zeichnen', you: 'Du zeichnest', rule: 'Zeichne auf deinem Handy, alle sehen live mit. Keine Buchstaben oder Zahlen, nicht sprechen.' },
  mime: { icon: '🎭', label: 'Pantomime', you: 'Du machst es vor', rule: 'Nur Gesten und Bewegung: kein Wort, kein Geräusch, nicht auf Dinge zeigen.' },
};

export const wzPts = (n) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

export function wzTurnInfo(wz) {
  const games = Array.isArray(wz?.games) ? wz.games : [];
  const g = games[games.length - 1];
  const game = g && !g.finishedAt ? g : null;
  const last = game?.turns?.[game.turns.length - 1];
  const turn = last && !last.endedAt ? last : null;
  const team = turn ? (game.teams || []).find(t => t.id === turn.team) : null;
  return { games, game, turn, team };
}

// Leaderboard points per finished Partie (team place → pointsPerPosition).
export function wzPointsBreakdown(userId, wz) {
  const out = [];
  if (!wz) return out;
  const pts = Array.isArray(wz.pointsPerPosition) ? wz.pointsPerPosition : [5, 3, 2, 1];
  (Array.isArray(wz.games) ? wz.games : []).forEach((g, gi) => {
    if (!g?.finishedAt || !g.result?.places || (g.teams || []).length < 2) return;
    const team = g.teams.find(t => (t.members || []).includes(userId));
    if (!team) return;
    const place = g.result.places[team.id];
    if (!place) return;
    out.push({ gameNo: gi + 1, place, score: (g.scores || {})[team.id] || 0, pts: Number(pts[place - 1]) || 0 });
  });
  return out;
}

// ============================================================
// Party games — shared frame. One party_games row per event and game, all
// writes via /api/party/action (hooks, see party_lib.js); what only one
// person may know comes from party_secrets.
// ============================================================

export const PARTY_KINDS = ['skala', 'imposter'];

export function partyInfo(row) {
  const games = Array.isArray(row?.games) ? row.games : [];
  const g = games[games.length - 1];
  const game = g && !g.finishedAt ? g : null;
  const turn = game?.turns?.[game.turns.length - 1] || null;
  const team = turn ? (game.teams || []).find(t => t.id === turn.team) || null : null;
  return { games, game, turn, team };
}

// Leaderboard points per finished Partie: place of the team (or of the
// player in games without teams) → pointsPerPosition.
export function partyPointsBreakdown(userId, row) {
  const pts = Array.isArray(row?.pointsPerPosition) ? row.pointsPerPosition : [5, 3, 2, 1];
  const out = [];
  (Array.isArray(row?.games) ? row.games : []).forEach((g, gi) => {
    if (!g?.finishedAt || !g.result?.places) return;
    const id = g.teams ? g.teams.find(t => (t.members || []).includes(userId))?.id : userId;
    const place = id && g.result.places[id];
    if (place) out.push({ gameNo: gi + 1, place, score: (g.scores || {})[id] || 0, pts: Number(pts[place - 1]) || 0 });
  });
  return out;
}

export const partyPoints = (userId, party) =>
  PARTY_KINDS.reduce((sum, k) => sum + partyPointsBreakdown(userId, party?.[k]).reduce((n, x) => n + x.pts, 0), 0);

export const usersMap = (members) => Object.fromEntries(members.filter(m => m.expand?.user).map(m => [m.expand.user.id, m.expand.user]));
