/// <reference path="../pb_data/types.d.ts" />

// "Boizometer" (internally `skala`), see party_lib.js for the frame.
//
// Teams take turns, inside a team the performer rotates. A turn: everybody
// sees a category with a scale from 1 to 10 ("Todesursache", 1 = scheiße,
// 10 = geil), only the performer sees the number. They name an example that
// fits the number, the rest of the team picks a number together (`aim` is
// shared live) and locks it in. Exact = 3 points, 1 off = 1.
// After `rounds` turns per team the Partie ends (0 = open end).
//
// turn: { id, team, performer, cat, lo, hi, own, swaps, phase clue|guess|show,
//         clue, aim, value, pts, startedAt, endedAt }
// The number lives in party_secrets (key = turn id) until it is locked in.

const HOST = ["skip"];
const SWAPS = 3;
const push = { title: "🌡️ Boizometer startet", body: "Wie geil ist das auf einer Skala von 1 bis 10? Schnapp dir dein Handy." };

const lib = () => require(`${__hooks}/party_lib.js`);
const ptsFor = (d) => (d === 0 ? 3 : Math.abs(d) === 1 ? 1 : 0);

function pickCategory(ctx, skip) {
  const all = require(`${__hooks}/skala_cats.js`).SKALA_CATS;
  const used = {};
  for (const g of ctx.games.concat([ctx.game])) for (const t of (g.turns || [])) used[t.cat] = true;
  for (const c of (skip || [])) used[c] = true;
  let pool = all.filter(c => !used[c[0]]);
  if (!pool.length) pool = all.filter(c => (skip || []).indexOf(c[0]) === -1);
  return pool[Math.floor(Math.random() * pool.length)];
}

function startTurn(ctx, afterTeam) {
  const g = ctx.game;
  const i = afterTeam ? g.teams.findIndex(t => t.id === afterTeam) : -1;
  const team = g.teams[(i + 1) % g.teams.length];
  const performer = team.members[(team.next || 0) % team.members.length];
  team.next = (team.next || 0) + 1;
  const c = pickCategory(ctx);
  const turn = {
    id: lib().newId(), team: team.id, performer, cat: c[0], lo: c[1], hi: c[2], swaps: 0,
    phase: "clue", clue: "", aim: null, value: null, pts: 0, startedAt: ctx.now, endedAt: null,
  };
  g.turns.push(turn);
  lib().clearSecrets(ctx);
  lib().setSecret(ctx, turn.id, performer, { n: 1 + Math.floor(Math.random() * 10) });
}

function start(ctx, a) {
  const r = lib().readTeams(ctx, a.teams);
  if (r.error) return r;
  const g = ctx.game;
  g.teams = r.teams;
  g.rounds = Math.max(0, Math.min(30, Math.round(Number(a.rounds) || 0)));
  g.scores = {};
  for (const t of g.teams) g.scores[t.id] = 0;
  g.turns = [];
  startTurn(ctx, null);
  return { players: g.teams.reduce((l, t) => l.concat(t.members), []) };
}

function act(ctx, a) {
  const g = ctx.game;
  const turn = g.turns[g.turns.length - 1];
  if (a.turnId !== turn.id) return { error: "Der Zug ist schon vorbei." };
  const team = g.teams.find(t => t.id === turn.team);
  const performer = ctx.uid === turn.performer;
  const guesser = !performer && team.members.indexOf(ctx.uid) !== -1;
  const playing = ctx.host || g.teams.some(t => t.members.indexOf(ctx.uid) !== -1);

  if (a.action === "cat") { // another category, or an own one
    if (!performer) return { error: "Du bist nicht dran.", status: 403 };
    if (turn.phase !== "clue") return { error: "Dein Beispiel ist schon raus." };
    if (a.cat) {
      const cat = lib().text(a.cat, 60), lo = lib().text(a.lo, 30), hi = lib().text(a.hi, 30);
      if (cat.length < 2 || !lo || !hi) return { error: "Kategorie und beide Enden der Skala ausfüllen." };
      turn.cat = cat; turn.lo = lo; turn.hi = hi; turn.own = true;
      return { ok: true };
    }
    if (turn.swaps >= SWAPS) return { error: `Nur ${SWAPS}× tauschen pro Zug.` };
    const c = pickCategory(ctx, (turn.seen || []).concat([turn.cat]));
    turn.seen = (turn.seen || []).concat([turn.cat]);
    turn.cat = c[0]; turn.lo = c[1]; turn.hi = c[2]; turn.own = false;
    turn.swaps++;
    return { ok: true };
  }

  if (a.action === "clue") {
    if (!performer) return { error: "Du bist nicht dran.", status: 403 };
    if (turn.phase !== "clue") return { error: "Dein Beispiel ist schon raus." };
    turn.clue = lib().text(a.text, 120);
    turn.phase = "guess";
    return { ok: true };
  }

  if (a.action === "aim" || a.action === "lock") {
    if (!guesser) return { error: performer ? "Du kennst die Zahl ja schon 😉" : "Gerade rät ein anderes Team.", status: 403 };
    if (turn.phase !== "guess") return { error: turn.phase === "clue" ? "Erst kommt das Beispiel." : "Schon eingeloggt." };
    const n = Math.round(Number(a.n));
    if (!(n >= 1 && n <= 10)) return { error: "Eine Zahl von 1 bis 10." };
    turn.aim = n;
    turn.aimBy = ctx.uid;
    if (a.action === "aim") return { ok: true };
    const s = lib().getSecret(ctx, turn.id, turn.performer);
    if (!s) return { error: "Zahl nicht gefunden. Der Host kann den Zug überspringen." };
    turn.value = s.n;
    turn.pts = ptsFor(n - s.n);
    turn.phase = "show";
    turn.endedAt = ctx.now;
    g.scores[turn.team] = (g.scores[turn.team] || 0) + turn.pts;
    lib().clearSecrets(ctx);
    return { ok: true };
  }

  if (a.action === "next") {
    if (!playing) return { error: "Du spielst nicht mit.", status: 403 };
    if (turn.phase !== "show") return { error: "Erst wird geraten." };
    if (g.rounds && g.turns.length >= g.rounds * g.teams.length) return { ok: true, finish: true };
    startTurn(ctx, turn.team);
    return { ok: true };
  }

  if (a.action === "skip") { // host: same team, next performer
    if (turn.phase === "show") return { error: "Der Zug ist schon aufgelöst." };
    g.turns.pop();
    const i = g.teams.findIndex(t => t.id === turn.team);
    startTurn(ctx, g.teams[(i - 1 + g.teams.length) % g.teams.length].id);
    return { ok: true };
  }

  return { error: "Unbekannte Aktion." };
}

function finish(ctx) {
  const g = ctx.game;
  g.turns = g.turns.filter(t => t.endedAt);
  if (!g.turns.length) return { drop: true };
  const ids = g.teams.map(t => t.id);
  g.result = { places: ids.length > 1 ? lib().placesOf(ids, g.scores) : null };
  return {};
}

module.exports = { HOST, push, start, act, finish };
