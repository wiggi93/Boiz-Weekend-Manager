/**
 * All Boiz MCP tools in one place, so the stdio entrypoint (index.js) and the
 * hosted HTTP server (http.js) expose exactly the same capabilities.
 *
 * ctx = { pb, withAuth, PB_URL }
 *   pb        — an authenticated PocketBase client for THIS user/session
 *   withAuth  — runs a fn, refreshing/reporting auth as the transport allows
 *   PB_URL    — API base, for the custom (non-collection) routes
 */
import { z } from 'zod';

export function registerTools(server, ctx) {
  const { pb, withAuth, PB_URL } = ctx;
  const me = () => pb.authStore.record;

  // ---------- helpers ----------
  const MODULE_IDS = {
    competitions: 'Wettkämpfe', jeopardy: 'Jeopardy', schnelle_fragen: '5 Schnelle',
    gleich_gedacht: 'Gleich gedacht', stichwort: 'BoizNames', wortzirkus: 'BoizTivity', skala: 'Boizometer', imposter: 'Imposter',
    schedule: 'Programm', challenges: 'Challenges',
  };
  const MODULE_ALIASES = {
    competitions: 'competitions', wettkämpfe: 'competitions', wettkaempfe: 'competitions', wettkampf: 'competitions',
    sport: 'competitions', turnier: 'competitions', beerpong: 'competitions', padel: 'competitions', flunkyball: 'competitions',
    jeopardy: 'jeopardy', quiz: 'jeopardy',
    schnelle: 'schnelle_fragen', schnelle_fragen: 'schnelle_fragen', '5schnelle': 'schnelle_fragen',
    gleichgedacht: 'gleich_gedacht', boiznames: 'stichwort', codenames: 'stichwort', boiztivity: 'wortzirkus', activity: 'wortzirkus',
    boizometer: 'skala',
    programm: 'schedule', schedule: 'schedule', plan: 'schedule',
    challenges: 'challenges', challenge: 'challenges',
  };
  function normModule(input) {
    const key = String(input || '').toLowerCase().replace(/[\s\-']/g, '');
    if (MODULE_IDS[key]) return key;
    if (MODULE_ALIASES[key]) return MODULE_ALIASES[key];
    throw new Error(
      `Unbekanntes Modul "${input}". Verfügbar: ${Object.entries(MODULE_IDS).map(([id, n]) => `${id} (${n})`).join(', ')}`
    );
  }

  /** Find one of MY events by id or (fuzzy) name. */
  async function resolveEvent(nameOrId) {
    const memberships = await pb.collection('event_members').getFullList({
      filter: `user="${me().id}"`, expand: 'event',
    });
    const events = memberships.map(m => m.expand?.event).filter(Boolean);
    const needle = String(nameOrId || '').trim().toLowerCase();
    if (!needle) {
      if (events.length === 1) return events[0];
      throw new Error(`Welches Event? Deine Events: ${events.map(e => e.name).join(', ') || '(keine)'}`);
    }
    const exactId = events.find(e => e.id === nameOrId);
    if (exactId) return exactId;
    const exact = events.filter(e => (e.name || '').toLowerCase() === needle);
    if (exact.length === 1) return exact[0];
    const partial = events.filter(e => (e.name || '').toLowerCase().includes(needle));
    if (partial.length === 1) return partial[0];
    if (partial.length > 1) throw new Error(`Mehrdeutig — passt auf: ${partial.map(e => e.name).join(', ')}`);
    throw new Error(`Kein Event "${nameOrId}" gefunden. Deine Events: ${events.map(e => e.name).join(', ') || '(keine)'}`);
  }

  async function eventMembers(eventId) {
    const rows = await pb.collection('event_members').getFullList({
      filter: `event="${eventId}"`, expand: 'user',
    });
    return rows.map(r => ({ memberId: r.id, ...(r.expand?.user || {}) })).filter(u => u.id);
  }

  /** Resolve display names → user ids within an event. "alle"/"all" = everyone. */
  function resolveMemberNames(members, names) {
    if (!names || names.length === 0) return members.map(m => m.id);
    const all = names.some(n => ['alle', 'all', 'jeder', 'everyone'].includes(String(n).toLowerCase().trim()));
    if (all) return members.map(m => m.id);
    return names.map(raw => {
      const needle = String(raw).trim().toLowerCase();
      const byId = members.find(m => m.id === raw);
      if (byId) return byId.id;
      const cands = members.filter(m =>
        (m.displayName || '').toLowerCase() === needle ||
        (m.email || '').toLowerCase().split('@')[0] === needle
      );
      if (cands.length === 1) return cands[0].id;
      const partial = members.filter(m => (m.displayName || '').toLowerCase().includes(needle));
      if (partial.length === 1) return partial[0].id;
      throw new Error(
        `Kein/mehrdeutiger Teilnehmer "${raw}". Im Event: ${members.map(m => m.displayName || m.email).join(', ')}`
      );
    });
  }

  const nameOf = (members, id) => {
    const u = members.find(m => m.id === id);
    return u ? (u.displayName || u.email?.split('@')[0] || '?') : '?';
  };
  const eur = (n) => `${(Math.round(n * 100) / 100).toFixed(2)} €`;
  const ok = (text) => ({ content: [{ type: 'text', text }] });
  const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
  /** Wrap a handler so errors come back as readable tool errors, not crashes. */
  const handler = (fn) => async (args) => {
    try { return await withAuth(() => fn(args)); }
    catch (e) {
      const detail = e?.response?.data
        ? Object.entries(e.response.data).map(([k, v]) => `${k}: ${v?.message || v}`).join(', ')
        : '';
      return fail(`❌ ${e?.message || 'Fehler'}${detail ? ` (${detail})` : ''}`);
    }
  };


  // ---------- Wettkämpfe helpers (same math as matchPointsFor in src/lib/points.js) ----------
  const placePointsOf = (c) => (Array.isArray(c?.placePoints) && c.placePoints.length ? c.placePoints : [5, 3, 1]);
  function matchPointsFor(userId, comp, m) {
    if (comp?.format === 'ranking') {
      const idx = (m.places || []).indexOf(userId);
      return idx >= 0 ? (Number(placePointsOf(comp)[idx]) || 0) : 0;
    }
    const w = Number(m.winner);
    if (m.winner == null || w < 0) return 0;
    return ((m.sides || [])[w] || []).includes(userId) ? (Number(comp.pointsWin) || 0) : 0;
  }
  const matchPlayers = (m) => (m?.places?.length ? m.places : (m?.sides || []).flat());
  async function loadCompetitions(eventId) {
    const [comps, matches] = await Promise.all([
      pb.collection('competitions').getFullList({ filter: `event="${eventId}"`, sort: 'created' }),
      pb.collection('competition_matches').getFullList({ filter: `event="${eventId}"`, sort: '-created' }),
    ]);
    return { comps, matches };
  }
  function resolveCompetition(comps, nameOrId) {
    const needle = String(nameOrId || '').trim().toLowerCase();
    const hit = comps.find(c => c.id === nameOrId)
      || comps.find(c => (c.name || '').toLowerCase() === needle);
    if (hit) return hit;
    const partial = comps.filter(c => (c.name || '').toLowerCase().includes(needle));
    if (partial.length === 1) return partial[0];
    throw new Error(partial.length
      ? `Mehrdeutig — passt auf: ${partial.map(c => c.name).join(', ')}`
      : `Kein Wettkampf "${nameOrId}". Vorhanden: ${comps.map(c => c.name).join(', ') || '(keine — mit competition_create anlegen)'}`);
  }

  /** Same math as the app's kittySettlement, so numbers match exactly. */
  /** Mirrors expenseShares() in src/lib/points.js — keep the two in sync. */
  function expenseShares(exp, validIds) {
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
      const each = Math.max(0, amount - allocated) / evenly.length;
      for (const pid of evenly) out[pid] = each;
    }
    return out;
  }

  function kittySettlement(expenses, partyIds) {
    const balances = {};
    for (const p of partyIds) balances[p] = 0;
    for (const exp of expenses) {
      const owed = expenseShares(exp, partyIds);
      for (const [pid, share] of Object.entries(owed)) {
        if (pid === exp.paidBy) continue;
        balances[pid] = (balances[pid] || 0) - share;
        if (balances[exp.paidBy] !== undefined) balances[exp.paidBy] += share;
      }
    }
    const debtors = Object.entries(balances).filter(([, b]) => b < -0.005).map(([id, b]) => ({ id, b })).sort((a, c) => a.b - c.b);
    const creditors = Object.entries(balances).filter(([, b]) => b > 0.005).map(([id, b]) => ({ id, b })).sort((a, c) => c.b - a.b);
    const txs = [];
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(-debtors[i].b, creditors[j].b);
      txs.push({ from: debtors[i].id, to: creditors[j].id, amount: amt });
      debtors[i].b += amt; creditors[j].b -= amt;
      if (Math.abs(debtors[i].b) < 0.005) i++;
      if (Math.abs(creditors[j].b) < 0.005) j++;
    }
    return { txs, balances };
  }

  /** POST to a custom backend route with the current auth token. */
  async function apiPost(path, body, timeoutMs = 30000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${PB_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`${path} → ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } finally { clearTimeout(t); }
  }


  // ---------- Events ----------
  server.registerTool('list_events', {
    title: 'Events auflisten',
    description: 'Listet alle Events, in denen ich Mitglied bin (mit Join-Code, Status und aktiven Modulen).',
    inputSchema: {},
  }, handler(async () => {
    const rows = await pb.collection('event_members').getFullList({ filter: `user="${me().id}"`, expand: 'event' });
    const events = rows.map(r => r.expand?.event).filter(Boolean)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (!events.length) return ok('Du bist in keinem Event.');
    return ok(events.map(e =>
      `• ${e.name}${e.date ? ` (${e.date})` : ''} — ${e.active ? '🟢 live' : '⏸️ pausiert'} · Code ${e.code}\n` +
      `  Module: ${(e.modules || []).map(m => MODULE_IDS[m] || m).join(', ') || '—'}\n  id: ${e.id}`
    ).join('\n'));
  }));

  server.registerTool('get_event', {
    title: 'Event-Details',
    description: 'Zeigt ein Event im Detail: Status, Join-Code, Module, Teilnehmer.',
    inputSchema: { event: z.string().describe('Event-Name oder -ID') },
  }, handler(async ({ event }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    return ok(
      `🍻 ${ev.name}${ev.date ? ` (${ev.date})` : ''}\n` +
      `Status: ${ev.active ? '🟢 live' : '⏸️ pausiert'} · Join-Code: ${ev.code}\n` +
      `Module: ${(ev.modules || []).map(m => MODULE_IDS[m] || m).join(', ') || '—'}\n` +
      `Teilnehmer (${members.length}): ${members.map(m => `${m.emoji || '🍺'} ${m.displayName || m.email}`).join(', ')}\n` +
      `id: ${ev.id}`
    );
  }));

  server.registerTool('create_event', {
    title: 'Event erstellen',
    description: 'Erstellt ein neues Event. Join-Code wird automatisch vergeben, ich werde Host.',
    inputSchema: {
      name: z.string().describe('Name des Events'),
      date: z.string().optional().describe('Startdatum YYYY-MM-DD'),
      endDate: z.string().optional().describe('Enddatum YYYY-MM-DD'),
      modules: z.array(z.string()).optional().describe('Module, z.B. ["competitions","jeopardy","challenges"]'),
    },
  }, handler(async ({ name, date, endDate, modules }) => {
    const mods = (modules && modules.length ? modules.map(normModule) : ['jeopardy', 'challenges', 'competitions']);
    const ev = await pb.collection('events').create({
      name, date: date || '', endDate: endDate || '',
      modules: mods, active: false,
      createdBy: me().id,
    });
    // Creator joins their own event so it shows up for them right away.
    try { await pb.collection('event_members').create({ event: ev.id, user: me().id }); }
    catch (e) { if (e?.status !== 400) throw e; }
    return ok(`✅ Event "${ev.name}" erstellt.\nJoin-Code: ${ev.code}\nModule: ${mods.map(m => MODULE_IDS[m]).join(', ')}\nid: ${ev.id}\n\n(Noch pausiert — mit update_event active=true startest du es.)`);
  }));

  server.registerTool('update_event', {
    title: 'Event ändern',
    description: 'Ändert Name, Datum oder startet/pausiert ein Event.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      name: z.string().optional(),
      date: z.string().optional().describe('YYYY-MM-DD'),
      active: z.boolean().optional().describe('true = Event live schalten, false = pausieren'),
    },
  }, handler(async ({ event, name, date, active }) => {
    const ev = await resolveEvent(event);
    const patch = {};
    if (name !== undefined) patch.name = name;
    if (date !== undefined) patch.date = date;
    if (active !== undefined) patch.active = active;
    if (!Object.keys(patch).length) return fail('Nichts zu ändern angegeben.');
    const up = await pb.collection('events').update(ev.id, patch);
    return ok(`✅ "${up.name}" aktualisiert — ${up.active ? '🟢 live' : '⏸️ pausiert'}${date !== undefined ? ` · Datum ${up.date}` : ''}`);
  }));

  server.registerTool('set_modules', {
    title: 'Module verwalten',
    description: 'Fügt Spiele-Module hinzu oder entfernt sie (Wettkämpfe, Jeopardy, Challenges, 5 Schnelle, Programm). Umfragen, Kassensturz, Teams und Schachuhr sind immer an.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      add: z.array(z.string()).optional().describe('Module zum Aktivieren'),
      remove: z.array(z.string()).optional().describe('Module zum Deaktivieren'),
    },
  }, handler(async ({ event, add, remove }) => {
    const ev = await resolveEvent(event);
    let mods = [...(ev.modules || [])];
    const added = [], removed = [];
    for (const m of (add || [])) { const id = normModule(m); if (!mods.includes(id)) { mods.push(id); added.push(id); } }
    for (const m of (remove || [])) { const id = normModule(m); if (mods.includes(id)) { mods = mods.filter(x => x !== id); removed.push(id); } }
    if (!added.length && !removed.length) return ok(`Nichts geändert. Aktive Module: ${mods.map(m => MODULE_IDS[m] || m).join(', ') || '—'}`);
    await pb.collection('events').update(ev.id, { modules: mods });
    return ok(
      `✅ ${ev.name}\n` +
      (added.length ? `➕ ${added.map(m => MODULE_IDS[m]).join(', ')}\n` : '') +
      (removed.length ? `➖ ${removed.map(m => MODULE_IDS[m]).join(', ')}\n` : '') +
      `Jetzt aktiv: ${mods.map(m => MODULE_IDS[m] || m).join(', ') || '—'}`
    );
  }));

  server.registerTool('delete_event', {
    title: 'Event löschen',
    description: 'Löscht ein Event UNWIDERRUFLICH inklusive aller Punkte, Spiele und Ausgaben.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      confirm: z.boolean().describe('Muss true sein — Sicherheitsabfrage.'),
    },
  }, handler(async ({ event, confirm }) => {
    const ev = await resolveEvent(event);
    if (!confirm) return fail(`⚠️ Löschen von "${ev.name}" nicht bestätigt. Nochmal mit confirm=true aufrufen.`);
    await pb.collection('events').delete(ev.id);
    return ok(`🗑️ Event "${ev.name}" gelöscht.`);
  }));

  server.registerTool('list_members', {
    title: 'Teilnehmer auflisten',
    description: 'Zeigt alle Teilnehmer eines Events mit ihren Wettkampf-Punkten und Bonus.',
    inputSchema: { event: z.string().describe('Event-Name oder -ID') },
  }, handler(async ({ event }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const stats = await pb.collection('stats').getFullList({ filter: `event="${ev.id}"` });
    const byUser = Object.fromEntries(stats.map(s => [s.user, s]));
    const { comps, matches } = await loadCompetitions(ev.id);
    return ok(members.map(m => {
      const bonus = Number(byUser[m.id]?.bonus) || 0;
      let cp = 0;
      for (const mt of matches) { const c = comps.find(x => x.id === mt.competition); if (c) cp += matchPointsFor(m.id, c, mt); }
      return `• ${m.emoji || '🍺'} ${m.displayName || m.email} — 🏆 ${cp} Pkt${bonus ? ` · Bonus ${bonus > 0 ? '+' : ''}${bonus}` : ''}`;
    }).join('\n') || 'Keine Teilnehmer.');
  }));

  // ---------- Jeopardy ----------
  server.registerTool('jeopardy_start_round', {
    title: 'Jeopardy-Runde starten',
    description: 'Startet eine neue Jeopardy-Runde. Entweder mit eigenen Kategorien oder surprise=true (Server wählt bunt gemischte Kategorien). Kategorien mit genug ungesehenen Fragen im Katalog starten sofort, neue werden parallel generiert (meist unter einer Minute).',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      categories: z.array(z.string()).optional().describe('1–5 Kategorien, z.B. ["90er Musik","Kassel","Bier"]'),
      surprise: z.boolean().optional().describe('true = KI wählt die Kategorien selbst'),
      boards: z.number().int().min(1).max(2).optional().describe('2 = zweites Board mit anderen Kategorien und doppelten Punkten (200–1000). Mit eigenen Kategorien: erste Hälfte Board 1, zweite Hälfte Board 2'),
      participants: z.array(z.string()).optional().describe('Namen der Mitspieler (Default: alle Event-Teilnehmer)'),
    },
  }, handler(async ({ event, categories, surprise, boards, participants }) => {
    const ev = await resolveEvent(event);
    if (!(ev.modules || []).includes('jeopardy')) {
      return fail(`Jeopardy ist in "${ev.name}" nicht aktiviert. Erst mit set_modules add=["jeopardy"] aktivieren.`);
    }
    const nBoards = boards === 2 ? 2 : 1;
    const cats = (categories || []).map(c => String(c).trim()).filter(Boolean).slice(0, 5 * nBoards);
    if (!cats.length && !surprise) return fail('Gib entweder categories an oder setze surprise=true.');
    if (nBoards === 2 && !surprise && cats.length < 2) return fail('Für 2 Boards mindestens 2 Kategorien angeben (erste Hälfte Board 1, zweite Hälfte Board 2).');

    const members = await eventMembers(ev.id);
    const partIds = resolveMemberNames(members, participants);
    if (partIds.length === 0) return fail('Keine Teilnehmer für die Runde.');

    // Ensure the jeopardy row exists and carries the participants.
    let jeo;
    try { jeo = await pb.collection('jeopardy').getFirstListItem(`event="${ev.id}"`); }
    catch { jeo = await pb.collection('jeopardy').create({ event: ev.id, categories: [], pointsPerPosition: [5, 3, 2, 1], participants: [], rounds: [] }); }
    await pb.collection('jeopardy').update(jeo.id, { participants: partIds, categories: cats });

    let started;
    try {
      started = await apiPost('/api/jeopardy/start-round', {
        eventId: ev.id, categories: cats, aiCategories: cats,
        flagQuestions: JSON.stringify([]), surprise: !!surprise,
        boards: nBoards, split: nBoards === 2 ? Math.ceil(cats.length / 2) : 0,
      }, 150000);
    } catch (e) {
      // The server finishes + saves even if our request times out.
      if (String(e?.name) === 'AbortError') {
        return ok('⏳ Generierung läuft noch (dauert manchmal >2 Min) — die Runde taucht gleich in der App auf.');
      }
      throw e;
    }
    if (started?.pending) {
      return ok('⏳ Die Fragen werden noch generiert — die Runde taucht gleich von selbst in der App auf.');
    }
    // Be explicit about who was actually reachable — people without push
    // notifications enabled get nothing, and silence there looks like a bug.
    const info = started?.push || {};
    const unreachable = Array.isArray(info.unreachable) ? info.unreachable : [];
    const reached = Array.isArray(info.reachable) ? info.reachable.length : null;
    let pushLine;
    if (reached === null) pushLine = 'Die Mitspieler wurden benachrichtigt.';
    else if (unreachable.length === 0) pushLine = `🔔 Push an alle ${reached} Mitspieler raus.`;
    else pushLine = `🔔 Push an ${reached} von ${reached + unreachable.length} raus — ohne Benachrichtigungen: ` +
      `${unreachable.map(id => nameOf(members, id)).join(', ')} (in der App unter Profil aktivieren).`;

    return ok(
      `🎤 Jeopardy-Runde in "${ev.name}" gestartet!\n` +
      `Kategorien: ${surprise ? '🎲 Überraschung' : cats.join(', ')}${started?.instant ? ' (⚡ direkt aus dem Fragen-Katalog)' : ''}\n` +
      `Mitspieler (${partIds.length}): ${partIds.map(id => nameOf(members, id)).join(', ')}\n` +
      pushLine
    );
  }));

  server.registerTool('jeopardy_status', {
    title: 'Jeopardy-Stand',
    description: 'Zeigt den aktuellen Jeopardy-Stand: laufende Runde, offene Felder, Punkte.',
    inputSchema: { event: z.string().describe('Event-Name oder -ID') },
  }, handler(async ({ event }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    let jeo;
    try { jeo = await pb.collection('jeopardy').getFirstListItem(`event="${ev.id}"`); }
    catch { return ok('Noch keine Jeopardy-Daten für dieses Event.'); }
    const rounds = jeo.rounds || [];
    if (!rounds.length) return ok('Noch keine Runde gespielt.');
    const cur = rounds[rounds.length - 1];
    const qs = cur.questions || [];
    const done = qs.filter(q => q.winnerUserId || (q.triedUsers || []).length).length;
    const scores = {};
    for (const q of qs) {
      const base = q.type === 'color' ? 300 : ((Number(q.level) || 0) >= 10 ? Number(q.level) : (Number(q.level) || 0) * 100);
      const pts = base * (q.board === 2 ? 2 : 1);
      for (const w of (Array.isArray(q.winners) ? q.winners : (q.winnerUserId ? [q.winnerUserId] : []))) scores[w] = (scores[w] || 0) + pts;
      for (const u of (q.triedUsers || [])) if (u !== q.winnerUserId) scores[u] = (scores[u] || 0) - Math.floor(pts / 2);
    }
    const board = Object.entries(scores).sort((a, b) => b[1] - a[1])
      .map(([id, p], i) => `  ${i + 1}. ${nameOf(members, id)} — ${p}`).join('\n');
    return ok(
      `🎤 Runde ${rounds.length}${cur.finishedAt ? ' (beendet)' : ' (läuft)'}${cur.boards === 2 ? ` · Board ${cur.board === 2 ? 2 : 1}/2` : ''}\n` +
      `Kategorien: ${(cur.categories || []).join(', ')}\n` +
      `Felder gespielt: ${done}/${qs.length}\n` +
      (board ? `Stand:\n${board}` : 'Noch keine Punkte.')
    );
  }));

  // ---------- Kassensturz ----------
  server.registerTool('kitty_add_expense', {
    title: 'Ausgabe eintragen',
    description: 'Trägt eine Ausgabe in den Kassensturz ein, z.B. "füge 40€ Pizza für Marcus hinzu". Standardmäßig teilen alle Beteiligten gleich. Mit `shares` kann man einzelne Personen auf einen festen Betrag oder Prozentsatz festlegen ("Anna zahlt 50%", "Ben zahlt 20€") — der Rest wird gleichmäßig auf die übrigen verteilt.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      description: z.string().describe('Wofür, z.B. "Einkauf"'),
      amount: z.number().describe('Gesamtbetrag in Euro, z.B. 40.5'),
      paidBy: z.string().describe('Wer hat bezahlt (Name)'),
      participants: z.array(z.string()).optional().describe('Wer teilt sich das (Namen). Default: alle'),
      shares: z.array(z.object({
        person: z.string().describe('Name der Person'),
        fixed: z.number().optional().describe('Fester Betrag in Euro, z.B. 20'),
        percent: z.number().optional().describe('Prozent vom Gesamtbetrag, z.B. 50'),
      })).optional().describe('Feste Anteile einzelner Personen. Pro Eintrag entweder fixed ODER percent.'),
    },
  }, handler(async ({ event, description, amount, paidBy, participants, shares }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const payer = resolveMemberNames(members, [paidBy])[0];
    const parts = resolveMemberNames(members, participants);
    if (!(amount > 0)) return fail('Betrag muss größer als 0 sein.');

    // Build the per-person overrides, resolving names → ids.
    const shareMap = {};
    for (const s of (shares || [])) {
      const id = resolveMemberNames(members, [s.person])[0];
      if (!parts.includes(id)) {
        return fail(`${nameOf(members, id)} hat einen Anteil, ist aber nicht unter den Beteiligten.`);
      }
      if (s.fixed != null && s.percent != null) {
        return fail(`Für ${nameOf(members, id)} bitte entweder fixed ODER percent angeben, nicht beides.`);
      }
      if (s.fixed > 0) shareMap[id] = { type: 'fixed', value: Math.round(s.fixed * 100) / 100 };
      else if (s.percent > 0) shareMap[id] = { type: 'percent', value: s.percent };
      else return fail(`Für ${nameOf(members, id)} fehlt ein gültiger Betrag oder Prozentsatz.`);
    }

    let kitty;
    try { kitty = await pb.collection('kitty').getFirstListItem(`event="${ev.id}"`); }
    catch { kitty = await pb.collection('kitty').create({ event: ev.id, expenses: [] }); }
    const expenses = Array.isArray(kitty.expenses) ? kitty.expenses : [];
    const expense = {
      id: String(Date.now()),
      desc: String(description).trim(),
      amount: Math.round(amount * 100) / 100,
      paidBy: payer,
      participants: parts,
      ...(Object.keys(shareMap).length ? { shares: shareMap } : {}),
      createdBy: me().id,
      createdAt: new Date().toISOString(),
    };
    // Any change invalidates the "everyone confirmed" state — same as the app.
    await pb.collection('kitty').update(kitty.id, { expenses: [...expenses, expense], done: [] });

    // Report the resulting split so it's obvious what was booked.
    const owed = expenseShares(expense, parts);
    const allocated = Object.values(shareMap).reduce(
      (s, v) => s + (v.type === 'fixed' ? v.value : expense.amount * v.value / 100), 0);
    const over = allocated > expense.amount + 0.005;
    return ok(
      `💸 ${expense.desc} — ${eur(expense.amount)}\n` +
      `Bezahlt von: ${nameOf(members, payer)}\n` +
      `Aufteilung:\n` +
      parts.map(id => {
        const s = shareMap[id];
        const tag = s ? (s.type === 'fixed' ? ' (fest)' : ` (${s.value}%)`) : '';
        return `  • ${nameOf(members, id)}: ${eur(owed[id] || 0)}${tag}`;
      }).join('\n') +
      (over ? `\n⚠️ Die festen Anteile ergeben ${eur(allocated)} — mehr als die Ausgabe. Die übrigen zahlen 0.` : '')
    );
  }));

  server.registerTool('kitty_update_expense', {
    title: 'Ausgabe bearbeiten',
    description: 'Ändert eine bereits eingetragene Ausgabe — Betrag, Beschreibung, wer bezahlt hat, wer beteiligt ist und die Aufteilung. Nur angegebene Felder werden geändert; `shares: []` setzt auf gleichmäßige Teilung zurück. Die Ausgabe wird per Beschreibung (oder id) gefunden.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      expense: z.string().describe('Beschreibung der Ausgabe (oder ihre id), z.B. "Einkauf"'),
      description: z.string().optional().describe('Neue Beschreibung'),
      amount: z.number().optional().describe('Neuer Gesamtbetrag in Euro'),
      paidBy: z.string().optional().describe('Wer hat bezahlt (Name)'),
      participants: z.array(z.string()).optional().describe('Neue Beteiligten-Liste (Namen). Ersetzt die bisherige.'),
      shares: z.array(z.object({
        person: z.string().describe('Name der Person'),
        fixed: z.number().optional().describe('Fester Betrag in Euro'),
        percent: z.number().optional().describe('Prozent vom Gesamtbetrag'),
      })).optional().describe('Neue feste Anteile. Leeres Array = wieder gleichmäßig teilen.'),
    },
  }, handler(async ({ event, expense, description, amount, paidBy, participants, shares }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);

    let kitty;
    try { kitty = await pb.collection('kitty').getFirstListItem(`event="${ev.id}"`); }
    catch { return fail('Für dieses Event gibt es noch keine Ausgaben.'); }
    const expenses = Array.isArray(kitty.expenses) ? kitty.expenses : [];
    if (!expenses.length) return fail('Für dieses Event gibt es noch keine Ausgaben.');

    // Find it by id, then exact description, then a unique partial match.
    const needle = String(expense).trim().toLowerCase();
    const byId = expenses.filter(e => e.id === expense);
    const exact = expenses.filter(e => (e.desc || '').toLowerCase() === needle);
    const partial = expenses.filter(e => (e.desc || '').toLowerCase().includes(needle));
    const hits = byId.length ? byId : exact.length ? exact : partial;
    if (hits.length === 0) {
      return fail(`Keine Ausgabe "${expense}" gefunden. Vorhanden: ${expenses.map(e => e.desc).join(', ')}`);
    }
    if (hits.length > 1) {
      return fail(`Mehrdeutig — passt auf: ${hits.map(e => `${e.desc} (${eur(e.amount)})`).join(', ')}`);
    }
    const target = hits[0];

    const nextAmount = amount != null ? Math.round(amount * 100) / 100 : Number(target.amount) || 0;
    if (!(nextAmount > 0)) return fail('Betrag muss größer als 0 sein.');
    const nextParts = participants ? resolveMemberNames(members, participants) : (target.participants || []);
    const nextPayer = paidBy ? resolveMemberNames(members, [paidBy])[0] : target.paidBy;

    // shares: undefined = keep, [] = reset to even, otherwise replace.
    let nextShares = target.shares;
    if (shares) {
      const map = {};
      for (const s of shares) {
        const id = resolveMemberNames(members, [s.person])[0];
        if (!nextParts.includes(id)) {
          return fail(`${nameOf(members, id)} hat einen Anteil, ist aber nicht unter den Beteiligten.`);
        }
        if (s.fixed != null && s.percent != null) {
          return fail(`Für ${nameOf(members, id)} bitte entweder fixed ODER percent angeben.`);
        }
        if (s.fixed > 0) map[id] = { type: 'fixed', value: Math.round(s.fixed * 100) / 100 };
        else if (s.percent > 0) map[id] = { type: 'percent', value: s.percent };
        else return fail(`Für ${nameOf(members, id)} fehlt ein gültiger Betrag oder Prozentsatz.`);
      }
      nextShares = Object.keys(map).length ? map : undefined;
    }
    // A participant who dropped out must not keep a stale override.
    if (nextShares) {
      nextShares = Object.fromEntries(Object.entries(nextShares).filter(([id]) => nextParts.includes(id)));
      if (!Object.keys(nextShares).length) nextShares = undefined;
    }

    const updated = {
      ...target,
      desc: description != null ? String(description).trim() : target.desc,
      amount: nextAmount,
      paidBy: nextPayer,
      participants: nextParts,
      editedBy: me().id,
      editedAt: new Date().toISOString(),
    };
    if (nextShares) updated.shares = nextShares; else delete updated.shares;

    await pb.collection('kitty').update(kitty.id, {
      expenses: expenses.map(e => (e.id === target.id ? updated : e)),
      done: [], // any change invalidates the confirmations, same as the app
    });

    const owed = expenseShares(updated, nextParts);
    return ok(
      `✏️ "${updated.desc}" aktualisiert — ${eur(updated.amount)}\n` +
      `Bezahlt von: ${nameOf(members, nextPayer)}\n` +
      `Aufteilung:\n` +
      nextParts.map(id => {
        const s = nextShares?.[id];
        const tag = s ? (s.type === 'fixed' ? ' (fest)' : ` (${s.value}%)`) : '';
        return `  • ${nameOf(members, id)}: ${eur(owed[id] || 0)}${tag}`;
      }).join('\n')
    );
  }));

  server.registerTool('kitty_status', {
    title: 'Kassensturz-Stand',
    description: 'Zeigt alle Ausgaben und wer wem am Ende wie viel schuldet.',
    inputSchema: { event: z.string().describe('Event-Name oder -ID') },
  }, handler(async ({ event }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    let kitty;
    try { kitty = await pb.collection('kitty').getFirstListItem(`event="${ev.id}"`); }
    catch { return ok('Noch keine Ausgaben eingetragen.'); }
    const expenses = Array.isArray(kitty.expenses) ? kitty.expenses : [];
    if (!expenses.length) return ok('Noch keine Ausgaben eingetragen.');
    const total = expenses.reduce((s, e) => s + (e.amount || 0), 0);
    const { txs } = kittySettlement(expenses, members.map(m => m.id));
    return ok(
      `💰 Kassensturz "${ev.name}" — gesamt ${eur(total)}\n\n` +
      expenses.map(e => `• ${e.desc}: ${eur(e.amount)} (${nameOf(members, e.paidBy)} ausgelegt, ${(e.participants || []).length} teilen)`).join('\n') +
      `\n\nAusgleich:\n` +
      (txs.length
        ? txs.map(t => `  ${nameOf(members, t.from)} → ${nameOf(members, t.to)}: ${eur(t.amount)}`).join('\n')
        : '  Alles ausgeglichen 🎉')
    );
  }));

  // ---------- Kommunikation ----------
  server.registerTool('send_test_push', {
    title: 'Test-Push an mich',
    description: 'Schickt NUR an die eigenen Geräte eine Test-Benachrichtigung und meldet, ob sie zugestellt werden konnte. Gut, um zu prüfen, ob Push auf dem Handy überhaupt funktioniert. Niemand sonst bekommt etwas.',
    inputSchema: {},
  }, handler(async () => {
    const r = await apiPost('/api/push/test', {});
    if (!r.devices) {
      return ok('🔕 Für deinen Account ist kein Gerät für Benachrichtigungen registriert.\n' +
        'In der App: PWA zum Home-Bildschirm hinzufügen, öffnen, Profil → „Benachrichtigungen erlauben".');
    }
    if (!r.sent) {
      return ok(`⚠️ ${r.devices} Gerät(e) registriert, aber die Zustellung hat nicht geklappt.\n` +
        'Das Abo ist vermutlich abgelaufen — in der App einmal Profil → Benachrichtigungen neu erlauben.');
    }
    return ok(`🔔 Test-Push raus an ${r.sent} von ${r.devices} Gerät(en) — sollte gleich aufploppen.`);
  }));

  server.registerTool('send_announcement', {
    title: 'Nachricht an alle',
    description: 'Ansage vom Host: Push an alle Teilnehmer + Eintrag in ihrer Glocke. Nur als Host. Für normale Unterhaltung lieber send_message.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      text: z.string().describe('Die Nachricht'),
    },
  }, handler(async ({ event, text }) => {
    const ev = await resolveEvent(event);
    await apiPost('/api/notify/announce', { eventId: ev.id, text });
    return ok(`📢 An alle in "${ev.name}" verschickt:\n"${text}"`);
  }));

  server.registerTool('send_message', {
    title: 'Chat-Nachricht schreiben',
    description: 'Schreibt in den Gruppenchat eines Events oder, mit `to`, eine private Direktnachricht an jemanden aus dem Event. Empfänger bekommen eine Push.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      text: z.string().describe('Die Nachricht'),
      to: z.string().optional().describe('Name der Person für eine Direktnachricht; leer = Gruppenchat an alle'),
    },
  }, handler(async ({ event, text, to }) => {
    const ev = await resolveEvent(event);
    let toId = '';
    let label = 'Gruppenchat';
    if (to && to.trim()) {
      const members = await eventMembers(ev.id);
      toId = resolveMemberNames(members, [to])[0];
      label = `Direktnachricht an ${members.find(m => m.id === toId)?.displayName || to}`;
    }
    await pb.collection('messages').create({ event: toId ? '' : ev.id, sender: me().id, to: toId, text: String(text).slice(0, 2000) });
    return ok(`💬 ${label}${toId ? '' : ` in "${ev.name}"`}:\n"${text}"`);
  }));

  // ---------- Challenges ----------
  server.registerTool('create_challenge', {
    title: 'Challenge stellen',
    description: 'Stellt eine Challenge. An eine Person: nicht-geheime gehen in die Gruppen-Abstimmung über die Punkte. An mehrere ("alle" oder Namen mit Komma): jede Person für sich. An Pärchen ("alle Pärchen" oder toCouples=true mit je einem Namen pro Pärchen): ein Pärchen erledigt sie zusammen, die Punkte bekommen beide.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      to: z.string().describe('Name, mehrere Namen mit Komma, "alle" oder "alle Pärchen"'),
      toCouples: z.boolean().optional().describe('true = die genannten Leute stehen für ihre Pärchen'),
      text: z.string().describe('Die Aufgabe'),
      reward: z.number().optional().describe('Punkte-Vorschlag (Default 3)'),
      secret: z.boolean().optional().describe('true = geheime Challenge (nur ihr beide seht sie)'),
      photoProof: z.boolean().optional().describe('true = Fotobeweis nötig'),
    },
  }, handler(async ({ event, to, toCouples, text, reward, secret, photoProof }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const toAll = /^\s*alle?\b/i.test(to);
    const wantCouples = !!toCouples || /p(ä|ae)rchen|paare|couples/i.test(to);
    const names = to.split(',').map(x => x.trim()).filter(Boolean);
    if (wantCouples || toAll || names.length > 1) {
      if (secret) throw new Error('Geheime Challenges gehen nur an eine einzelne Person.');
      const everyone = members.map(m => m.id);
      const couples = (Array.isArray(ev.couples) ? ev.couples : []).filter(c => c.every(u => everyone.includes(u)));
      let units;
      if (wantCouples) {
        if (!couples.length) throw new Error('In diesem Event sind noch keine Pärchen eingetragen (set_couple).');
        const picked = toAll ? everyone : resolveMemberNames(members, names);
        units = couples.filter(c => c.some(u => picked.includes(u)));
        if (!units.length) throw new Error('Die genannten Leute sind in keinem Pärchen.');
      } else {
        units = (toAll ? everyone.filter(u => u !== me().id) : resolveMemberNames(members, names)).map(u => [u, '']);
      }
      const rec = await pb.collection('challenges').create({
        event: ev.id, fromUser: me().id, toUser: me().id, text: String(text).trim(), reward: Number(reward) || 3, penalty: 0,
        status: 'open', secret: false, isPhoto: !!photoProof, group: true, couples: wantCouples, allCouples: wantCouples && units.length === couples.length && toAll, participants: units.flat().filter(Boolean),
      });
      await Promise.all(units.map(([user, partner]) =>
        pb.collection('challenge_entries').create({ event: ev.id, challenge: rec.id, user, partner: partner || '', status: 'pending' })));
      return ok(`${wantCouples ? '💞' : '👥'} Challenge an ${units.map(u => u.filter(Boolean).map(x => nameOf(members, x)).join(' & ')).join(', ')}: "${rec.text}" (${rec.reward} Punkte)${photoProof ? '\n📸 Fotobeweis nötig.' : ''}`);
    }
    const target = resolveMemberNames(members, [to])[0];
    const rec = await pb.collection('challenges').create({
      event: ev.id, fromUser: me().id, toUser: target,
      text: String(text).trim(), reward: Number(reward) || 3, penalty: 0,
      status: secret ? 'open' : 'voting',
      secret: !!secret, isPhoto: !!photoProof,
    });
    return ok(
      `🎯 Challenge an ${nameOf(members, target)}: "${rec.text}"\n` +
      `${secret ? '🤫 Geheim — du entscheidest allein und zahlst die Punkte.' : '🗳️ Die Gruppe stimmt jetzt über faire Punkte ab.'}` +
      `${photoProof ? '\n📸 Fotobeweis nötig.' : ''}`
    );
  }));

  server.registerTool('set_couple', {
    title: 'Pärchen festlegen',
    description: 'Trägt zwei Leute in einem Event als Pärchen ein (für Pärchen-Challenges und Teams) oder löst es mit split=true auf.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      person: z.string().describe('Name der ersten Person'),
      partner: z.string().optional().describe('Name der zweiten Person'),
      split: z.boolean().optional().describe('true = Pärchen der ersten Person auflösen'),
    },
  }, handler(async ({ event, person, partner, split }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const a = resolveMemberNames(members, [person])[0];
    if (!split && !partner) throw new Error('Wer gehört dazu? partner angeben.');
    const b = split ? '' : resolveMemberNames(members, [partner])[0];
    const r = await pb.send('/api/couples/set', { method: 'POST', body: { eventId: ev.id, user: a, partner: b } });
    return ok(`Pärchen in "${ev.name}": ${r.couples.map(c => c.map(u => nameOf(members, u)).join(' & ')).join(', ') || 'keine'}`);
  }));

  // ---------- Wettkämpfe ----------
  server.registerTool('competition_list', {
    title: 'Wettkämpfe & Tabellen',
    description: 'Listet die Wettkämpfe eines Events (Beer Pong, Padel, Darts, …) mit Tabelle und den letzten Ergebnissen.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      competition: z.string().optional().describe('Nur diesen Wettkampf zeigen (Name)'),
    },
  }, handler(async ({ event, competition }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const { comps, matches } = await loadCompetitions(ev.id);
    if (!comps.length) return ok(`Noch keine Wettkämpfe in "${ev.name}". Mit competition_create anlegen.`);
    const list = competition ? [resolveCompetition(comps, competition)] : comps;
    return ok(list.map(c => {
      const ms = matches.filter(m => m.competition === c.id);
      const t = {};
      for (const m of ms) for (const uid of matchPlayers(m)) t[uid] = (t[uid] || 0) + matchPointsFor(uid, c, m);
      const table = Object.entries(t).sort((a, b) => b[1] - a[1])
        .map(([uid, p], i) => `   ${i + 1}. ${nameOf(members, uid)} — ${p} Pkt`).join('\n');
      const recent = ms.slice(0, 3).map(m => c.format === 'ranking'
        ? `   • ${(m.places || []).map((u, i) => `${i + 1}. ${nameOf(members, u)}`).join(', ')}`
        : `   • ${(m.sides || []).map((sd, i) => `${sd.map(u => nameOf(members, u)).join(' & ')}${Number(m.winner) === i ? ' 🏆' : ''}`).join(' vs ')}${Array.isArray(m.score) && m.score.length ? ` (${m.score.join(':')})` : ''}${Number(m.winner) === -1 ? ' — unentschieden' : ''}`
      ).join('\n');
      return `${c.emoji || '🏆'} ${c.name} — ${c.format === 'ranking' ? `Rangliste (${placePointsOf(c).join('/')} Pkt)` : `Duell (${Number(c.pointsWin) || 0} Pkt pro Sieg)`} · ${ms.length} Spiele\n` +
        (table ? `${table}\n` : '   (noch keine Ergebnisse)\n') +
        (recent ? `  Zuletzt:\n${recent}` : '');
    }).join('\n\n'));
  }));

  server.registerTool('competition_create', {
    title: 'Wettkampf anlegen',
    description: 'Legt einen Wettkampf an. format "duel" = Seite gegen Seite (1v1 oder Teams), Gewinner bekommen pointsWin. format "ranking" = alle werden platziert, Punkte nach placePoints.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      name: z.string().describe('z.B. "Beer Pong", "Darts"'),
      format: z.enum(['duel', 'ranking']).optional().describe('Default duel'),
      emoji: z.string().optional(),
      pointsWin: z.number().optional().describe('Punkte pro Sieg (duel, Default 3)'),
      placePoints: z.array(z.number()).optional().describe('Punkte für Platz 1, 2, 3 … (ranking, Default [5,3,1])'),
    },
  }, handler(async ({ event, name, format, emoji, pointsWin, placePoints }) => {
    const ev = await resolveEvent(event);
    const fmt = format || 'duel';
    const rec = await pb.collection('competitions').create({
      event: ev.id, name: String(name).trim(), emoji: emoji || '🏆', format: fmt,
      pointsWin: Math.max(0, Number(pointsWin ?? 3) || 0),
      placePoints: (placePoints && placePoints.length ? placePoints : [5, 3, 1]).map(n => Math.max(0, Number(n) || 0)).slice(0, 8),
      createdBy: me().id,
    });
    let note = '';
    if (!(ev.modules || []).includes('competitions')) {
      try { await pb.collection('events').update(ev.id, { modules: ['competitions', ...(ev.modules || [])] }); note = '\n(Modul Wettkämpfe wurde aktiviert.)'; }
      catch (_) { note = '\n⚠️ Modul Wettkämpfe ist im Event nicht aktiv — ein Host muss es einschalten.'; }
    }
    return ok(`✅ ${rec.emoji} ${rec.name} angelegt — ${fmt === 'ranking' ? `Rangliste, ${rec.placePoints.join('/')} Pkt` : `Duell, ${rec.pointsWin} Pkt pro Sieg`}.${note}`);
  }));

  server.registerTool('competition_record_result', {
    title: 'Ergebnis eintragen',
    description: 'Trägt ein Ergebnis ein. Duell: winners + losers (Namen; bei Unentschieden draw=true, dann sind winners/losers einfach die zwei Seiten), optional score [Gewinner, Verlierer]. Rangliste: places = Namen in Reihenfolge der Platzierung.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      competition: z.string().describe('Wettkampf-Name, z.B. "Beer Pong"'),
      winners: z.array(z.string()).optional().describe('Duell: Gewinner-Seite'),
      losers: z.array(z.string()).optional().describe('Duell: Verlierer-Seite'),
      draw: z.boolean().optional().describe('Duell: unentschieden'),
      score: z.array(z.number()).optional().describe('Duell: Spielstand [Gewinner, Verlierer], z.B. [10, 7]'),
      places: z.array(z.string()).optional().describe('Rangliste: Namen von Platz 1 abwärts'),
    },
  }, handler(async ({ event, competition, winners, losers, draw, score, places }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const { comps } = await loadCompetitions(ev.id);
    const c = resolveCompetition(comps, competition);
    const base = { competition: c.id, event: ev.id, createdBy: me().id };
    if (c.format === 'ranking') {
      if (!places || places.length < 2) return fail('Rangliste: mindestens zwei Namen in places angeben.');
      const ids = resolveMemberNames(members, places);
      await pb.collection('competition_matches').create({ ...base, places: ids, sides: [], winner: null, score: [] });
      const pp = placePointsOf(c);
      return ok(`${c.emoji || '🏆'} ${c.name}:\n` + ids.map((u, i) => `  ${i + 1}. ${nameOf(members, u)} +${Number(pp[i]) || 0}`).join('\n'));
    }
    if (!winners?.length || !losers?.length) return fail('Duell: winners und losers angeben.');
    const a = resolveMemberNames(members, winners);
    const b = resolveMemberNames(members, losers);
    if (a.some(u => b.includes(u))) return fail('Jemand steht auf beiden Seiten.');
    await pb.collection('competition_matches').create({
      ...base, sides: [a, b], winner: draw ? -1 : 0,
      score: Array.isArray(score) && score.length === 2 ? score.map(n => Number(n) || 0) : [], places: [],
    });
    const names = (ids) => ids.map(u => nameOf(members, u)).join(' & ');
    return ok(draw
      ? `${c.emoji || '🏆'} ${c.name}: ${names(a)} vs ${names(b)} — unentschieden.`
      : `${c.emoji || '🏆'} ${c.name}: ${names(a)} schlägt ${names(b)}${score?.length === 2 ? ` ${score.join(':')}` : ''} — je +${Number(c.pointsWin) || 0} Pkt.`);
  }));

  server.registerTool('competition_delete_result', {
    title: 'Ergebnis löschen',
    description: 'Löscht das zuletzt eingetragene Ergebnis eines Wettkampfs (z.B. bei Vertippern). Nur der Eintragende, der Ersteller des Wettkampfs oder ein Host darf das.',
    inputSchema: {
      event: z.string().describe('Event-Name oder -ID'),
      competition: z.string().describe('Wettkampf-Name'),
    },
  }, handler(async ({ event, competition }) => {
    const ev = await resolveEvent(event);
    const members = await eventMembers(ev.id);
    const { comps, matches } = await loadCompetitions(ev.id);
    const c = resolveCompetition(comps, competition);
    const last = matches.find(m => m.competition === c.id);
    if (!last) return fail(`${c.name} hat noch keine Ergebnisse.`);
    await pb.collection('competition_matches').delete(last.id);
    return ok(`🗑️ Letztes Ergebnis bei ${c.name} gelöscht (${matchPlayers(last).map(u => nameOf(members, u)).join(', ')}).`);
  }));

}
