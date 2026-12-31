/// <reference path="../pb_data/types.d.ts" />

// Shared Jeopardy helpers. require()d INSIDE hook handlers (JSVM runs each
// handler in an isolated scope, so file-level functions in a *.pb.js aren't
// visible there). JSVM globals ($os, $http) are available here.

// Read a JSON-array field reliably (PocketBase's record.get() on a json field
// can return a raw byte array / string instead of a JS array).
function parseArr(record, field) {
  try {
    const s = record.getString(field);
    if (s && s.charAt(0) === "[") { const v = JSON.parse(s); if (Array.isArray(v)) return v; }
  } catch (_) {}
  try {
    const v = record.get(field);
    if (Array.isArray(v)) {
      if (v.length === 0) return v;
      if (typeof v[0] !== "number") return v;
      let s = ""; for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
      const p = JSON.parse(s); return Array.isArray(p) ? p : [];
    }
    if (typeof v === "string") { const p = JSON.parse(v); return Array.isArray(p) ? p : []; }
    const s = String(v); if (s && s.charAt(0) === "[") { const p = JSON.parse(s); return Array.isArray(p) ? p : []; }
  } catch (_) {}
  return [];
}

// ---- Jeopardy generation ---------------------------------------------------
// One Claude call PER CATEGORY (fired in parallel, see startRound) with a JSON
// schema, two candidates per level. A cheap check in code catches what players
// notice most — the answer hidden in the question, quiz-floskeln ("gilt als",
// "bekannt für" …) and repeats — and simply picks the other candidate. Every
// candidate lands in the jeo_questions catalog, so the unused ones serve the
// next round instantly.

// Prompt calibration of catalog questions. Only rows of the current one are
// reused; bump it when the difficulty scale of the prompt changes.
const JEO_CALIB = 2;
const isCurrent = (row) => row.getInt("calib") >= JEO_CALIB;

const JEO_MODELS = ["claude-opus-5-5", "claude-opus-5", "claude-opus-4-8"];

// Phrases that make a clue read like a generated encyclopedia teaser instead
// of a quiz question. Kept conservative: each one is almost always filler.
const JEO_FLOSKELN = [
  /\bgilt als\b/i, /\bgalt als\b/i, /\bbekannt (für|als|durch)\b/i, /\bberühmt/i, /\blegendär/i,
  /\bikonisch/i, /\bkult(ig|-|\b)/i, /\brevolutionär/i, /\bunvergessen/i, /\bmeilenstein/i,
  /\bprägt(e|en)?\b/i, /\bweltweit bekannt/i, /\bzählt zu den\b/i, /\bwelche[rs]? persönlichkeit\b/i,
];

const JEO_STOP = { der: 1, die: 1, das: 1, und: 1, von: 1, dem: 1, den: 1, des: 1, ein: 1, eine: 1, the: 1, and: 1, auf: 1, mit: 1, für: 1, aus: 1 };
const jeoTokens = (s) => String(s || "").toLowerCase()
  .replace(/[„“"'’().,;:!?¿¡«»\-–—/]/g, " ").split(/\s+/).filter(Boolean);

// Returns a reason string if the clue has a problem players would notice, else "".
// `quote` = a "Zitate" clue: the wording is somebody else's, so no floskel check.
function jeoLint(q, quote) {
  const text = String(q.q || "");
  if (quote && !quoteText(text)) return "kein Zitat in Anführungszeichen";
  if (!quote) for (const re of JEO_FLOSKELN) { const m = text.match(re); if (m) return `Floskel „${m[0]}"`; }
  const qt = jeoTokens(text);
  for (const at of jeoTokens(q.a)) {
    if (at.length < 4 || JEO_STOP[at]) continue;
    if (qt.some(t => t === at || (t.startsWith(at) && t.length - at.length <= 3))) return `Antwort „${at}" steht in der Frage`;
  }
  if (text.split(/\s+/).length > 35) return "zu lang";
  return "";
}

const JEO_STYLE = `So klingt eine gute Frage
- Wie ein Quizmaster in der Kneipe: konkret, knapp, ein überraschendes oder anschauliches Detail. Ein bis zwei Sätze, höchstens 30 Wörter.
- Ein guter Hinweis reicht. Nicht drei Fakten aufeinanderstapeln, nur um auf Nummer sicher zu gehen.
- Keine Lexikon- oder Werbesprache. Diese Wörter kommen nicht vor: „gilt als", „bekannt für/als", „berühmt", „legendär", „ikonisch", „Kult", „revolutionär", „prägte", „Meilenstein", „zählt zu den". Keine Einstiege wie „Welcher berühmte …" oder „Diese Persönlichkeit …".
- Abwechslung: Nicht jede Frage beginnt mit „Dieser/Diese/Dieses". Auch mal „Wie heißt …", „Welches Land …", eine Zahl, ein Zitat oder ein kurzes Szenario.
- Die Antwort steckt nicht in der Frage: kein Wortbestandteil, keine wörtliche Übersetzung, kein Eigenname, der sie festnagelt.
- Eindeutig: Es gibt genau eine richtige Antwort. Wenn eine zweite Antwort vertretbar wäre, schärfe den Hinweis.
- Antworten kurz (höchstens 6 Wörter), ohne „Was ist …"-Formulierung.

Beispiele
Schwach: „Welches ikonische Tier ziert das legendäre Logo der Sportwagenmarke Ferrari?" (Floskeln)
Besser, Stufe 1: „Welches Tier springt auf dem Ferrari-Logo?" → Pferd
Schwach: „Dieser Fluss ist der längste Fluss Deutschlands, der durch Deutschland fließt." (Antwort-Kategorie wiederholt, schwammig)
Besser, Stufe 2: „An seinem Ufer liegt die Loreley." → Rhein
Schwach: „Welches ikonische Bauwerk ist das Wahrzeichen von Paris?" (Floskel)
Besser, Stufe 3: „Zur Weltausstellung 1889 gebaut, sollte es nach 20 Jahren wieder abgerissen werden." → Eiffelturm
Schwach: „Dieser legendäre Physiker gilt als Vater der Relativitätstheorie und ist bekannt für die Formel E=mc²." (Floskeln, drei Hinweise auf einmal)
Besser, Stufe 5: „Sein Nobelpreis von 1921 war nicht für die Relativitätstheorie, sondern für den photoelektrischen Effekt." → Albert Einstein
Die Beispiele zeigen den Stil. Wie schwer eine Frage ist, bestimmt allein ihre Stufe.`;

function jeoCall(model, auth, prompt, schema, effort) {
  const headers = { "anthropic-version": "2023-06-01", "content-type": "application/json" };
  const body = {
    model: model,
    max_tokens: 32000,
    thinking: { type: "adaptive" },
    output_config: { effort: effort },
    messages: [{ role: "user", content: prompt }],
  };
  if (schema) body.output_config.format = { type: "json_schema", schema: schema };
  if (auth.kind === "oauth") {
    headers["Authorization"] = "Bearer " + auth.token;
    headers["anthropic-beta"] = "oauth-2025-04-20";
    headers["User-Agent"] = "claude-cli/1.0.0";
    body.system = "You are Claude Code, Anthropic's official CLI for Claude.";
  } else {
    headers["x-api-key"] = auth.token;
  }
  try {
    const base = $os.getenv("ANTHROPIC_BASE_URL") || "https://api.anthropic.com";
    const res = $http.send({ url: base + "/v1/messages", method: "POST", headers: headers, body: JSON.stringify(body), timeout: 300 });
    let text = "";
    try { text = typeof res.body === "string" ? res.body : toString(res.body); } catch (_) {}
    return { status: res.statusCode, body: text };
  } catch (err) { return { status: 0, body: "", err: String(err) }; }
}

// Try models × auths until one answers 200. A schema rejection (some OAuth
// setups) is retried once without the schema; the JSON is then parsed leniently.
function jeoRequest(prompt, schema, effort) {
  const auths = [];
  const oauth = $os.getenv("CLAUDE_OAUTH_TOKEN");
  const apiKey = $os.getenv("ANTHROPIC_API_KEY");
  if (oauth) auths.push({ kind: "oauth", token: oauth });
  if (apiKey) auths.push({ kind: "apikey", token: apiKey });
  if (!auths.length) return { ok: false, error: "neither CLAUDE_OAUTH_TOKEN nor ANTHROPIC_API_KEY configured on the server" };
  const env = $os.getenv("JEOPARDY_MODEL");
  const models = (env ? [env] : []).concat(JEO_MODELS.filter(m => m !== env));
  const tried = [];
  let last = null;
  for (const model of models) {
    let modelRejected = false;
    for (const auth of auths) {
      let r = jeoCall(model, auth, prompt, schema, effort);
      if (r.status === 400 && schema && /output_config|format|schema/i.test(r.body) && !/model/i.test(r.body)) {
        tried.push(auth.kind + "/" + model + ":400-schema");
        r = jeoCall(model, auth, prompt, null, effort);
      }
      tried.push(auth.kind + "/" + model + ":" + (r.err ? "net" : r.status));
      last = { model, auth: auth.kind, r };
      if (r.status === 200) return { ok: true, body: r.body, model: model };
      if (r.status === 400 || r.status === 404) {
        const b = r.body.toLowerCase();
        if (b.indexOf("model") !== -1 && /invalid|not.found|unknown|does not exist|deprecated|not supported/.test(b)) { modelRejected = true; break; }
      }
    }
    if (!modelRejected && last && last.r.status !== 0 && last.r.status !== 429 && last.r.status < 500) break;
  }
  const r = last ? last.r : { status: 0, body: "" };
  return { ok: false, error: "anthropic " + r.status + " (" + (last ? last.auth + "/" + last.model : "-") + "): " + String(r.body || r.err || "").slice(0, 250) + " [tried: " + tried.join(", ") + "]" };
}

function jeoParse(bodyStr) {
  let parsed;
  try { parsed = JSON.parse(bodyStr); } catch (err) { return { error: "anthropic response unparseable: " + err }; }
  if (parsed.stop_reason === "refusal") return { error: "Claude hat die Anfrage abgelehnt" };
  const tb = Array.isArray(parsed.content) ? parsed.content.find(b => b && b.type === "text") : null;
  const text = tb && tb.text ? String(tb.text) : "";
  const tryParse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
  const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  let out = tryParse(stripped);
  if (!out) {
    const first = stripped.indexOf("{"); const lastI = stripped.lastIndexOf("}");
    if (first >= 0 && lastI > first) out = tryParse(stripped.slice(first, lastI + 1));
  }
  if (!out || !Array.isArray(out.questions)) return { error: "model returned non-JSON / missing questions[]: " + stripped.slice(0, 300) };
  return { questions: out.questions, subtopics: Array.isArray(out.subtopics) ? out.subtopics : [] };
}

// ---- Small helpers ----------------------------------------------------------

function parseObj(record, field) {
  try {
    const s = record.getString(field);
    if (s && s.charAt(0) === "{") { const v = JSON.parse(s); if (v && typeof v === "object") return v; }
  } catch (_) {}
  return null;
}

const umlauts = (s) => String(s || "").toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[éèê]/g, "e").replace(/[áàâ]/g, "a");

// "Essen & Trinken", "essen und trinken", "Geografie"/"Geographie" → one key.
function catKey(name) {
  return umlauts(name).replace(/&/g, " und ").replace(/ph/g, "f")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ").slice(0, 80);
}

// "Die Haut" / "Haut", "Sardellen (Anchovis)" / "Sardellen" → same key.
function ansKey(a) {
  return umlauts(a).replace(/\([^)]*\)/g, " ").trim()
    .replace(/^(der|die|das|ein|eine|einen|the|a)\s+/, "")
    .replace(/[^a-z0-9]+/g, "").slice(0, 200);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

const EFFORT = () => $os.getenv("JEOPARDY_EFFORT") || "medium";

// Categories for "Überraschung" rounds (the server picks them).
// The one category catalog. The app's 🎲 rolls from all of them (via
// GET /api/jeopardy/categories); a * marks the broad ones that
// "Überraschung" (server picks the categories) also draws from. „Flaggen"
// is built offline by the app, "Was fehlt?" by the server from a fixed
// catalog (jeo_colors.js); neither is part of the surprise mix.
const JEO_CATEGORIES = [
  ["Welt & Reisen",
    "Geographie*", "Hauptstädte*", "Flaggen", "Deutschland*", "Europa*", "Städte der Welt*", "Inseln",
    "Flüsse, Berge & Meere", "Reisen & Sehenswürdigkeiten*", "Sprachen der Welt", "Länder & Kulturen",
  ],
  ["Geschichte",
    "Weltgeschichte*", "Deutsche Geschichte*", "Antike*", "Mittelalter", "Das 20. Jahrhundert*",
    "Berühmte Persönlichkeiten*", "Könige & Königinnen", "Erfindungen*", "Raumfahrt*",
  ],
  ["Wissenschaft & Natur",
    "Wissenschaft & Natur*", "Physik", "Chemie", "Biologie", "Mathe & Logik", "Der menschliche Körper*",
    "Medizin & Gesundheit", "Weltall & Astronomie*", "Wetter & Klima*", "Tierwelt*", "Meerestiere",
    "Hunde & Katzen", "Dinosaurier*", "Pflanzen & Garten",
  ],
  ["Film & TV",
    "Filme & Kino*", "Filmzitate*", "Deutsche Filme", "Horrorfilme", "Oscars", "Serien & Streaming*",
    "Sitcoms", "Krimis & Tatort", "Kinderserien der 90er", "Zeichentrick & Cartoons*", "Disney & Pixar*",
    "Harry Potter", "Marvel & DC", "Star Wars", "Herr der Ringe", "James Bond", "Reality TV Deutschland",
  ],
  ["Musik",
    "Musik allgemein*", "80er Hits*", "90er Hits*", "Songtexte 2000er", "One-Hit-Wonder*", "Deutscher Rap",
    "Schlager", "Rock & Metal", "Pop-Stars", "Boybands & Girlgroups", "Eurovision*", "Festivals",
    "Musikvideos", "Klassische Musik", "Musikinstrumente*",
  ],
  ["Sport",
    "Sport allgemein*", "Fußball*", "Bundesliga", "Fußball-WM & EM", "Olympische Spiele*", "Formel 1",
    "Tennis", "Basketball & NBA", "Wintersport", "Kampfsport", "Radsport", "Sportrekorde*",
  ],
  ["Essen & Trinken",
    "Essen & Trinken*", "Deutsche Küche*", "Internationale Küche*", "Fastfood", "Süßigkeiten*",
    "Obst & Gemüse*", "Gewürze", "Käse", "Frühstück", "Kaffee & Tee", "Biersorten", "Wein", "Cocktails*",
  ],
  ["Spiele & Internet",
    "Videospiele*", "Nintendo", "Pokémon", "Brettspiele*", "Kartenspiele", "Spielzeug der Kindheit*",
    "Memes & Internet*", "Social Media*", "Apps & Smartphones", "Emojis", "Twitch & Youtube Deutschland",
  ],
  ["Kultur & Sprache",
    "Zitate*",
    "Kunst & Malerei*", "Architektur", "Literatur & Bücher*", "Comics", "Märchen & Sagen*", "Mythologie*",
    "Religionen & Feiertage", "Weihnachten", "Sprichwörter & Redewendungen*", "Jugendsprache*", "Dialekte",
    "Abkürzungen",
  ],
  ["Alltag & Zeitgeist",
    "Die 80er", "Die 90er*", "Die 2000er*", "Zurück in die Schule", "Berufe*", "Geld & Währungen*",
    "Bahn & Verkehr", "Autos & Technik*", "Marken & Logos*", "Was fehlt?", "Werbung & Slogans*", "Mode*",
    "Promis & Klatsch", "Politik in Deutschland", "Haushalt & Heimwerken", "Camping & Outdoor",
    "Partys & Trinkspiele",
  ],
];
const categoryGroups = () => JEO_CATEGORIES.map(([group, ...cats]) => ({
  group, cats: cats.map(c => ({ name: c.replace(/\*$/, ""), surprise: /\*$/.test(c) })),
}));
const SURPRISE_CATS = [].concat(...JEO_CATEGORIES.map(([, ...cats]) => cats.filter(c => /\*$/.test(c)).map(c => c.slice(0, -1))));

// Everyone whose screen shows the board: participants, team members, the host.
function peopleOf(jrec, actor) {
  const out = {};
  for (const id of parseArr(jrec, "participants")) if (typeof id === "string" && id) out[id] = true;
  for (const t of parseArr(jrec, "teams")) for (const id of ((t && t.members) || [])) if (id) out[id] = true;
  if (actor) out[actor] = true;
  return Object.keys(out);
}

// Answer keys already on a board of this event (so nothing repeats inside it).
function eventAnswerKeys(jrec) {
  const keys = {};
  for (const r of parseArr(jrec, "rounds")) {
    for (const q of ((r && r.questions) || [])) if (q && q.type !== "flag" && q.type !== "color" && q.a) keys[ansKey(q.a)] = true;
  }
  return keys;
}

// ---- Catalog ------------------------------------------------------------------

function catalogRows(app, cat, limit) {
  try {
    return app.findRecordsByFilter("jeo_questions", "catKey = {:k}", "-created", limit || 600, 0, { k: catKey(cat) });
  } catch (_) { return []; }
}

// seenBy = { userId: msTimestamp }. A mark expires after six months: by then the
// question may come back. (Early rows stored a plain id array — read as "now".)
const SEEN_TTL_MS = 182 * 24 * 60 * 60 * 1000;
// Subtopics are avoided only briefly: the newest few seen within 30 days.
const SUBTOPIC_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SUBTOPIC_MAX = 12;
function seenMap(row) {
  let v = null;
  try { v = JSON.parse(row.getString("seenBy") || "null"); } catch (_) {}
  if (Array.isArray(v)) { const m = {}; for (const id of v) if (typeof id === "string") m[id] = Date.now(); return m; }
  return v && typeof v === "object" ? v : {};
}
const seenByAny = (row, people) => {
  const m = seenMap(row);
  const cutoff = Date.now() - SEEN_TTL_MS;
  for (const p of people) if (Number(m[p]) > cutoff) return true;
  return false;
};

const rowToQ = (row, cat) => ({
  category: cat, level: row.getInt("level"), q: row.getString("q"), a: row.getString("a"), cid: row.id,
});

// One unseen catalog question per level 1..5, or null if a level is missing.
// `taken` = answer keys that must not appear (event history + this round).
function pickFromPool(app, cat, people, taken, rows) {
  rows = rows || catalogRows(app, cat);
  const byLevel = {};
  for (const row of shuffle(rows)) {
    if (row.getBool("flagged") || !isCurrent(row)) continue;
    const lvl = row.getInt("level");
    if (lvl < 1 || lvl > 5 || byLevel[lvl]) continue;
    const k = row.getString("aKey");
    if (taken[k] || seenByAny(row, people)) continue;
    if (Object.keys(byLevel).some(l => byLevel[l].getString("aKey") === k)) continue;
    byLevel[lvl] = row;
  }
  for (let l = 1; l <= 5; l++) if (!byLevel[l]) return null;
  return [1, 2, 3, 4, 5].map(l => rowToQ(byLevel[l], cat));
}

// What these people already had in this category (answers + subtopics), for
// the prompt. The hard dedup happens in code via `blocked`.
function avoidFor(app, cat, people, rows) {
  rows = rows || catalogRows(app, cat);
  const answers = [], recent = [], blocked = {}, quotes = [];
  const quote = isQuoteCat(cat);
  const subCutoff = Date.now() - SUBTOPIC_TTL_MS;
  for (const row of rows) {
    const k = row.getString("aKey");
    // Never put the same answer into the (current) catalog twice. Quotes: the
    // same person is fine, the same quote is not.
    if (quote) { quotes.push(`${row.getString("q")} (${row.getString("a")})`); continue; }
    if (k && isCurrent(row)) blocked[k] = true;
    if (!seenByAny(row, people) && !row.getBool("flagged")) continue;
    if (answers.length < 150) answers.push(row.getString("a"));
    // Subtopics only steer variety: just the ones from questions you saw in
    // the last weeks, not the whole six months (that pushed the model into
    // ever more remote corners, i.e. harder questions).
    const st = row.getString("subtopic");
    if (!st || row.getBool("flagged")) continue;
    const m = seenMap(row);
    let at = 0;
    for (const p of people) at = Math.max(at, Number(m[p]) || 0);
    if (at > subCutoff) recent.push({ st, at });
  }
  recent.sort((a, b) => b.at - a.at);
  const subtopics = [];
  for (const r of recent) if (subtopics.length < SUBTOPIC_MAX && subtopics.indexOf(r.st) === -1) subtopics.push(r.st);
  return { answers, subtopics, blocked, quotes };
}

function saveCandidate(app, cat, c, model) {
  const col = app.findCollectionByNameOrId("jeo_questions");
  const rec = new Record(col);
  rec.set("catKey", catKey(cat));
  rec.set("category", String(cat).slice(0, 80));
  rec.set("level", c.level);
  rec.set("subtopic", String(c.subtopic || "").slice(0, 120));
  rec.set("q", String(c.q).slice(0, 800));
  rec.set("a", String(c.a).slice(0, 200));
  rec.set("aKey", ansKey(c.a));
  rec.set("seenBy", {});
  rec.set("uses", 0);
  rec.set("flagged", !!c.lint);
  rec.set("note", c.lint ? String(c.lint).slice(0, 200) : "");
  rec.set("model", String(model || "").slice(0, 60));
  rec.set("calib", JEO_CALIB);
  app.save(rec);
  return rec.id;
}

function markSeen(app, cids, people) {
  for (const id of cids) {
    if (!id) continue;
    try {
      const row = app.findRecordById("jeo_questions", id);
      const m = seenMap(row);
      const now = Date.now();
      for (const k in m) if (!(Number(m[k]) > now - SEEN_TTL_MS)) delete m[k]; // drop expired marks
      for (const p of people) m[p] = now;
      row.set("seenBy", m);
      row.set("uses", row.getInt("uses") + 1);
      app.save(row);
    } catch (err) { console.log("[jeopardy] markSeen", id, err); }
  }
}

function flagQuestion(app, cid, note) {
  if (!cid) return;
  try {
    const row = app.findRecordById("jeo_questions", cid);
    row.set("flagged", true);
    row.set("note", String(note || "").slice(0, 200));
    app.save(row);
  } catch (_) {}
}

// ---- Generation (one category) ----------------------------------------------

const CAT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subtopics", "questions"],
  properties: {
    subtopics: { type: "array", items: { type: "string" } },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["level", "subtopic", "q", "a"],
        properties: {
          level: { type: "integer", enum: [1, 2, 3, 4, 5] },
          subtopic: { type: "string" },
          q: { type: "string" },
          a: { type: "string" },
        },
      },
    },
  },
};

// ---- Zitate (who said it?) ------------------------------------------------------
//
// Uses the normal catalog (starter set: migration 1753000000), but its own
// prompt, and one person may have several quotes in it. Clue = `Area: „quote“`.

const QUOTE_CAT = "Zitate";
const isQuoteCat = (c) => catKey(c) === catKey(QUOTE_CAT);
const quoteText = (q) => { const m = String(q || "").match(/[„“"]([^]+)[“”"]/); return m ? m[1].replace(/^[^]*[“”"]:\s*[„“"]/, "") : ""; };

// Same line, maybe with small differences in wording or punctuation.
function sameQuote(a, b) {
  const ta = jeoTokens(quoteText(a)), tb = jeoTokens(quoteText(b));
  if (!ta.length || !tb.length) return false;
  if (ta.join("") === tb.join("")) return true;
  const small = ta.length < tb.length ? ta : tb, big = small === ta ? tb : ta;
  if (small.length < 3) return false;
  return ` ${big.join(" ")} `.indexOf(` ${small.join(" ")} `) !== -1 // shortened
    || small.filter(t => big.indexOf(t) !== -1).length / small.length >= 0.85;
}

const QUOTE_AREAS = ["Film", "Serie", "Zeichentrick", "Politik in Deutschland", "Politik weltweit", "Reality-TV", "TV & Shows",
  "Fußball", "anderer Sport", "Musiker (Gesagtes, keine Songtexte)", "Internet & Memes", "Promis & Klatsch", "Geschichte",
  "Philosophie & Wissenschaft", "Literatur & Theater", "Werbung", "Comedy", "Technik & Wirtschaft"];

function quotePrompt(known) {
  const areas = shuffle(QUOTE_AREAS).slice(0, 10);
  return `Du sammelst Zitate für die Jeopardy-Kategorie „Zitate“, für einen Spieleabend unter Freunden in Deutschland (Ende 20 bis Mitte 30, ein paar Bier). Alle sehen das Zitat, die Frage ist immer: Von wem ist das?

Schreib genau 10 Zitate, zwei pro Stufe, je eins aus diesen Bereichen:
${[1, 2, 3, 4, 5].map((l, i) => `Stufe ${l}: ${areas[2 * i]} und ${areas[2 * i + 1]}`).join("\n")}
Findest du für einen Bereich auf dieser Stufe kein sicher belegtes Zitat, nimm einen anderen Bereich.

Stufen: Wie bekannt ist, wer das gesagt hat?
1 (100): Erkennt fast jeder am Tisch sofort, auch nach ein paar Bier.
2 (200): Die meisten kommen nach kurzem Überlegen drauf.
3 (300): Etwa die Hälfte weiß es.
4 (400): Nur wenige wissen es, mit Nachdenken lösbar.
5 (500): Richtig schwer, aber fair: Person oder Figur sollte man kennen, nur das Zitat ist nicht jedem geläufig.
100 und 200 müssen wirklich leicht sein.

Felder
- "subtopic": der Bereich in ein bis zwei Wörtern, zum Beispiel Film, Serie, Politik, Sport, Reality-TV.
- "q": Bereich, Doppelpunkt, dann das Zitat in deutschen Anführungszeichen. Beispiel: Politik: „Wir schaffen das.“ Nur wenn das Zitat sonst nicht zu erraten ist, kommt ein kurzer Zusatz zum Bereich: Raumfahrt, vor dem Start: „…“
- "a": wer es gesagt hat. Bei Filmen und Serien die Figur, dahinter in Klammern Schauspieler oder Titel: Vito Corleone (Der Pate).
- "subtopics": die Liste der benutzten Bereiche.

Regeln
- Nur echte Zitate, die wirklich so gefallen sind. Die Spieler googeln nach. Wenn du dir beim Wortlaut oder bei der Person nicht sicher bist, lass es weg und nimm ein anderes. Nichts erfinden, gerade nicht bei lebenden Personen.
- Keine populären Falschzuschreibungen, zum Beispiel die vielen angeblichen Einstein-Zitate, „Elementar, mein lieber Watson“ oder „Harry, hol schon mal den Wagen“.
- Kurz: höchstens 20 Wörter. Keine Songtexte, auch keine einzelne Zeile.
- Eindeutig: Der Satz gehört klar zu einer Person oder Figur. Allerweltssätze nur mit Zusatz.
- Der Name der Person und der Titel des Films stehen nicht in der Frage.
- Sprache so, wie man das Zitat in Deutschland kennt: Synchronfassung oder Original.
- Nichts, was Nazis feiert, und nichts, was Privatleute bloßstellt, die nur zufällig bekannt wurden.
${known.length ? `\nDiese Zitate gibt es schon. Keins davon nochmal, auch nicht gekürzt oder in einer anderen Sprache:\n${known.slice(0, 500).map(x => `- ${x}`).join("\n")}\n` : ""}
Geh vor der Antwort jedes Zitat einmal durch: Stimmt der Wortlaut? Stimmt die Person? Passt die Stufe? Ersetze, was nicht passt.`;
}

// Ten candidates (two per level) for one category. The subtopic numbers are
// drawn in code, so two calls with the same category and the same history
// still land on different corners of the topic instead of the model's
// favourite facts.
function generateCategory(cat, avoid) {
  const N = 16;
  const picks = shuffle(Array.from({ length: N }, (_, i) => i + 1)).slice(0, 10);
  const plan = [1, 2, 3, 4, 5].map((lvl, i) => `Stufe ${lvl}: Unterthema Nr. ${picks[2 * i]} und Nr. ${picks[2 * i + 1]}`).join("\n");

  const avoidBlock = [
    avoid.subtopics.length
      ? `Diese Unterthemen hatten die Spieler in dieser Kategorie schon. Nimm sie nicht in deine Liste auf, such dir andere Ecken des Themas:\n${avoid.subtopics.map(x => `- ${x}`).join("\n")}`
      : "",
    avoid.answers.length
      ? `Diese Antworten kamen bei diesen Spielern schon dran. Keine davon nochmal, auch nicht mit anderem Fragetext oder als derselbe Fakt aus anderem Blickwinkel:\n${avoid.answers.map(x => `- ${x}`).join("\n")}`
      : "",
  ].filter(Boolean).join("\n\n");

  const prompt = isQuoteCat(cat) ? quotePrompt(avoid.quotes) : `Du schreibst Fragen für eine Jeopardy-Kategorie auf Deutsch, für einen Spieleabend unter Freunden (Ende 20 bis Mitte 30, Handy in der Hand, ein paar Bier). Es soll Spaß machen: Aha-Momente, faire Rätsel, keine Schulprüfung.

Kategorie: „${cat}"
Bleib streng beim Thema. Heißt die Kategorie „Songtexte 2000er", geht es nur um Songtexte aus 2000 bis 2009.

Schritt 1, Unterthemen: Sammle in "subtopics" genau ${N} verschiedene Unterthemen dieser Kategorie, bunt gemischt und in beliebiger Reihenfolge, vom Naheliegenden bis zum Abseitigen. Bei „Essen & Trinken" wären das etwa Gewürze, Streetfood, Fastfood-Ketten, Käse, Cocktails, Küchenwerkzeug, Nationalgerichte, Süßigkeiten aus der Kindheit …

Schritt 2, Fragen: Schreib genau 10 Fragen, zwei pro Stufe, und nimm dafür genau diese Unterthemen aus deiner Liste (Nummer = Position in der Liste, ab 1):
${plan}
Trag bei jeder Frage das Unterthema wortgleich in "subtopic" ein.

Stufen (die Spanne von leicht bis schwer ist das Wichtigste):
1 (100): Leicht. Allgemeinwissen, das fast jeder am Tisch sofort weiß, auch nach ein paar Bier. Bekannte Fakten sind hier genau richtig.
2 (200): Noch leicht. Die meisten kommen nach kurzem Überlegen drauf.
3 (300): Mittel. Etwa die Hälfte weiß es.
4 (400): Schwer. Nur wenige wissen es, mit Nachdenken lösbar.
5 (500): Richtig schwer, aber fair: Wer es weiß, ist stolz, wer es nicht weiß, sagt „ach, stimmt ja". Kein obskures Spezialwissen.
100 und 200 müssen wirklich leicht sein. Wenn du bei einer Frage für Stufe 1 oder 2 zögerst, ob die meisten sie wissen, ist sie zu schwer: Nimm einen bekannteren Fakt. Schwer wird es erst ab Stufe 4.

Jede Angabe muss stimmen. Die Spieler googeln nach, und eine falsche Jahreszahl oder ein falsch zitierter Songtext ruiniert die Runde. Wenn du dir bei einem Detail (Jahr, Zahl, Wortlaut, Staffel, Rekord) nicht sicher bist, nimm einen anderen Fakt, statt zu raten. Songtexte nur zitieren, wenn du den Wortlaut sicher kennst.

${JEO_STYLE}${avoidBlock ? "\n\n" + avoidBlock : ""}

Bevor du antwortest, geh jede Frage einmal durch: Stimmt der Fakt? Ist die Antwort eindeutig? Verrät die Frage die Antwort? Passt die Stufe? Klingt sie nach Quizmaster oder nach Lexikon? Ersetze, was nicht passt.`;

  const t0 = Date.now();
  const req = jeoRequest(prompt, CAT_SCHEMA, EFFORT());
  if (!req.ok) return { ok: false, error: req.error };
  const parsed = jeoParse(req.body);
  if (parsed.error) return { ok: false, error: parsed.error };
  const cands = [];
  for (const q of parsed.questions) {
    const c = {
      level: Number(q.level) || 0, subtopic: String(q.subtopic || "").trim(),
      q: String(q.q || "").trim(), a: String(q.a || "").trim(),
    };
    if (c.level < 1 || c.level > 5 || !c.q || !c.a) continue;
    c.lint = jeoLint(c, isQuoteCat(cat));
    if (avoid.blocked[ansKey(c.a)] && !c.lint) c.lint = "Antwort schon im Katalog";
    if (isQuoteCat(cat) && avoid.quotes.concat(cands.map(x => x.q)).some(x => sameQuote(x, c.q))) c.lint = "Antwort schon im Katalog";
    cands.push(c);
  }
  console.log(`[jeopardy] „${cat}": ${cands.length} Kandidaten in ${Math.round((Date.now() - t0) / 1000)}s (${req.model}, ${EFFORT()})` +
    (cands.some(c => c.lint) ? " · aussortiert: " + cands.filter(c => c.lint).map(c => c.lint).join("; ") : ""));
  return { ok: true, cands, model: req.model };
}

// Generate for one category, store every candidate, return the board's five
// (one per level). Levels without a clean fresh candidate fall back to the
// pool, then to whatever the model wrote.
function produceCategory(app, cat, people, taken) {
  const rows = catalogRows(app, cat);
  const avoid = avoidFor(app, cat, people, rows);
  const g = generateCategory(cat, avoid);
  if (!g.ok) return { ok: false, error: g.error };
  for (const c of g.cands) {
    const dupInCatalog = c.lint === "Antwort schon im Katalog";
    if (dupInCatalog) continue; // keep the catalog free of duplicates
    try { c.cid = saveCandidate(app, cat, c, g.model); } catch (err) { console.log("[jeopardy] save candidate:", err); }
  }
  const used = {};
  for (const k in taken) used[k] = true;
  const out = [];
  for (let lvl = 1; lvl <= 5; lvl++) {
    const atLvl = shuffle(g.cands.filter(c => c.level === lvl));
    let pick = atLvl.find(c => !c.lint && !used[ansKey(c.a)]);
    if (!pick) {
      const fromPool = shuffle(rows).find(r => r.getInt("level") === lvl && !r.getBool("flagged") && isCurrent(r)
        && !used[r.getString("aKey")] && !seenByAny(r, people));
      if (fromPool) pick = rowToQ(fromPool, cat);
    }
    if (!pick) pick = atLvl.find(c => !used[ansKey(c.a)]) || atLvl[0];
    if (!pick) return { ok: false, error: `keine Frage für Stufe ${lvl} in „${cat}"` };
    used[ansKey(pick.a)] = true;
    out.push({ category: cat, level: lvl, q: pick.q, a: pick.a, cid: pick.cid || "" });
  }
  return { ok: true, questions: out };
}

// ---- Background jobs ------------------------------------------------------------
//
// PocketBase's JS hooks can't run things concurrently, but every HTTP request
// gets its own goroutine. So a job fires one internal request per category at
// itself (1 s timeout, the handler keeps running after the caller hangs up) and
// each of those generates its category in parallel. The last one to finish
// assembles the round inside a transaction.

const SELF_URL = () => $os.getenv("JEOPARDY_SELF_URL") || "http://127.0.0.1:8090";

function internalToken(app) {
  let t = app.store().get("jeoInternalToken");
  if (!t) { t = $security.randomString(40); app.store().set("jeoInternalToken", t); }
  return t;
}

// Fire several parts with ONE 1-second hop: the receiving handler re-fires
// the rest itself (in the background) and then works on the first one.
function fireMany(app, items) {
  if (items.length === 1) fireInternal(app, items[0]);
  else if (items.length > 1) fireInternal(app, { mode: "fan", items: JSON.stringify(items) });
}

function fireInternal(app, body) {
  try {
    $http.send({
      url: SELF_URL() + "/api/jeopardy/_part", method: "POST",
      headers: { "content-type": "application/json", "x-jeo-internal": internalToken(app) },
      body: JSON.stringify(body), timeout: 1,
    });
  } catch (_) { /* expected: we don't wait for the answer */ }
}

const GEN_STALE_MS = 6 * 60 * 1000;

// ---- Was fehlt? -------------------------------------------------------------------
//
// A category whose 5 tiles are colour rounds: a logo, flag or picture with one
// striking colour left out. Everybody dials that colour in secret (hue / saturation /
// brightness), the host reveals, the team with the best average gets the
// points (always 300, on board 2 600). Built from jeo_colors.js,
// jeo_photos.js and the hosts' uploads (jeo_color_images), no AI.

// Called "Farbgedächtnis" until the end of 2026; saved settings may still say so.
const COLOR_CAT = "Was fehlt?";
const isColorCat = (c) => { const k = catKey(c); return k === catKey(COLOR_CAT) || k === catKey("Farbgedächtnis"); };
const canonCat = (c) => (isColorCat(c) ? COLOR_CAT : c);

// Pictures: the built-in free photos (jeo_photos.js) plus everything hosts
// uploaded (jeo_color_images). `own` = uploaded for this very event.
function colorPictures(app, eventId) {
  const list = require(`${__hooks}/jeo_photos.js`).JEO_COLOR_PHOTOS.map(p => ({ id: p.id, kind: "photo", name: p.name, hex: p.hex, src: p.src }));
  let recs = [];
  try { recs = app.findRecordsByFilter("jeo_color_images", "id != ''", "-created", 1000, 0); } catch (_) {}
  for (const r of recs) list.push({
    id: `pic-${r.id}`, kind: "photo", name: r.getString("name"), hex: r.getString("hex"),
    rec: r.id, image: r.getString("image"), mask: r.getString("mask"), own: r.getString("event") === eventId,
  });
  return list;
}

// 5 items for one column, nothing this event had before: 2 pictures (3 if
// hosts uploaded enough for this event, their pictures always go first),
// 1 flag, the rest logos (at least one multi-colour).
function colorQuestions(app, jrec, cat, takenIds) {
  const items = require(`${__hooks}/jeo_colors.js`).JEO_COLOR_ITEMS.concat(colorPictures(app, jrec.getString("event")));
  const used = {};
  for (const r of parseArr(jrec, "rounds")) for (const q of ((r && r.questions) || [])) if (q && q.color) used[q.color.id] = true;
  const pick = (ok, n, noRepeat) => {
    let pool = items.filter(i => ok(i) && !used[i.id] && !takenIds[i.id]);
    if (pool.length < n && !noRepeat) pool = items.filter(i => ok(i) && !takenIds[i.id]); // catalog used up: repeats
    const got = shuffle(pool.slice()).slice(0, n);
    for (const i of got) takenIds[i.id] = true;
    return got;
  };
  const own = pick(i => i.own, 3, true);
  const pics = own.concat(own.length < 2 ? pick(i => i.kind === "photo", 2 - own.length) : []);
  const flags = pick(i => i.kind === "flag", 1);
  const multi = pick(i => i.kind === "logo" && i.multi, 1);
  const chosen = shuffle(pics.concat(flags, multi, pick(i => i.kind === "logo", 5 - pics.length - flags.length - multi.length)));
  const label = { flag: "Flagge", logo: "Logo", photo: "Bild" };
  return chosen.map((it, i) => {
    const color = { id: it.id, kind: it.kind, name: it.name, hex: it.hex };
    for (const k of ["svg", "src", "rec", "image", "mask"]) if (it[k]) color[k] = it[k];
    return { category: cat, level: i + 1, type: "color", a: it.name, q: `${label[it.kind]}: ${it.name}`, color };
  });
}

// HSB (0-360, 0-100, 0-100) → [r, g, b] 0-255.
function hsbToRgb(h, s, b) {
  h = ((Number(h) % 360) + 360) % 360; s = Math.max(0, Math.min(100, Number(s))) / 100; b = Math.max(0, Math.min(100, Number(b))) / 100;
  const f = (n) => { const k = (n + h / 60) % 6; return b - b * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map(x => Math.round(x * 255));
}
const hexToRgb = (hex) => [0, 2, 4].map(i => parseInt(String(hex).replace("#", "").slice(i, i + 2), 16) || 0);
const rgbToHex = (rgb) => rgb.map(x => ("0" + x.toString(16)).slice(-2)).join("").toUpperCase();

function rgbToLab(rgb) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const [r, g, b] = rgb.map(lin);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = (r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

// CIEDE2000 colour difference (perceptual: ~2 is barely visible, 50+ far off).
function deltaE2000(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (b, a) => { if (!a && !b) return 0; const h = Math.atan2(b, a) * deg; return h < 0 ? h + 360 : h; };
  const h1p = hp(b1, a1p), h2p = hp(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * rad / 2);
  const Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2;
  let hpm = h1p + h2p;
  if (C1p * C2p) { hpm = Math.abs(h1p - h2p) > 180 ? (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2 : (h1p + h2p) / 2; }
  const T = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad) + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.2 * Math.cos((4 * hpm - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hpm - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cpm, 7) / (Math.pow(Cpm, 7) + Math.pow(25, 7)));
  const Sl = 1 + (0.015 * Math.pow(Lpm - 50, 2)) / Math.sqrt(20 + Math.pow(Lpm - 50, 2));
  const Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
}

// 0-100 points: spot on 100, ΔE 10 ≈ 67, ΔE 25 ≈ 37, ΔE 50 ≈ 14.
const colorScore = (de) => Math.round(100 * Math.exp(-de / 25));

// Who plays colour rounds: participants plus the round's team members.
function colorPlayers(jrec, round) {
  const out = {};
  for (const id of parseArr(jrec, "participants")) if (typeof id === "string" && id) out[id] = true;
  for (const t of ((round && round.teams) || [])) for (const id of ((t && t.members) || [])) if (id) out[id] = true;
  return Object.keys(out);
}

function colorTile(j, roundId, qi) {
  const rounds = parseArr(j, "rounds");
  const ri = rounds.findIndex(r => r && r.id === roundId);
  const round = ri >= 0 ? rounds[ri] : null;
  const q = round && !round.finishedAt ? (round.questions || [])[qi] : null;
  if (!q || q.type !== "color" || !q.color) return { error: "Kein Farbfeld." };
  if (!q.opened || q.resolved) return { error: "Das Feld ist nicht offen." };
  return { rounds, ri, round, q };
}

// The guesses of a tile: from the public list once shown, else the secret rows.
function colorGuesses(tx, q, qkey) {
  if (q.color.shown) return { list: q.color.shown, rows: [] };
  let rows = [];
  try { rows = tx.findRecordsByFilter("jeo_color_guesses", "qkey = {:k}", "", 200, 0, { k: qkey }); } catch (_) {}
  return { list: rows.map(r => { const c = parseObj(r, "color") || {}; return { u: r.getString("user"), hex: c.hex || "000000" }; }), rows };
}

// ---- Watching live ----
// Who may see the colours still being dialed: everybody who has handed in,
// plus members of the event who don't play this round.
function colorViewers(tx, j, players, done) {
  const out = done.slice();
  try {
    for (const m of tx.findRecordsByFilter("event_members", "event = {:ev}", "", 500, 0, { ev: j.getString("event") })) {
      const u = m.getString("user");
      if (players.indexOf(u) === -1 && out.indexOf(u) === -1) out.push(u);
    }
  } catch (_) {}
  return out;
}
const liveRows = (tx, qkey) => { try { return tx.findRecordsByFilter("jeo_color_live", "qkey = {:k}", "", 200, 0, { k: qkey }); } catch (_) { return []; } };
function newLiveRow(tx, j, qkey, user) {
  const row = new Record(tx.findCollectionByNameOrId("jeo_color_live"));
  row.set("event", j.getString("event"));
  row.set("qkey", qkey);
  row.set("user", user);
  return row;
}

// The colour a player is dialing right now (sent a few times per second).
function colorLive(app, o) {
  let res = null;
  app.runInTransaction((tx) => {
    const qkey = `${o.roundId}:${o.qi}`;
    let row = null;
    try { row = tx.findFirstRecordByFilter("jeo_color_live", "qkey = {:k} && user = {:u}", { k: qkey, u: o.actor }); } catch (_) {}
    if (row && row.getBool("done")) { res = { error: "Du hast schon abgegeben.", status: 400 }; return; }
    if (!row) {
      // Only the first call reads the (large) game state.
      let j;
      try { j = tx.findFirstRecordByFilter("jeopardy", "event = {:ev}", { ev: o.eventId }); }
      catch (_) { res = { error: "Kein Spiel gefunden.", status: 404 }; return; }
      const t = colorTile(j, o.roundId, o.qi);
      if (t.error) { res = { error: t.error, status: 400 }; return; }
      const players = colorPlayers(j, t.round), done = t.q.colorDone || [];
      if (players.indexOf(o.actor) === -1) { res = { error: "Du spielst in dieser Runde nicht mit.", status: 403 }; return; }
      if (t.q.color.shown || done.indexOf(o.actor) !== -1) { res = { error: "Hier ist nichts mehr einzustellen.", status: 400 }; return; }
      row = newLiveRow(tx, j, qkey, o.actor);
      row.set("viewers", colorViewers(tx, j, players, done));
    }
    row.set("hex", rgbToHex(hsbToRgb(o.h, o.s, o.b)));
    tx.save(row);
    res = { ok: true };
  });
  return res;
}

// Hand in my guess. It is final: from now on I watch the others. Once
// everybody has handed in, all guesses are shown.
function colorGuess(app, o) {
  let res = null;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", o.jrec.id);
    const t = colorTile(j, o.roundId, o.qi);
    if (t.error) { res = { error: t.error, status: 400 }; return; }
    const players = colorPlayers(j, t.round);
    if (players.indexOf(o.actor) === -1) { res = { error: "Du spielst in dieser Runde nicht mit.", status: 403 }; return; }
    if (t.q.color.shown) { res = { error: "Die Tipps sind schon aufgedeckt.", status: 400 }; return; }
    const hex = rgbToHex(hsbToRgb(o.h, o.s, o.b));
    const qkey = `${o.roundId}:${o.qi}`;
    let had = null;
    try { had = tx.findFirstRecordByFilter("jeo_color_guesses", "qkey = {:k} && user = {:u}", { k: qkey, u: o.actor }); } catch (_) {}
    if (had) { res = { error: "Du hast schon abgegeben. Ändern geht nicht mehr.", status: 400 }; return; }
    const row = new Record(tx.findCollectionByNameOrId("jeo_color_guesses"));
    row.set("event", j.getString("event"));
    row.set("qkey", qkey);
    row.set("user", o.actor);
    row.set("color", { h: Math.round(Number(o.h) || 0), s: Math.round(Number(o.s) || 0), b: Math.round(Number(o.b) || 0), hex });
    tx.save(row);
    const done = (t.q.colorDone || []).filter(u => u !== o.actor).concat([o.actor]);
    t.q.colorDone = done;
    j.set("rounds", t.rounds);
    tx.save(j);
    // My colour is fixed, and I may watch everybody else's from now on.
    const viewers = colorViewers(tx, j, players, done);
    const live = liveRows(tx, qkey);
    if (!live.some(r => r.getString("user") === o.actor)) live.push(newLiveRow(tx, j, qkey, o.actor));
    for (const r of live) {
      if (r.getString("user") === o.actor) { r.set("hex", hex); r.set("done", true); }
      r.set("viewers", viewers);
      tx.save(r);
    }
    res = { ok: true, all: players.every(u => done.indexOf(u) !== -1) };
  });
  if (res && res.all) colorShow(app, o);
  return res;
}

// Step 1 after guessing: everybody sees everybody's colour (no original, no
// scores yet). Happens by itself once all have guessed, or by the host.
function colorShow(app, o) {
  let res = null;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", o.jrec.id);
    const t = colorTile(j, o.roundId, o.qi);
    if (t.error) { res = { error: t.error, status: 400 }; return; }
    if (t.q.color.shown) { res = { ok: true }; return; }
    const g = colorGuesses(tx, t.q, `${o.roundId}:${o.qi}`);
    t.q.color.shown = g.list;
    j.set("rounds", t.rounds);
    tx.save(j);
    for (const r of g.rows.concat(liveRows(tx, `${o.roundId}:${o.qi}`))) tx.delete(r);
    res = { ok: true };
  });
  return res;
}

// Step 2: score every guess, find the best team (or player), book the points.
function colorReveal(app, o) {
  let res = null;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", o.jrec.id);
    const t = colorTile(j, o.roundId, o.qi);
    if (t.error) { res = { error: t.error, status: 400 }; return; }
    const g = colorGuesses(tx, t.q, `${o.roundId}:${o.qi}`);
    const rows = g.rows;
    const target = rgbToLab(hexToRgb(t.q.color.hex));
    const guesses = g.list.map(x => {
      const de = deltaE2000(target, rgbToLab(hexToRgb(x.hex)));
      return { u: x.u, hex: x.hex, de: Math.round(de * 10) / 10, score: colorScore(de) };
    }).sort((a, b) => b.score - a.score || a.de - b.de);
    const teams = ((t.round.teams || []).filter(x => x && x.id && (x.members || []).length));
    let winners = [], teamAvg = null, winTeams = [];
    if (teams.length) {
      teamAvg = {};
      for (const tm of teams) {
        const mine = guesses.filter(g => tm.members.indexOf(g.u) !== -1);
        if (mine.length) teamAvg[tm.id] = Math.round(mine.reduce((n, g) => n + g.score, 0) / mine.length * 10) / 10;
      }
      const best = Math.max.apply(null, Object.values(teamAvg).concat([-1]));
      winTeams = best >= 0 ? Object.keys(teamAvg).filter(id => teamAvg[id] === best) : [];
      // One member per winning team carries the points (team scores are sums).
      winners = winTeams.map(id => guesses.find(g => teams.find(x => x.id === id).members.indexOf(g.u) !== -1).u);
    } else if (guesses.length) {
      winners = guesses.filter(g => g.score === guesses[0].score).map(g => g.u);
    }
    const q = t.q;
    q.color.result = { guesses, teamAvg, winTeams, at: new Date().toISOString() };
    delete q.color.shown;
    q.winners = winners;
    q.winnerUserId = winners[0] || null;
    q.opened = false; q.resolved = true; q.revealed = true; q.currentlyAnswering = null;
    const len = (t.round.pickerOrder || []).length;
    if (!q.reopened && len) t.round.pickerIdx = ((t.round.pickerIdx || 0) + 1) % len;
    q.reopened = false;
    j.set("rounds", t.rounds);
    tx.save(j);
    for (const r of rows.concat(liveRows(tx, `${o.roundId}:${o.qi}`))) tx.delete(r);
    res = { ok: true };
  });
  return res;
}

// Start a round. Returns { error, status } | { done: true, ... } (served from
// the pool, assembled right away) | { jobId } (generation running).
function startRound(app, o) {
  const people = peopleOf(o.jrec, o.actor);
  const taken = eventAnswerKeys(o.jrec);
  // Secret colour guesses of tiles that were closed without a reveal.
  for (const col of ["jeo_color_guesses", "jeo_color_live"]) {
    try {
      for (const r of app.findRecordsByFilter(col, "event = {:ev}", "", 500, 0, { ev: o.jrec.getString("event") })) app.delete(r);
    } catch (_) {}
  }

  let categories = o.categories.map(canonCat);
  let aiCats = o.aiCategories.map(canonCat);
  const boards = o.boards === 2 ? 2 : 1;
  let split = boards === 2 ? Math.round(Number(o.split) || 0) : 0;
  if (o.surprise) {
    const recent = {};
    const rounds = parseArr(o.jrec, "rounds");
    for (const r of rounds.slice(-3)) for (const c of ((r && r.categories) || [])) recent[catKey(c)] = true;
    let pool = SURPRISE_CATS.filter(c => !recent[catKey(c)]);
    if (pool.length < 5 * boards) pool = SURPRISE_CATS.slice();
    categories = shuffle(pool).slice(0, 5 * boards);
    aiCats = categories.slice();
    if (boards === 2) split = 5;
  }
  if (!categories.length) return { error: "mindestens eine Kategorie", status: 400 };
  if (categories.length > 8 * boards) return { error: `höchstens ${8 * boards} Kategorien`, status: 400 };
  const keys = {};
  for (const c of categories) { if (keys[catKey(c)]) return { error: `Kategorie „${c}" ist doppelt`, status: 400 }; keys[catKey(c)] = true; }
  if (boards === 2 && (split < 1 || split >= categories.length)) return { error: "Für 2 Boards braucht jedes Board Kategorien.", status: 400 };

  const parts = {};
  for (const f of o.flagQuestions) {
    if (!parts[f.category]) parts[f.category] = [];
    parts[f.category].push(f);
  }
  const colorIds = {};
  for (const c of categories) if (isColorCat(c)) parts[c] = colorQuestions(app, o.jrec, c, colorIds);
  aiCats = aiCats.filter(c => !isColorCat(c));
  const pending = [], poolServed = [];
  for (const cat of aiCats) {
    const fromPool = pickFromPool(app, cat, people, taken);
    if (fromPool) {
      parts[cat] = fromPool;
      for (const q of fromPool) taken[ansKey(q.a)] = true;
      poolServed.push(cat);
    } else pending.push(cat);
  }
  for (const c of categories) {
    if (!parts[c] && pending.indexOf(c) === -1) return { error: `Kategorie „${c}" hat keine Fragen`, status: 400 };
  }

  const jobId = String(Date.now()) + $security.randomString(4);
  const gen = {
    id: jobId, status: "running", startedAt: new Date().toISOString(), by: o.actor,
    categories, pending, poolServed, parts, errors: {}, people,
    total: categories.length, boards, split,
  };

  let busy = false;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", o.jrec.id);
    const cur = parseObj(j, "gen");
    if (cur && cur.status === "running" && Date.now() - Date.parse(cur.startedAt || 0) < GEN_STALE_MS) { busy = true; return; }
    j.set("gen", gen);
    tx.save(j);
  });
  if (busy) return { error: "Es wird gerade schon eine Runde generiert.", status: 409 };

  if (!pending.length) {
    const res = assemble(app, o.jrec.id, jobId);
    if (res && res.round) {
      const push = afterAssemble(app, res);
      return { done: true, roundId: res.round.id, push };
    }
    return { error: (res && res.error) || "Runde konnte nicht gebaut werden", status: 500 };
  }
  fireMany(app, pending.map(cat => ({ mode: "job", jrecId: o.jrec.id, jobId, category: cat })));
  return { jobId };
}

// Store one category's result (or error) on the job and assemble when all are
// in. Everything runs in one transaction — PocketBase serialises write
// transactions, so two categories finishing at once can't both assemble.
function submitPart(app, jrecId, jobId, cat, questions, error) {
  let gone = false;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", jrecId);
    const gen = parseObj(j, "gen");
    if (!gen || gen.id !== jobId || gen.status !== "running") { gone = true; return; }
    if (questions) gen.parts[cat] = questions;
    else gen.errors[cat] = String(error || "Fehler").slice(0, 300);
    j.set("gen", gen);
    tx.save(j);
  });
  if (gone) return null;
  return assemble(app, jrecId, jobId);
}

function assemble(app, jrecId, jobId) {
  let out = null;
  app.runInTransaction((tx) => {
    const j = tx.findRecordById("jeopardy", jrecId);
    const gen = parseObj(j, "gen");
    if (!gen || gen.id !== jobId || gen.status !== "running") return;
    const open = gen.pending.filter(c => !gen.parts[c] && !gen.errors[c]);
    if (open.length) return;
    const failed = Object.keys(gen.errors || {});
    if (failed.length) {
      gen.status = "error";
      gen.error = `„${failed[0]}": ${gen.errors[failed[0]]}`;
      j.set("gen", gen);
      tx.save(j);
      out = { error: gen.error };
      return;
    }

    // 2 boards: the first `split` categories form board 1 (100-500), the
    // rest board 2 (doubled values).
    const twoBoards = gen.boards === 2 && gen.split > 0 && gen.split < gen.categories.length;
    const questions = [];
    for (let ci = 0; ci < gen.categories.length; ci++) {
      const cat = gen.categories[ci];
      for (const q of (gen.parts[cat] || [])) {
        const base = { category: cat, level: Number(q.level) || 1, q: String(q.q || ""), a: String(q.a || ""), winnerUserId: null, revealed: false };
        if (twoBoards) base.board = ci < gen.split ? 1 : 2;
        if (q.type === "flag") { base.type = "flag"; base.flagCode = String(q.flagCode || ""); }
        if (q.type === "color" && q.color) { base.type = "color"; base.color = q.color; }
        if (q.cid) base.cid = q.cid;
        questions.push(base);
      }
    }

    // Picker order. In TEAM mode the turn belongs to a team, so we rotate
    // through team ids; otherwise we shuffle the participants.
    const participants = parseArr(j, "participants").filter(x => typeof x === "string" && x);
    const teamsArr = parseArr(j, "teams").filter(t => t && t.id && Array.isArray(t.members) && t.members.length > 0);
    const pickerOrder = teamsArr.length ? shuffle(teamsArr.map(t => t.id)) : shuffle(participants);

    const round = {
      id: String(Date.now()), jobId: gen.id,
      startedAt: new Date().toISOString(), finishedAt: null,
      categories: gen.categories, pickerOrder, pickerIdx: 0, questions,
    };
    if (twoBoards) { round.boards = 2; round.board = 1; round.split = gen.split; }
    // The split this round is played with; later team changes don't touch it.
    round.teams = teamsArr.map(t => ({ id: t.id, name: t.name, members: t.members.slice() }));
    const rounds = parseArr(j, "rounds").concat([round]);
    j.set("rounds", rounds);
    // Remembered for the settings drawer, which shows board 2 from slot 6 on.
    let remember = gen.categories;
    if (twoBoards && gen.split <= 5) {
      remember = gen.categories.slice(0, gen.split);
      while (remember.length < 5) remember.push("");
      remember = remember.concat(gen.categories.slice(gen.split));
    }
    j.set("categories", remember);
    j.set("gen", null);
    tx.save(j);
    markSeen(tx, questions.map(q => q.cid).filter(Boolean), gen.people || []);
    out = {
      round, roundsLen: rounds.length, jrecId: j.id, eventId: j.getString("event"),
      actor: gen.by, participants, people: gen.people || [],
      aiCats: (gen.poolServed || []).concat(gen.pending || []),
      generated: (gen.pending || []).length > 0,
    };
  });
  return out;
}

// Event live, pushes, and topping up the pool: every AI category that can't
// fill another board of unseen questions gets one background generation, so
// the NEXT round in these categories starts instantly.
function afterAssemble(app, res) {
  try {
    const ev = app.findRecordById("events", res.eventId);
    if (!ev.getBool("active")) { ev.set("active", true); app.save(ev); }
  } catch (_) {}

  const pushInfo = { targeted: [], reachable: [], unreachable: [] };
  try {
    const push = require(`${__hooks}/push_lib.js`);
    const targets = res.participants.filter(id => id && id !== res.actor);
    pushInfo.targeted = targets;
    const r = push.notify(app, {
      users: targets, event: res.eventId, category: "game", actor: res.actor,
      title: "🎤 Jeopardy startet",
      body: "Du spielst mit. Schnapp dir dein Handy.",
      url: `/?event=${res.eventId}&goto=jeopardy`,
      tag: `jeo-${res.jrecId}-${res.roundsLen}`,
    });
    pushInfo.reachable = (r && r.reachable) || [];
    pushInfo.unreachable = targets.filter(id => pushInfo.reachable.indexOf(id) === -1);
    // The starter may have locked the phone while it generated.
    if (res.generated && res.actor) {
      push.notify(app, {
        users: [res.actor], event: res.eventId, category: "game", inbox: false,
        title: "🎤 Deine Jeopardy-Runde ist fertig",
        body: "Die Fragen sind da, ihr könnt loslegen.",
        url: `/?event=${res.eventId}&goto=jeopardy`,
        tag: `jeo-ready-${res.jrecId}-${res.roundsLen}`,
      });
    }
  } catch (err) { console.log("[push] jeopardy round:", err); }
  try { app.store().set("jeoPush:" + res.round.jobId, pushInfo); } catch (_) {}

  try {
    const taken = {};
    for (const q of res.round.questions) if (q.a) taken[ansKey(q.a)] = true;
    // Quotes grow with every round they're played in, not only once they run out.
    fireMany(app, res.aiCats.filter(cat => isQuoteCat(cat) || !pickFromPool(app, cat, res.people, taken))
      .map(cat => ({ mode: "refill", jrecId: res.jrecId, category: cat })));
  } catch (err) { console.log("[jeopardy] refill:", err); }
  return pushInfo;
}

// Body of the internal /_part request.
function runPart(app, p) {
  if (p.mode === "fan") {
    let items = [];
    try { items = JSON.parse(p.items || "[]"); } catch (_) {}
    for (const it of items.slice(1)) fireInternal(app, it);
    if (items[0]) runPart(app, items[0]);
    return;
  }
  let j;
  try { j = app.findRecordById("jeopardy", p.jrecId); } catch (_) { return; }
  if (p.mode === "refill") {
    const people = peopleOf(j, "");
    const g = generateCategory(p.category, avoidFor(app, p.category, people));
    if (g.ok) for (const c of g.cands) {
      if (c.lint === "Antwort schon im Katalog") continue;
      try { saveCandidate(app, p.category, c, g.model); } catch (_) {}
    }
    return;
  }
  const gen = parseObj(j, "gen");
  if (!gen || gen.id !== p.jobId || gen.status !== "running") return;
  const taken = eventAnswerKeys(j);
  for (const c in gen.parts) for (const q of gen.parts[c]) if (q.a) taken[ansKey(q.a)] = true;
  const r = produceCategory(app, p.category, gen.people || [], taken);
  const res = submitPart(app, p.jrecId, p.jobId, p.category, r.ok ? r.questions : null, r.ok ? "" : r.error);
  if (res && res.round) afterAssemble(app, res);
  else if (res && res.error) console.log("[jeopardy] job failed:", res.error);
}

// Long-poll for MCP-style callers that want the finished round in the reply.
function waitForJob(app, jrecId, jobId, maxMs) {
  const until = Date.now() + maxMs;
  while (Date.now() < until) {
    sleep(1500);
    let j;
    try { j = app.findRecordById("jeopardy", jrecId); } catch (_) { return { error: "jeopardy row vanished" }; }
    const gen = parseObj(j, "gen");
    if (gen && gen.id === jobId) {
      if (gen.status === "error") return { error: gen.error || "Generierung fehlgeschlagen" };
      continue;
    }
    const round = parseArr(j, "rounds").find(r => r && r.jobId === jobId);
    if (round) {
      const push = app.store().get("jeoPush:" + jobId) || null;
      try { app.store().remove("jeoPush:" + jobId); } catch (_) {}
      return { roundId: round.id, push };
    }
    return { error: "Generierung abgebrochen" };
  }
  return { pending: true };
}

// Swap one question ("taugt nicht"): pool first (instant), else generate.
function replaceQuestion(app, o) {
  const people = peopleOf(o.jrec, o.actor);
  const taken = eventAnswerKeys(o.jrec);
  for (const x of o.exclude) taken[ansKey(x)] = true;
  if (o.replaceCid) flagQuestion(app, o.replaceCid, "als „taugt nicht“ ersetzt");
  const rows = catalogRows(app, o.category);
  const fromPool = shuffle(rows).find(r => r.getInt("level") === o.level && !r.getBool("flagged") && isCurrent(r)
    && !taken[r.getString("aKey")] && !seenByAny(r, people));
  let q;
  if (fromPool) q = rowToQ(fromPool, o.category);
  else {
    const r = produceCategory(app, o.category, people, taken);
    if (!r.ok) return { error: r.error };
    q = r.questions.find(x => x.level === o.level) || r.questions[0];
  }
  if (q.cid) markSeen(app, [q.cid], people);
  return { question: q };
}

// Auth gate: only site admin / event creator / event-host may generate.
// Takes the request event `e` (so it works inside an isolated route handler).
function jeoAuthOk(e, eventId) {
  const auth = e.auth;
  if (!auth) return { err: e.unauthorizedError("auth required", null) };
  let ev;
  try { ev = e.app.findRecordById("events", eventId); }
  catch (_) { return { err: e.notFoundError("event not found", null) }; }
  const isAdmin = auth.get("role") === "admin";
  const isCreator = ev.get("createdBy") === auth.id;
  const hostUsers = ev.get("hostUsers") || [];
  const isEventHost = Array.isArray(hostUsers) && hostUsers.includes(auth.id);
  if (!isAdmin && !isCreator && !isEventHost) {
    return { err: e.forbiddenError("event host privileges required", null) };
  }
  return { ev: ev, auth: auth };
}

module.exports = {
  parseArr, parseObj, jeoLint, jeoAuthOk, catKey, ansKey,
  startRound, runPart, waitForJob, replaceQuestion, internalToken, categoryGroups, colorGuess, colorLive, colorShow, colorReveal,
};
