import PocketBase from 'pocketbase';

const PB_URL = import.meta.env.VITE_PB_URL || 'http://localhost:8090';

export const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

// Recover from a wedged connection: on iOS the HTTP/2 connection the realtime
// SSE keeps open can come back dead after a suspend, so requests fail at the
// network level (status 0, no HTTP response) — and every action shows
// "something went wrong" until the app is killed. When we see such a failure,
// drop the realtime connection (frees the dead socket so the next request opens
// a fresh one) and let the app rebuild its subscriptions.
let _onRealtimeWedge = null;
export function onRealtimeWedge(fn) { _onRealtimeWedge = fn; }
let _lastWedgeReset = 0;
const _origSend = pb.send.bind(pb);
pb.send = async function (path, options) {
  try {
    return await _origSend(path, options);
  } catch (e) {
    if (e && e.status === 0 && !e.isAbort) {
      const now = Date.now();
      if (now - _lastWedgeReset > 3000) { // throttle resets
        _lastWedgeReset = now;
        try { pb.realtime.unsubscribe(); } catch (_) {}
        if (_onRealtimeWedge) { try { _onRealtimeWedge(); } catch (_) {} }
      }
    }
    throw e;
  }
};

export const isSiteAdmin = (u) => !!u && u.role === 'admin';
export const isHost = (u) => !!u && (u.role === 'admin' || u.role === 'host');
export const isEventCreator = (u, ev) => !!u && !!ev && ev.createdBy === u.id;
export const isEventHost = (u, ev) =>
  !!u && !!ev && Array.isArray(ev.hostUsers) && ev.hostUsers.includes(u.id);
// Event-admin: anyone allowed to change live event state (start/pause,
// modules, score games, kick). The original creator, anyone they
// promoted to event-host, and the site admin.
export const isEventAdmin = (u, ev) =>
  isSiteAdmin(u) || isEventCreator(u, ev) || isEventHost(u, ev);

// ---- Auth ----
export async function login(email, password) {
  return pb.collection('users').authWithPassword(email, password);
}

export async function register({ email, password, displayName, emoji }) {
  await pb.collection('users').create({
    email, password, passwordConfirm: password,
    displayName, emoji,
  });
  // Fire off the verification email.
  try { await pb.collection('users').requestVerification(email); } catch (_) {}
  // Auto sign-in so the app can show the combined onboarding gate (email +
  // approval, in parallel). Best-effort: if a stricter deployment still blocks
  // unverified logins, we just fall back to the manual "confirm then log in".
  try { await pb.collection('users').authWithPassword(email, password); } catch (_) {}
  return { needsVerification: true, email };
}

export function logout() { pb.authStore.clear(); }

export async function requestPasswordReset(email) {
  return pb.collection('users').requestPasswordReset(email);
}

// Confirm a password reset (token from the link in the reset mail, which we
// point at the app via ?reset=). Public — the token is the auth.
export async function confirmPasswordReset(token, password, passwordConfirm) {
  return pb.collection('users').confirmPasswordReset(token, password, passwordConfirm);
}

export async function requestVerification(email) {
  return pb.collection('users').requestVerification(email);
}

// Confirm an email-verification token (from the link in the verification mail,
// which we point at the app via ?verify=). Public — the token is the auth.
export async function confirmVerification(token) {
  return pb.collection('users').confirmVerification(token);
}

// Host broadcast: email every member of an event.
export async function broadcastEmail(eventId, subject, body) {
  const res = await fetch(`${PB_URL}/api/broadcast`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ eventId, subject, body }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`broadcast failed (${res.status}): ${t.slice(0, 200)}`);
  }
  return res.json();
}

// ---- Events ----
export async function listAllEvents() {
  return pb.collection('events').getFullList();
}

export async function getEvent(id) {
  return pb.collection('events').getOne(id);
}

export async function getEventByCode(code) {
  return pb.collection('events').getFirstListItem(`code="${code.trim().toUpperCase()}"`);
}

export async function createEvent({ name, date = '', endDate = '', modules = ['jeopardy', 'challenges', 'competitions'] }) {
  return pb.collection('events').create({
    name, date, endDate,
    modules,
    active: false,
    createdBy: pb.authStore.record.id,
  });
}

export async function updateEvent(id, patch) {
  return pb.collection('events').update(id, patch);
}

export async function deleteEvent(id) {
  return pb.collection('events').delete(id);
}

// ---- Memberships ----
export async function listMyMemberships() {
  if (!pb.authStore.record) return [];
  return pb.collection('event_members').getFullList({
    filter: `user="${pb.authStore.record.id}"`,
    expand: 'event',
  });
}

export async function listEventMembers(eventId) {
  return pb.collection('event_members').getFullList({
    filter: `event="${eventId}"`,
    expand: 'user',
  });
}

export async function joinByCode(code) {
  const event = await getEventByCode(code);
  const meId = pb.authStore.record?.id;
  if (!meId) throw new Error('Not authenticated');
  try {
    await pb.collection('event_members').create({ event: event.id, user: meId });
  } catch (e) {
    // 400 = unique index violation = already joined → ignore
    if (e?.status !== 400) throw e;
  }
  return event;
}

export async function leaveEvent(eventId, userId) {
  const meId = userId || pb.authStore.record?.id;
  const m = await pb.collection('event_members').getFirstListItem(`event="${eventId}" && user="${meId}"`);
  return pb.collection('event_members').delete(m.id);
}

export async function kickMember(memberRecordId) {
  return pb.collection('event_members').delete(memberRecordId);
}

// ---- Invites ----
// My pending invitations (newest first, with event + inviter expanded).
export async function listMyInvites() {
  const meId = pb.authStore.record?.id;
  if (!meId) return [];
  return pb.collection('invites').getFullList({
    filter: `invitedUser="${meId}" && status="pending"`,
    sort: '-created',
    expand: 'event,invitedBy',
  });
}
// Invites the host sent for an event (to show status).
export async function listEventInvites(eventId) {
  return pb.collection('invites').getFullList({ filter: `event="${eventId}"`, expand: 'invitedUser' });
}
// People the host has shared an event with (server-computed contact list).
export async function getInviteContacts(eventId) {
  const res = await fetch(`${PB_URL}/api/invite/contacts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ eventId }),
  });
  if (!res.ok) throw new Error(`contacts failed (${res.status})`);
  const data = await res.json();
  return Array.isArray(data.contacts) ? data.contacts : [];
}
export async function createInvite(eventId, userId) {
  return pb.collection('invites').create({ event: eventId, invitedUser: userId, invitedBy: pb.authStore.record.id, status: 'pending' });
}
export async function acceptInvite(invite) {
  const meId = pb.authStore.record?.id;
  try { await pb.collection('event_members').create({ event: invite.event, user: meId }); }
  catch (e) { if (e?.status !== 400) throw e; } // 400 = already a member
  await pb.collection('invites').update(invite.id, { status: 'accepted' });
  return invite.expand?.event || getEvent(invite.event);
}
export async function declineInvite(inviteId) {
  return pb.collection('invites').update(inviteId, { status: 'declined' });
}

// ---- Snapshot: everything for one event in a single request ----
// Same records the individual list calls would return (the backend checks each
// against its collection's listRule). Throws on an older backend / non-member,
// and the caller falls back to the individual requests.
export async function getEventSnapshot(eventId) {
  const res = await fetch(`${PB_URL}/api/boiz/snapshot?event=${encodeURIComponent(eventId)}`, {
    headers: { Authorization: pb.authStore.token },
  });
  if (!res.ok) { const err = new Error(`snapshot ${res.status}`); err.status = res.status; throw err; }
  const s = await res.json();
  const stats = {};
  for (const x of s.stats || []) stats[x.user] = { id: x.id, bonus: Number(x.bonus) || 0 };
  return { ...s, stats };
}

// ---- Stats ----
export async function loadEventStats(eventId) {
  const list = await pb.collection('stats').getFullList({ filter: `event="${eventId}"` });
  const map = {};
  for (const s of list) map[s.user] = { id: s.id, bonus: Number(s.bonus) || 0 };
  return map;
}

// Host sets a participant's manual bonus (signed). Allowed by the stats rule
// for event hosts / site admins.
export async function setStatsBonus(statsId, bonus) {
  return pb.collection('stats').update(statsId, { bonus: Number(bonus) || 0 });
}

export async function resetEventStats(eventId) {
  const all = await pb.collection('stats').getFullList({ filter: `event="${eventId}"` });
  await Promise.all(all.map(s => pb.collection('stats').update(s.id, { bonus: 0 })));
}

// ---- Users ----
export async function updateMyProfile(userId, patch) {
  return pb.collection('users').update(userId, patch);
}

export async function loadAllUsers() {
  return pb.collection('users').getFullList();
}

export async function setUserRole(userId, role) {
  return pb.collection('users').update(userId, { role });
}

export async function setUserApproved(userId, approved) {
  return pb.collection('users').update(userId, { approved });
}

// Manually verify a user's email (admin escape hatch — `verified` is a PB
// system field, so this goes through a backend route that uses $app.save()).
export async function setUserVerified(userId, verified) {
  const res = await fetch(`${PB_URL}/api/admin/set-verified`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ userId, verified }),
  });
  if (!res.ok) throw new Error(`set-verified failed (${res.status})`);
  return res.json();
}

export async function deleteUser(userId) {
  return pb.collection('users').delete(userId);
}

// ---- Wettkämpfe (generic competitions + their results) ----
export async function listCompetitions(eventId) {
  return pb.collection('competitions').getFullList({ filter: `event="${eventId}"`, sort: 'created' });
}
export async function createCompetition({ eventId, ...data }) {
  return pb.collection('competitions').create({ ...data, event: eventId, createdBy: pb.authStore.record.id });
}
export async function updateCompetition(id, patch) {
  return pb.collection('competitions').update(id, patch);
}
export async function deleteCompetition(id) {
  return pb.collection('competitions').delete(id);
}
export async function listMatches(eventId) {
  return pb.collection('competition_matches').getFullList({ filter: `event="${eventId}"`, sort: '-created' });
}
export async function createMatch({ competitionId, eventId, ...data }) {
  return pb.collection('competition_matches').create({
    ...data, competition: competitionId, event: eventId, createdBy: pb.authStore.record.id,
  });
}
export async function updateMatch(id, patch) {
  return pb.collection('competition_matches').update(id, patch);
}
export async function deleteMatch(id) {
  return pb.collection('competition_matches').delete(id);
}

// ---- Jeopardy ----
export async function getJeopardy(eventId) {
  try {
    return await pb.collection('jeopardy').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

// The category catalog (groups with { name, surprise }) from the server.
export async function getJeopardyCategories() {
  const res = await fetch(`${PB_URL}/api/jeopardy/categories`, { headers: { Authorization: pb.authStore.token } });
  if (!res.ok) throw new Error(`categories ${res.status}`);
  return (await res.json()).groups || [];
}

export async function updateJeopardy(id, patch) {
  return pb.collection('jeopardy').update(id, patch);
}

export async function ensureJeopardy(eventId) {
  const existing = await getJeopardy(eventId);
  if (existing) return existing;
  return pb.collection('jeopardy').create({
    event: eventId,
    categories: [],
    pointsPerPosition: [5, 3, 2, 1],
    participants: [],
    rounds: [],
  });
}

// Swap ONE question ("Frage taugt nicht"). The server takes an unseen
// question from the catalog when it has one (instant) and only generates
// otherwise. Returns { questions: [q] }.
export async function replaceJeopardyQuestion(eventId, { category, level, exclude = [], replaceCid = '' }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 150000);
  let res;
  try {
    res = await fetch(`${PB_URL}/api/jeopardy/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
      body: JSON.stringify({ eventId, category, level, exclude, replaceCid }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('Zeitüberschreitung — versuch es nochmal.');
    throw new Error('Verbindung abgebrochen — nochmal versuchen.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// Farbgedächtnis: my secret colour guess (HSB) for an open colour tile, and
// the host's reveal. The guess row is only readable by me.
async function jeoPost(path, body) {
  const res = await fetch(`${PB_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}
export const jeoColorGuess = (eventId, roundId, qi, c) => jeoPost('/api/jeopardy/color', { eventId, roundId, qi, h: c.h, s: c.s, b: c.b });
export const jeoColorReveal = (eventId, roundId, qi, step = 'reveal') => jeoPost('/api/jeopardy/color-reveal', { eventId, roundId, qi, step });
// What the others are dialing right now. The server only hands out rows once
// I have handed in myself (or don't play).
export const jeoColorLive = (eventId, roundId, qi, c) => jeoPost('/api/jeopardy/color-live', { eventId, roundId, qi, h: c.h, s: c.s, b: c.b });
export async function listJeoColorLive(qkey) {
  try { return await pb.collection('jeo_color_live').getFullList({ filter: pb.filter('qkey = {:k}', { k: qkey }), requestKey: null }); }
  catch { return []; }
}
export async function subscribeJeoColorLive(qkey, onRecord) {
  try {
    return await pb.collection('jeo_color_live').subscribe('*', (ev) => {
      if (ev.action !== 'delete' && ev.record?.qkey === qkey) onRecord(ev.record);
    }, { filter: pb.filter('qkey = {:k}', { k: qkey }) });
  } catch { return () => {}; }
}
export async function getMyJeoColorGuess(qkey) {
  try {
    return await pb.collection('jeo_color_guesses').getFirstListItem(pb.filter('qkey = {:k}', { k: qkey }), { requestKey: null });
  } catch {
    return null;
  }
}

// Farbgedächtnis pictures uploaded by hosts (general catalog). Files are
// protected: every fetch needs a fresh short-lived token.
export const listJeoColorImages = () => pb.collection('jeo_color_images').getFullList({ sort: '-created', expand: 'by', requestKey: null });
export async function addJeoColorImage(eventId, { name, hex, image, mask }) {
  const fd = new FormData();
  fd.append('name', name);
  fd.append('hex', hex);
  fd.append('event', eventId);
  fd.append('by', pb.authStore.record?.id || '');
  fd.append('image', image, 'bild.jpg');
  fd.append('mask', mask, 'maske.png');
  return pb.collection('jeo_color_images').create(fd);
}
export const deleteJeoColorImage = (id) => pb.collection('jeo_color_images').delete(id);
export async function jeoColorImageUrls(recId, files, thumb) {
  const token = await pb.files.getToken({ requestKey: null });
  return files.map(f => pb.files.getURL({ id: recId, collectionName: 'jeo_color_images' }, f, { token, ...(thumb ? { thumb } : {}) }));
}

// Start a round. Returns right away: { instant: true } when every category
// came from the question catalog (the round is already saved), otherwise
// { pending: true } — the server generates in the background and the
// progress shows up on jeopardy.gen via realtime.
export async function startJeopardyRound(eventId, { categories, aiCategories, flagQuestions = [], surprise = false, boards = 1, split = 0 }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(`${PB_URL}/api/jeopardy/start-round`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
      body: JSON.stringify({ eventId, categories, aiCategories, flagQuestions: JSON.stringify(flagQuestions), surprise, wait: false, boards, split }),
      signal: ctrl.signal,
    });
  } catch (_) {
    // Dropped (backgrounded / flaky network). The server may well have
    // started; jeopardy.gen will tell.
    return { pending: true, unsure: true };
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// ---- Kitty Split ----
export async function getKitty(eventId) {
  try {
    return await pb.collection('kitty').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

export async function updateKitty(id, patch) {
  return pb.collection('kitty').update(id, patch);
}

export async function ensureKitty(eventId) {
  const existing = await getKitty(eventId);
  if (existing) return existing;
  return pb.collection('kitty').create({ event: eventId, expenses: [] });
}

// ---- Schnelle Fragen (5 Schnelle, Tool-Modul) ----
export async function getSchnelleFragen(eventId) {
  try {
    return await pb.collection('schnelle_fragen').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

export async function updateSchnelleFragen(id, patch) {
  return pb.collection('schnelle_fragen').update(id, patch);
}

export async function ensureSchnelleFragen(eventId) {
  const existing = await getSchnelleFragen(eventId);
  if (existing) return existing;
  return pb.collection('schnelle_fragen').create({ event: eventId, currentIdx: 0, qIds: [] });
}

// ---- Gleich gedacht ----
export async function getGgGames(eventId) {
  try {
    return await pb.collection('gg_games').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

// Host actions (startGame, newRound, reveal, merge, …) — see gleich_gedacht.pb.js.
export async function ggAction(eventId, action, args = {}) {
  const res = await fetch(`${PB_URL}/api/gg/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ ...args, eventId, action }),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// The player's own answer for a round (only they can read it until the reveal).
export async function getMyGgAnswer(roundId) {
  const me = pb.authStore.record?.id;
  if (!me || !roundId) return null;
  try {
    return await pb.collection('gg_answers').getFirstListItem(pb.filter('round = {:r} && user = {:u}', { r: roundId, u: me }));
  } catch {
    return null;
  }
}

export async function saveGgAnswer(eventId, roundId, text, existingId) {
  if (existingId) return pb.collection('gg_answers').update(existingId, { text });
  return pb.collection('gg_answers').create({ event: eventId, round: roundId, user: pb.authStore.record?.id, text });
}

// ---- Stichwort ----
export async function getSwGames(eventId) {
  try {
    return await pb.collection('sw_games').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

// All moves (start, clue, guess, stop, skip, …) — see stichwort.pb.js.
export async function swAction(eventId, action, args = {}) {
  const res = await fetch(`${PB_URL}/api/sw/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ ...args, eventId, action }),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// The clue giver's 3 targets + trap for a turn (only they can read it).
export async function getMySwSecret(turnId) {
  if (!turnId) return null;
  try {
    return await pb.collection('sw_secrets').getFirstListItem(pb.filter('turn = {:t}', { t: turnId }));
  } catch {
    return null;
  }
}

// ---- Wortzirkus ----
export async function getWzGames(eventId) {
  try {
    return await pb.collection('wz_games').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

// All moves (start, pick, swap, go, result, tabu, …) — see wortzirkus.pb.js.
export async function wzAction(eventId, action, args = {}) {
  const res = await fetch(`${PB_URL}/api/wz/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ ...args, eventId, action }),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// The current term — only readable by whoever may see it.
export async function getMyWzCard(turnId) {
  if (!turnId) return null;
  try {
    return await pb.collection('wz_cards').getFirstListItem(pb.filter('turn = {:t}', { t: turnId }), { requestKey: null });
  } catch {
    return null;
  }
}

// Live drawing: append-only chunks, streamed via realtime.
export async function getWzStrokes(turnId) {
  try {
    return await pb.collection('wz_strokes').getFullList({ filter: pb.filter('turn = {:t}', { t: turnId }), sort: 'seq', requestKey: null });
  } catch {
    return [];
  }
}
export function addWzStroke(eventId, turnId, seq, data) {
  return pb.collection('wz_strokes').create({ event: eventId, turn: turnId, seq, data }, { requestKey: null });
}
export async function subscribeWzStrokes(turnId, onRecord) {
  try {
    return await pb.collection('wz_strokes').subscribe('*', (ev) => {
      if (ev.action === 'create' && ev.record?.turn === turnId) onRecord(ev.record);
    }, { filter: pb.filter('turn = {:t}', { t: turnId }) });
  } catch {
    return () => {};
  }
}

// ---- Schedule / Programm ----
export async function getSchedule(eventId) {
  try {
    return await pb.collection('schedule').getFirstListItem(`event="${eventId}"`);
  } catch {
    return null;
  }
}

export async function updateSchedule(id, patch) {
  return pb.collection('schedule').update(id, patch);
}

export async function ensureSchedule(eventId) {
  const existing = await getSchedule(eventId);
  if (existing) return existing;
  return pb.collection('schedule').create({ event: eventId, entries: [] });
}

// ---- Polls ----
export async function listPolls(eventId) {
  return pb.collection('polls').getFullList({ filter: `event="${eventId}"`, sort: '-created' });
}

export async function createPoll(data) {
  return pb.collection('polls').create(data);
}

export async function updatePoll(id, patch) {
  return pb.collection('polls').update(id, patch);
}

export async function deletePoll(id) {
  return pb.collection('polls').delete(id);
}

export async function listPollVotes(eventId) {
  // Dot-notation filter across the poll relation gets every vote for the event.
  return pb.collection('poll_votes').getFullList({ filter: `poll.event="${eventId}"` });
}

// ---- Web Push ----
// Real OS-level push notifications. iOS needs ≥16.4 AND the PWA installed to
// the Home Screen; permission must already be granted (we piggyback on the
// existing Notification permission flow). Idempotent — safe to call on every
// boot once permission is granted.
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function ensurePushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  if (!pb.authStore.isValid || Notification.permission !== 'granted') return false;
  try {
    const res = await fetch(`${PB_URL}/api/push/pubkey`);
    const { key } = await res.json();
    if (!key) return false; // server not configured for push yet

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
    }

    const json = sub.toJSON();
    const meId = pb.authStore.record.id;
    // Upsert by endpoint: the endpoint may already exist (re-login on the
    // same device, possibly under another account) — claim/update it then.
    try {
      const existing = await pb.collection('push_subs')
        .getFirstListItem(`endpoint = "${json.endpoint.replace(/"/g, '\\"')}"`);
      if (existing.user !== meId || JSON.stringify(existing.keys) !== JSON.stringify(json.keys)) {
        await pb.collection('push_subs').update(existing.id, { user: meId, keys: json.keys });
      }
    } catch {
      await pb.collection('push_subs').create({
        user: meId,
        endpoint: json.endpoint,
        keys: json.keys,
        ua: navigator.userAgent.slice(0, 280),
      });
    }
    return true;
  } catch (e) {
    console.warn('push subscribe failed', e);
    return false;
  }
}

// Phone photos are 3–8 MB; scaled to 1600 px they are ~300 KB, which makes the
// difference between seconds and minutes on a bad connection. Anything the
// browser can't decode is sent as it is.
export async function shrinkPhoto(file, max = 1600) {
  try {
    if (!file?.type?.startsWith('image/') || file.type === 'image/gif') return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 600000) { bmp.close?.(); return file; }
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close?.();
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], 'foto.jpg', { type: 'image/jpeg' }) : file;
  } catch (_) { return file; }
}

// ---- Challenges (peer dares for points) ----
export async function listChallenges(eventId) {
  return pb.collection('challenges').getFullList({ filter: `event="${eventId}"`, sort: '-created' });
}

export async function createChallenge({ eventId, toUser, text, reward, secret = false, isPhoto = false }) {
  return pb.collection('challenges').create({
    event: eventId,
    fromUser: pb.authStore.record.id,
    toUser,
    text,
    reward: Number(reward) || 0,
    penalty: 0,
    // Non-secret challenges go through group voting (points → judging); secret
    // ones stay a direct 1:1 dare the proposer resolves themselves.
    status: secret ? 'open' : 'voting',
    secret: !!secret,
    isPhoto: !!isPhoto,
  });
}

// Group challenge: ONE row carrying all `participants`, plus one entry per
// participant (their personal photo + verdict). The creator sets the reward;
// the host/creator resolves each participant ✓/✗. `participants` already
// includes the creator when they chose to take part.
// `couples` ([[a, b], …]) instead: one shared entry per couple; with
// `allCouples` the server also hands it to couples that are entered later.
export async function createGroupChallenge({ eventId, participants, couples, allCouples = false, text, reward, isPhoto = false }) {
  const me = pb.authStore.record.id;
  const pairs = Array.isArray(couples) && couples.length ? couples : null;
  const takers = Array.from(new Set((pairs ? pairs.flat() : participants || []).filter(Boolean)));
  const rec = await pb.collection('challenges').create({
    event: eventId,
    fromUser: me,
    toUser: me, // placeholder — group logic uses `participants`/entries, not toUser
    text,
    reward: Number(reward) || 0,
    penalty: 0,
    status: 'open',
    secret: false,
    isPhoto: !!isPhoto,
    group: true,
    participants: takers,
    couples: !!pairs,
    allCouples: !!pairs && !!allCouples,
  });
  await Promise.all((pairs || takers.map(uid => [uid, ''])).map(([user, partner]) =>
    pb.collection('challenge_entries').create({ event: eventId, challenge: rec.id, user, partner: partner || '', status: 'pending' })
  ));
  return rec;
}

// ---- Couples of an event (events.couples, written by the server only) ----
// partner '' splits the couple up. → the new list
export async function setCouple(eventId, user, partner) {
  const res = await fetch(`${PB_URL}/api/couples/set`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ eventId, user, partner: partner || '' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `couples failed (${res.status})`);
  return data.couples || [];
}

// ---- Challenge group votes (one row per challenge+voter+phase) ----
export async function listChallengeVotes(eventId) {
  return pb.collection('challenge_votes').getFullList({ filter: `event="${eventId}"` });
}
export async function castChallengeVote(challengeId, eventId, phase, value) {
  const meId = pb.authStore.record?.id;
  if (!meId) throw new Error('Not authenticated');
  const patch = phase === 'points' ? { points: Number(value) || 0 } : { verdict: value };
  try {
    const existing = await pb.collection('challenge_votes').getFirstListItem(`challenge="${challengeId}" && voter="${meId}" && phase="${phase}"`);
    return pb.collection('challenge_votes').update(existing.id, patch);
  } catch (_) {
    return pb.collection('challenge_votes').create({ challenge: challengeId, event: eventId, voter: meId, phase, ...patch });
  }
}

export async function updateChallenge(id, patch) {
  return pb.collection('challenges').update(id, patch);
}

export async function deleteChallenge(id) {
  return pb.collection('challenges').delete(id);
}

// ---- Group-challenge entries (one row per participant) ----
export async function listChallengeEntries(eventId) {
  return pb.collection('challenge_entries').getFullList({ filter: `event="${eventId}"` });
}
export async function updateChallengeEntry(id, patch) {
  return pb.collection('challenge_entries').update(id, patch);
}
// A participant uploads their own photo proof (multipart). The backend guard
// (challenges.pb.js) ensures a plain participant can only touch the photo field.
// With `claim` the upload also reports the entry as done.
export async function uploadChallengeEntryPhoto(entryId, file, claim = false) {
  const fd = new FormData();
  fd.append('photo', await shrinkPhoto(file));
  if (claim) fd.append('status', 'claimed');
  return pb.collection('challenge_entries').update(entryId, fd);
}
export function challengeEntryPhotoUrl(entry, thumb) {
  if (!entry?.photo) return '';
  try { return pb.files.getURL(entry, entry.photo, thumb ? { thumb } : {}); }
  catch { return ''; }
}

// ---- Chat ----
// Newest 400 messages of the event that I may see (group + my DMs), oldest
// first. The API rules do the filtering, so a DM never reaches a third person.
export async function listMessages(eventId) {
  const res = await pb.collection('messages').getList(1, 400, { filter: `event="${eventId}" && to=""`, sort: '-created' });
  return res.items.reverse();
}
// Direct messages belong to no event: one list for the whole app.
export async function listDms() {
  const meId = pb.authStore.record?.id;
  if (!meId) return [];
  const res = await pb.collection('messages').getList(1, 500, { filter: `to!="" && (to="${meId}" || sender="${meId}")`, sort: '-created', requestKey: null });
  return res.items.reverse();
}
export async function subscribeDms(onChange) {
  try { return await pb.collection('messages').subscribe('*', (ev) => { if (ev.record?.to) onChange(ev); }); }
  catch (_) { return () => {}; }
}
export async function sendMessage({ eventId = '', to = '', text = '', photo = null }) {
  const data = { event: to ? '' : eventId, sender: pb.authStore.record?.id, to: to || '', text };
  if (!photo) return pb.collection('messages').create(data, { requestKey: null });
  const fd = new FormData();
  for (const [k, v] of Object.entries(data)) fd.append(k, v);
  fd.append('photo', await shrinkPhoto(photo));
  return pb.collection('messages').create(fd, { requestKey: null });
}
// Chat photos are protected; one short-lived token serves all of them.
let fileToken = null;
export async function messagePhotoUrl(msg, thumb) {
  if (!fileToken || Date.now() - fileToken.at > 90000) fileToken = { at: Date.now(), p: pb.files.getToken({ requestKey: null }) };
  const token = await fileToken.p.catch((e) => { fileToken = null; throw e; });
  return pb.files.getURL({ id: msg.id, collectionName: 'messages' }, msg.photo, { token, ...(thumb ? { thumb } : {}) });
}
export const reactMessage = (id, emoji) => pb.send('/api/chat/react', { method: 'POST', body: { id, emoji }, requestKey: null });

// ---- Friends (independent of events) ----
// { users: {id: {…}}, friends, incoming, outgoing: [id], known: {id: {n, last}} }
export const getPeople = () => pb.send('/api/friends/people', { requestKey: null });
export const friendAction = (action, user) => pb.send('/api/friends/action', { method: 'POST', body: { action, user }, requestKey: null });
export async function subscribeFriends(onChange) {
  try { return await pb.collection('friends').subscribe('*', onChange); } catch (_) { return () => {}; }
}
export async function deleteMessage(id) {
  return pb.collection('messages').delete(id);
}

// ---- Inbox (the bell): one row per recipient, written by the backend ----
export async function listInbox() {
  const meId = pb.authStore.record?.id;
  if (!meId) return [];
  const res = await pb.collection('inbox').getList(1, 100, { filter: `user="${meId}"`, sort: '-created' });
  return res.items;
}
export async function markInboxRead(ids) {
  return Promise.all(ids.map(id => pb.collection('inbox').update(id, { read: true }).catch(() => null)));
}
export async function deleteInboxItem(id) {
  return pb.collection('inbox').delete(id);
}
export async function subscribeInbox(onChange) {
  const meId = pb.authStore.record?.id;
  if (!meId) return () => {};
  try {
    return await pb.collection('inbox').subscribe('*', (ev) => { if (ev.record?.user === meId) onChange(ev); });
  } catch (_) { return () => {}; }
}

// Host broadcast → push to all members + feed entry.
export async function sendAnnouncement(eventId, text) {
  const res = await fetch(`${PB_URL}/api/notify/announce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ eventId, text }),
  });
  if (!res.ok) throw new Error(`announce failed (${res.status})`);
  return res.json();
}

// Challenged player uploads the photo proof (multipart). The backend guard
// (challenges.pb.js) ensures the toUser can only touch the photo field.
export async function uploadChallengePhoto(challengeId, file) {
  const fd = new FormData();
  fd.append('photo', await shrinkPhoto(file));
  return pb.collection('challenges').update(challengeId, fd);
}
export function challengePhotoUrl(challenge, thumb) {
  if (!challenge?.photo) return '';
  try { return pb.files.getURL(challenge, challenge.photo, thumb ? { thumb } : {}); }
  catch { return ''; }
}

// Upsert the current user's vote for a poll (one row per poll+user).
export async function castVote(pollId, { optionId, text }) {
  const meId = pb.authStore.record?.id;
  if (!meId) throw new Error('Not authenticated');
  try {
    const existing = await pb.collection('poll_votes').getFirstListItem(`poll="${pollId}" && user="${meId}"`);
    return pb.collection('poll_votes').update(existing.id, { optionId: optionId || '', text: text || '' });
  } catch (_) {
    return pb.collection('poll_votes').create({ poll: pollId, user: meId, optionId: optionId || '', text: text || '' });
  }
}

// ---- Party games (one row per event and game, see party_lib.js) ----
// → { [kind]: row }
export async function getPartyGames(eventId) {
  const rows = await pb.collection('party_games').getFullList({ filter: pb.filter('event = {:e}', { e: eventId }), requestKey: null });
  return Object.fromEntries(rows.map(r => [r.kind, r]));
}

export async function partyAction(eventId, kind, action, args = {}) {
  const res = await fetch(`${PB_URL}/api/party/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: pb.authStore.token },
    body: JSON.stringify({ ...args, eventId, kind, action }),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text; try { msg = JSON.parse(text).message || text; } catch (_) {}
    throw new Error(String(msg).slice(0, 200));
  }
  return res.json();
}

// What only I may see for this key (number, word, vote …).
export async function getMyPartySecret(key) {
  if (!key) return null;
  try {
    return (await pb.collection('party_secrets').getFirstListItem(pb.filter('key = {:k}', { k: key }), { requestKey: null })).data;
  } catch {
    return null;
  }
}

// ---- Realtime ----
// onChange receives (collection, event) so the consumer can dispatch
// incremental updates instead of refetching everything.
export async function subscribeEvent(eventId, onChange) {
  const safe = (p) => p.catch(() => () => {});
  const wrap = (collection, predicate) => (ev) => {
    if (!predicate || predicate(ev)) onChange(collection, ev);
  };
  const unsubs = await Promise.all([
    safe(pb.collection('events').subscribe(eventId, wrap('events'))),
    safe(pb.collection('stats').subscribe('*', wrap('stats', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('event_members').subscribe('*', wrap('event_members', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('competitions').subscribe('*', wrap('competitions', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('competition_matches').subscribe('*', wrap('competition_matches', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('jeopardy').subscribe('*', wrap('jeopardy', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('kitty').subscribe('*', wrap('kitty', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('schnelle_fragen').subscribe('*', wrap('schnelle_fragen', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('gg_games').subscribe('*', wrap('gg_games', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('sw_games').subscribe('*', wrap('sw_games', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('wz_games').subscribe('*', wrap('wz_games', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('party_games').subscribe('*', wrap('party_games', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('schedule').subscribe('*', wrap('schedule', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('polls').subscribe('*', wrap('polls', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('challenges').subscribe('*', wrap('challenges', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('challenge_votes').subscribe('*', wrap('challenge_votes', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('challenge_entries').subscribe('*', wrap('challenge_entries', (ev) => ev.record?.event === eventId))),
    safe(pb.collection('messages').subscribe('*', wrap('messages', (ev) => ev.record?.event === eventId && !ev.record.to))),
    // poll_votes records only carry the poll id, not the event — forward all;
    // the consumer drops votes for polls it doesn't know.
    safe(pb.collection('poll_votes').subscribe('*', wrap('poll_votes'))),
    safe(pb.collection('users').subscribe('*', wrap('users'))),
  ]);
  return () => unsubs.forEach(fn => { try { fn(); } catch (_) {} });
}

export async function subscribeMyMemberships(onChange) {
  const meId = pb.authStore.record?.id;
  if (!meId) return () => {};
  try {
    return await pb.collection('event_members').subscribe('*', (ev) => {
      if (ev.record?.user === meId) onChange(ev);
    });
  } catch (_) { return () => {}; }
}

// New/changed invitations addressed to me (for the lobby's invite cards).
export async function subscribeMyInvites(onChange) {
  const meId = pb.authStore.record?.id;
  if (!meId) return () => {};
  try {
    return await pb.collection('invites').subscribe('*', (ev) => {
      if (ev.record?.invitedUser === meId) onChange(ev);
    });
  } catch (_) { return () => {}; }
}
