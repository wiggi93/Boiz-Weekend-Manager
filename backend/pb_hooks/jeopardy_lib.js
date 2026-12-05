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
// One call to Claude with a JSON schema (structured output → always parseable),
// then a cheap check in code for the two failures players notice most — the
// answer hidden in the question, and quiz-floskeln ("gilt als", "bekannt für",
// "Welcher berühmte …") — and ONE small repair call for just those questions.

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
function jeoLint(q) {
  const text = String(q.q || "");
  for (const re of JEO_FLOSKELN) { const m = text.match(re); if (m) return `Floskel „${m[0]}"`; }
  const qt = jeoTokens(text);
  for (const at of jeoTokens(q.a)) {
    if (at.length < 4 || JEO_STOP[at]) continue;
    if (qt.some(t => t === at || (t.startsWith(at) && t.length - at.length <= 3))) return `Antwort „${at}" steht in der Frage`;
  }
  if (text.split(/\s+/).length > 35) return "zu lang";
  return "";
}

function jeoSchema(catNames) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["questions"],
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["category", "level", "q", "a"],
          properties: {
            category: catNames ? { type: "string", enum: catNames } : { type: "string" },
            level: { type: "integer", enum: [1, 2, 3, 4, 5] },
            q: { type: "string" },
            a: { type: "string" },
          },
        },
      },
    },
  };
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
Schwach: „Dieser legendäre Physiker gilt als Vater der Relativitätstheorie und ist bekannt für die Formel E=mc²." (Floskeln, drei Hinweise, viel zu leicht)
Besser: „Sein Nobelpreis von 1921 war nicht für die Relativitätstheorie, sondern für den photoelektrischen Effekt." → Albert Einstein
Schwach: „Welches ikonische Bauwerk ist das Wahrzeichen von Paris?" (Floskel, trivial)
Besser: „Zur Weltausstellung 1889 als Provisorium gebaut, sollte es nach 20 Jahren wieder abgerissen werden." → Eiffelturm
Schwach: „Dieser Fluss ist der längste Fluss Deutschlands, der durch Deutschland fließt." (Antwort-Kategorie wiederholt, schwammig)
Besser: „An seinem Ufer liegt die Loreley." → Rhein`;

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
    const res = $http.send({ url: "https://api.anthropic.com/v1/messages", method: "POST", headers: headers, body: JSON.stringify(body), timeout: 300 });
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
  return { questions: out.questions };
}

// Generate a Jeopardy board. Returns { ok: true, board: { questions:[...] } }
// or { ok: false, error: "..." }. (No HTTP/`e` here — the caller shapes the response.)
function generateBoard(opts) {
  const cats = Array.isArray(opts.cats) ? opts.cats.filter(c => typeof c === "string" && c.trim().length > 0).map(c => c.trim()) : [];
  const surprise = !!opts.surprise || cats.length === 0;
  if (!surprise && (cats.length < 1 || cats.length > 8)) {
    return { ok: false, error: "between 1 and 8 categories required" };
  }
  const catCount = surprise ? 5 : cats.length;
  const avoid = (Array.isArray(opts.avoid) ? opts.avoid : [])
    .filter(x => typeof x === "string" && x.trim().length > 0).slice(0, 400);

  const catBlock = surprise
    ? `Such dir selbst genau 5 Kategorien aus, bunt gemischt wie an einem guten Kneipenquiz-Abend (z.B. Geographie, Geschichte, Musik, Film & Serien, Sport, Natur & Wissenschaft, Essen & Trinken, Sprache, Popkultur). Gern mit einem griffigen deutschen Namen statt dem nackten Oberbegriff, aber immer sofort verständlich.`
    : `Die Kategorien (genau ${catCount}, Namen exakt so übernehmen):\n${cats.map((c, i) => `${i + 1}. ${c}`).join("\n")}\nBleib streng beim Thema: Heißt eine Kategorie „Songtexte 2000er", sind alle fünf Fragen Songtexte aus 2000 bis 2009.`;
  const avoidBlock = avoid.length
    ? `\n\nDiese Fragen und Antworten gab es in früheren Runden dieses Abends schon. Nimm keine davon wieder, auch nicht dieselbe Antwort mit neuem Fragetext und nicht denselben Fakt aus anderem Blickwinkel. Bei gleicher Kategorie bitte komplett andere Themen:\n${avoid.map(x => `- ${x}`).join("\n")}`
    : "";

  const prompt = `Du schreibst ein Jeopardy-Brett auf Deutsch für einen Spieleabend unter Freunden (Ende 20 bis Mitte 30, Handy in der Hand, ein paar Bier). Es soll Spaß machen: Aha-Momente, faire Rätsel, keine Schulprüfung.

${catBlock}

Pro Kategorie genau fünf Fragen, je eine pro Stufe:
1 (100): Fast alle am Tisch wissen es.
2 (200): Die Mehrheit kommt drauf.
3 (300): Etwa die Hälfte, braucht ein konkretes Detail.
4 (400): Nur wenige, aber mit Nachdenken lösbar.
5 (500): Schwer, aber fair: Wer es weiß, freut sich, wer es nicht weiß, sagt „ach, stimmt ja". Kein obskures Spezialwissen.
Die Stufen sollen sich innerhalb einer Kategorie wirklich spürbar unterscheiden.

Jede Angabe muss stimmen. Die Spieler googeln nach, und eine falsche Jahreszahl oder ein falsch zitierter Songtext ruiniert die Runde. Wenn du dir bei einem Detail (Jahr, Zahl, Wortlaut, Staffel, Rekord) nicht sicher bist, nimm einen anderen Fakt, statt zu raten. Songtexte nur zitieren, wenn du den Wortlaut sicher kennst. Dann ist die Antwort das fehlende Wort oder der Song.

${JEO_STYLE}${avoidBlock}

Bevor du antwortest, geh jede Frage einmal durch: Stimmt der Fakt? Ist die Antwort eindeutig? Verrät die Frage die Antwort? Passt die Stufe? Klingt sie nach Quizmaster oder nach Lexikon? Ersetze, was nicht passt.

Gib ${catCount * 5} Fragen zurück. level ist 1 bis 5.${surprise ? " Verwende deinen Kategorienamen in allen fünf Fragen der Kategorie wortgleich." : ""}`;

  const req = jeoRequest(prompt, jeoSchema(surprise ? null : cats), "high");
  if (!req.ok) return { ok: false, error: req.error };
  const parsed = jeoParse(req.body);
  if (parsed.error) return { ok: false, error: parsed.error };
  const questions = parsed.questions.map(q => ({
    category: String(q.category || ""), level: Number(q.level) || 1, q: String(q.q || "").trim(), a: String(q.a || "").trim(),
  }));

  // Review pass: fix only what the lint flags, in one small call. Never fails
  // the round — if the repair goes wrong, the original questions stay.
  try {
    const flagged = [];
    questions.forEach((q, i) => { const why = jeoLint(q); if (why) flagged.push({ i, why }); });
    if (flagged.length && flagged.length <= 12) {
      const used = questions.map(q => `- ${q.category} / ${q.a}`).concat(avoid.map(x => `- ${x}`)).join("\n");
      const fixPrompt = `Ein paar Fragen eines deutschen Jeopardy-Bretts müssen ersetzt werden. Schreib für jede eine neue Frage in derselben Kategorie und Stufe (1 = fast alle wissen es … 5 = schwer, aber fair). Jede Angabe muss stimmen.

${JEO_STYLE}

Zu ersetzen:
${flagged.map((f, n) => `${n + 1}. Kategorie „${questions[f.i].category}", Stufe ${questions[f.i].level}: „${questions[f.i].q}" → ${questions[f.i].a}  (Problem: ${f.why})`).join("\n")}

Diese Antworten sind schon vergeben, nimm keine davon:
${used}

Gib genau ${flagged.length} Fragen zurück, in derselben Reihenfolge.`;
      const fix = jeoRequest(fixPrompt, jeoSchema(null), "medium");
      const fp = fix.ok ? jeoParse(fix.body) : null;
      if (fp && !fp.error && fp.questions.length === flagged.length) {
        flagged.forEach((f, n) => {
          const r = fp.questions[n];
          const cand = { category: questions[f.i].category, level: questions[f.i].level, q: String(r.q || "").trim(), a: String(r.a || "").trim() };
          if (cand.q && cand.a) questions[f.i] = cand;
        });
      }
      console.log("[jeopardy] review: " + flagged.length + " ersetzt (" + flagged.map(f => f.why).join("; ") + ")");
    }
  } catch (err) { console.log("[jeopardy] review pass:", err); }

  return { ok: true, board: { questions: questions }, model: req.model };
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

module.exports = { jeoLint, generateBoard, parseArr, jeoAuthOk };
