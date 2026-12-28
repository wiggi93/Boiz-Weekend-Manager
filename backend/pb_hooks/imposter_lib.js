/// <reference path="../pb_data/types.d.ts" />

// "Imposter", see party_lib.js for the frame. Everybody plays for themselves.
//
// A round: all players get the same secret word, the imposter(s) only
// its category. Everybody says something about their word in turn, then a secret
// vote with one pick per imposter. Caught = among the most-voted (as many as
// there are imposters, a tie at the cut catches nobody of the tied). A caught
// imposter gets one guess at the word.
//
// Points: imposter not caught 3 · caught but word guessed 2 · every other
// player 1 per right vote, +1 if all imposters are caught and nobody guesses
// the word.
//
// round: { id, order, phase talk|vote|guess|done, voted, votes, imps, accused,
//          word, cat, guess {by, text, ok}, pts, startedAt, endedAt }
// Secrets: key = round id → own card (user) / the truth (user "");
//          key = `${id}:v` → own vote. imps, votes and word only reach the
//          public row once they may be known.

const HOST = ["closeVote", "cancelRound", "judge"];
const push = { title: "🕵️ Imposter startet", body: "Schau dir heimlich dein Wort an. Oder bist du der Imposter?" };

const lib = () => require(`${__hooks}/party_lib.js`);

const norm = (s) => String(s || "").toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/^\s*(der|die|das|ein|eine)\s+/, "").replace(/[^a-z0-9]/g, "");

function distance(a, b) {
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    prev = cur;
  }
  return prev[b.length];
}
const allWords = () => {
  const cats = require(`${__hooks}/imposter_words.js`).IMPOSTER_WORDS;
  return Object.keys(cats).reduce((l, cat) => l.concat(cats[cat].map(word => ({ word, cat }))), []);
};
// One typo is fine in longer words, unless it makes another catalog word
// (Kirsche / Kirche).
function matches(guess, word) {
  const g = norm(guess), w = norm(word);
  if (g === w) return true;
  return w.length >= 5 && distance(g, w) <= 1 && !allWords().some(x => norm(x.word) === g);
}

function startRound(ctx) {
  const g = ctx.game;
  const all = allWords();
  const used = {};
  for (const x of ctx.games.concat([g])) for (const r of (x.rounds || [])) used[r.word] = true;
  let pool = all.filter(p => !used[p.word]);
  if (!pool.length) pool = all;
  // category first, so big categories don't come up more often
  const cats = pool.map(p => p.cat).filter((c, i, l) => l.indexOf(c) === i);
  const cat = cats[Math.floor(Math.random() * cats.length)];
  pool = pool.filter(p => p.cat === cat);
  const word = pool[Math.floor(Math.random() * pool.length)].word;
  const imps = lib().shuffle(g.players).slice(0, g.imposters);
  const round = {
    id: lib().newId(), order: lib().shuffle(g.players), phase: "talk", voted: [], votes: null,
    imps: null, accused: null, word: null, cat: null, guess: null, pts: null,
    startedAt: ctx.now, endedAt: null,
  };
  g.rounds.push(round);
  lib().clearSecrets(ctx);
  lib().setSecret(ctx, round.id, "", { word, cat, imps });
  for (const u of g.players) lib().setSecret(ctx, round.id, u, imps.indexOf(u) !== -1 ? { imp: true, cat } : { word, cat });
}

function start(ctx, a) {
  const seen = {};
  const players = (Array.isArray(a.players) ? a.players : []).filter(u => {
    if (typeof u !== "string" || seen[u] || ctx.members.indexOf(u) === -1) return false;
    seen[u] = true;
    return true;
  });
  if (players.length < 3) return { error: "Mindestens 3 Leute müssen mitspielen." };
  const g = ctx.game;
  g.players = players;
  g.imposters = Math.max(1, Math.min(3, Math.floor((players.length - 1) / 2), Math.round(Number(a.imposters) || 1)));
  g.max = Math.max(0, Math.min(30, Math.round(Number(a.rounds) || 0)));
  g.scores = {};
  for (const u of players) g.scores[u] = 0;
  g.rounds = [];
  startRound(ctx);
  return { players };
}

function recount(g) {
  for (const u of g.players) g.scores[u] = g.rounds.reduce((n, r) => n + ((r.pts || {})[u] || 0), 0);
}

function scoreRound(g, r) {
  const caught = r.imps.filter(u => r.accused.indexOf(u) !== -1);
  const guessed = !!(r.guess && r.guess.ok);
  r.pts = {};
  for (const u of g.players) {
    if (r.imps.indexOf(u) !== -1) r.pts[u] = caught.indexOf(u) === -1 ? 3 : guessed ? 2 : 0;
    else r.pts[u] = (r.votes[u] || []).filter(v => r.imps.indexOf(v) !== -1).length + (caught.length === r.imps.length && !guessed ? 1 : 0);
  }
  recount(g);
}

function finishRound(ctx, r) {
  const truth = lib().getSecret(ctx, r.id, "") || {};
  r.word = truth.word; r.cat = truth.cat;
  r.phase = "done";
  r.endedAt = ctx.now;
  scoreRound(ctx.game, r);
  lib().clearSecrets(ctx);
}

function closeVote(ctx, r) {
  const g = ctx.game;
  const votes = {}, count = {};
  for (const u of g.players) {
    const v = lib().getSecret(ctx, `${r.id}:v`, u);
    if (!v) continue;
    votes[u] = v.picks;
    for (const x of v.picks) count[x] = (count[x] || 0) + 1;
  }
  r.votes = votes;
  r.imps = (lib().getSecret(ctx, r.id, "") || {}).imps || [];
  r.accused = g.players.filter(u => count[u] && g.players.filter(o => (count[o] || 0) >= count[u]).length <= g.imposters);
  if (r.imps.some(u => r.accused.indexOf(u) !== -1)) r.phase = "guess";
  else finishRound(ctx, r);
}

function act(ctx, a) {
  const g = ctx.game;
  const r = g.rounds[g.rounds.length - 1];
  if (a.roundId !== r.id) return { error: "Die Runde ist schon vorbei." };
  const plays = g.players.indexOf(ctx.uid) !== -1;
  if (!plays && !ctx.host) return { error: "Du spielst in dieser Partie nicht mit.", status: 403 };

  if (a.action === "toVote") {
    if (r.phase !== "talk") return { error: "Die Abstimmung läuft schon." };
    r.phase = "vote";
    return { ok: true };
  }

  if (a.action === "vote") {
    if (!plays) return { error: "Du spielst in dieser Partie nicht mit.", status: 403 };
    if (r.phase !== "vote") return { error: "Gerade wird nicht abgestimmt." };
    const picks = (Array.isArray(a.picks) ? a.picks : []).filter((u, i, l) => l.indexOf(u) === i && u !== ctx.uid && g.players.indexOf(u) !== -1);
    if (picks.length !== g.imposters) return { error: g.imposters === 1 ? "Wähl genau eine Person." : `Wähl genau ${g.imposters} Leute.` };
    lib().setSecret(ctx, `${r.id}:v`, ctx.uid, { picks });
    if (r.voted.indexOf(ctx.uid) === -1) r.voted.push(ctx.uid);
    if (r.voted.length === g.players.length) closeVote(ctx, r);
    return { ok: true };
  }

  if (a.action === "closeVote") {
    if (r.phase !== "vote") return { error: "Gerade wird nicht abgestimmt." };
    if (!r.voted.length) return { error: "Noch hat niemand abgestimmt." };
    closeVote(ctx, r);
    return { ok: true };
  }

  if (a.action === "guess") { // empty text = give up (the host may do that for them)
    if (r.phase !== "guess") return { error: "Gerade gibt es nichts zu raten." };
    const text = lib().text(a.text, 60);
    const caught = r.imps.indexOf(ctx.uid) !== -1 && r.accused.indexOf(ctx.uid) !== -1;
    if (!caught && !(ctx.host && !text)) return { error: "Nur ein erwischter Imposter darf raten.", status: 403 };
    const truth = lib().getSecret(ctx, r.id, "") || {};
    r.guess = { by: caught ? ctx.uid : null, text, ok: matches(text, truth.word) };
    finishRound(ctx, r);
    return { ok: true };
  }

  if (a.action === "judge") { // host: count the typed guess after all, or not
    if (r.phase !== "done" || !r.guess || !r.guess.text) return { error: "Hier gibt es nichts zu werten." };
    r.guess.ok = !!a.ok;
    scoreRound(g, r);
    return { ok: true };
  }

  if (a.action === "cancelRound") { // host: new words, nothing counts
    if (r.phase === "done") return { error: "Die Runde ist schon aufgelöst." };
    g.rounds.pop();
    startRound(ctx);
    return { ok: true };
  }

  if (a.action === "next") {
    if (r.phase !== "done") return { error: "Die Runde läuft noch." };
    if (g.max && g.rounds.length >= g.max) return { ok: true, finish: true };
    startRound(ctx);
    return { ok: true };
  }

  return { error: "Unbekannte Aktion." };
}

function finish(ctx) {
  const g = ctx.game;
  g.rounds = g.rounds.filter(r => r.phase === "done");
  if (!g.rounds.length) return { drop: true };
  recount(g);
  g.result = { places: lib().placesOf(g.players, g.scores) };
  return {};
}

module.exports = { HOST, push, start, act, finish };
