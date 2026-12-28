import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useId, useContext, createContext, Fragment } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Beer, Trophy, Users, Settings, Plus, Check, X,
  RotateCcw, Home, Utensils,
  ArrowLeft, LogOut, AlertTriangle, ShieldCheck,
  Mail, Lock, UserPlus, Shield, KeyRound, Play, Pause,
  Hourglass, Eye, EyeOff, Dice5, Trash2, Flag, Crown,
  ChevronRight, ChevronDown, ChevronLeft, Bell, BellOff, Target, Send, Pencil,
  Gamepad2, LayoutGrid, Ellipsis, MessageCircle, CheckCheck, Sparkles,
} from 'lucide-react';
import {
  pb, isSiteAdmin, isHost, isEventAdmin, isEventCreator, isEventHost,
  login, register, logout, requestPasswordReset, confirmPasswordReset, requestVerification, confirmVerification, broadcastEmail,
  listAllEvents, getEvent, getEventSnapshot, createEvent, updateEvent, deleteEvent,
  listMyMemberships, listEventMembers, joinByCode, leaveEvent, kickMember, updateMembership,
  listMyInvites, listEventInvites, getInviteContacts, createInvite, acceptInvite, declineInvite, subscribeMyInvites,
  loadEventStats, setStatsBonus, resetEventStats,
  updateMyProfile, setUserRole, setUserApproved, setUserVerified, deleteUser, loadAllUsers,
  getJeopardy, getJeopardyCategories, updateJeopardy, ensureJeopardy, replaceJeopardyQuestion, startJeopardyRound,
  jeoColorGuess, jeoColorReveal, getMyJeoColorGuess,
  listJeoColorImages, addJeoColorImage, deleteJeoColorImage, jeoColorImageUrls,
  listCompetitions, createCompetition, updateCompetition, deleteCompetition,
  listMatches, createMatch, updateMatch, deleteMatch,
  getKitty, updateKitty, ensureKitty,
  getSchnelleFragen, updateSchnelleFragen, ensureSchnelleFragen,
  getGgGames, ggAction, getMyGgAnswer, saveGgAnswer,
  getSwGames, swAction, getMySwSecret,
  getPartyGames, partyAction, getMyPartySecret,
  getWzGames, wzAction, getMyWzCard, getWzStrokes, addWzStroke, subscribeWzStrokes,
  getSchedule, updateSchedule, ensureSchedule,
  listPolls, createPoll, updatePoll, deletePoll, listPollVotes, castVote,
  listChallenges, createChallenge, createGroupChallenge, updateChallenge, deleteChallenge,
  listChallengeVotes, castChallengeVote, uploadChallengePhoto, challengePhotoUrl,
  listChallengeEntries, updateChallengeEntry, uploadChallengeEntryPhoto, challengeEntryPhotoUrl, setCouple,
  listMessages, sendMessage, deleteMessage, listInbox, markInboxRead, deleteInboxItem, subscribeInbox, sendAnnouncement,
  ensurePushSubscription,
  subscribeEvent, subscribeMyMemberships, onRealtimeWedge,
} from './api.js';
import { moduleById, GAME_MODULES } from './modules.js';
import { flagEmoji, isFlagsCategory, pickFlagRound } from './flagsBank.js';
import { hexToRgb, fillMasked, toLab, selectSimilar, brush, finishMask, dominantColor, isColorful } from './colorImage.js';
import { pickCompliment } from './compliments.js';
import { randomChallenge } from './challengeBank.js';
import './App.css';

// ---- Confirm singleton (no prop drilling) ----
// All components call appConfirm() directly; the root App wires up the setState.
let _confirmSetState = null;
function _initConfirm(fn) { _confirmSetState = fn; }
function appConfirm(msg, opts = {}) {
  if (!_confirmSetState) return Promise.resolve(false);
  return new Promise(resolve => {
    _confirmSetState({ msg, title: opts.title || 'Sicher?', destructive: opts.destructive !== false, okLabel: opts.okLabel, resolve });
  });
}

const EMOJI_AVATARS = [
  // Originals first so existing users keep their pick near the top
  '🦁','🐻','🐺','🦊','🐯','🦅','🦍','🐂','🐉','🦈','⚔️','🔥','💪','🍺','🎸','🏍️','⚡','💀','🍻','🐗','🐲','🥃','🎯','🤘',
  // More beasts
  '🐸','🦖','🦕','🦏','🐊','🦂','🐙','🦉','🦇','🐍','🐢','🦦','🦡','🐘','🦒','🦬','🐅','🦌','🐎','🦅',
  // Characters / party
  '👑','🛡️','🏆','🚀','🛸','👽','🤖','👾','🧙','🥷','🧛','🦸','🦹','🤠','🎃','🤡','👻','🌟','💥','🌈',
  // Vibes / genuss
  '🍷','🥂','🍾','🥁','🎮','🃏','🎲','🎺','🌶️','🧨',
];

// Avatar grid that collapses to a first row or two, with a "mehr/weniger"
// toggle so the long list doesn't dominate the form. Auto-expands if the
// current pick lives in the hidden tail.
const AVATAR_COLLAPSED = 18;
function EmojiAvatarPicker({ value, onPick }) {
  const [expanded, setExpanded] = useState(() => !EMOJI_AVATARS.slice(0, AVATAR_COLLAPSED).includes(value));
  const shown = expanded ? EMOJI_AVATARS : EMOJI_AVATARS.slice(0, AVATAR_COLLAPSED);
  return (
    <>
      <div className="ww-emoji-grid">
        {shown.map(e => (
          <button key={e} type="button" className={`ww-emoji-btn ${value === e ? 'sel' : ''}`} onClick={() => onPick(e)}>{e}</button>
        ))}
      </div>
      {EMOJI_AVATARS.length > AVATAR_COLLAPSED && (
        <button type="button" className="ww-text-btn" style={{ marginTop: 4 }} onClick={() => setExpanded(x => !x)}>
          {expanded ? '▲ Weniger' : `▼ Mehr Avatare (${EMOJI_AVATARS.length - AVATAR_COLLAPSED})`}
        </button>
      )}
    </>
  );
}

// Pickable icons for custom competition modules. Bias toward sport / game / bar themes.
const MODULE_ICONS = ['🎯','🎳','🎱','🏓','🏐','🏀','⚽','🎾','🏈','🥏','🥅','🏑','🏏','🏌️','🎮','🎲','🃏','🧠','🚣','🧗','🏇','🏎️','🛹','🚴','🏹','🪁','🥊','🥋','🍻','🍺','🥃','🔥'];

// Wettkämpfe (generic competitions: Beer Pong, Padel, Darts, Go-Kart …).
// A match is either a DUEL (sides of players, one side wins) or a RANKING
// (every player placed). Points come from the competition's settings.
const DEFAULT_PLACE_POINTS = [5, 3, 1];
const placePointsOf = (comp) => (Array.isArray(comp?.placePoints) && comp.placePoints.length ? comp.placePoints : DEFAULT_PLACE_POINTS);
const matchPointsFor = (userId, comp, m) => {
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
const matchPlayers = (m) => (m?.places?.length ? m.places : (m?.sides || []).flat());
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
// Farbgedächtnis tiles are always worth 300 (board 2: 600).
const JEO_COLOR_PTS = 300;
const qPoints = (q) => (q?.type === 'color' ? JEO_COLOR_PTS : levelPoints(q?.level)) * (q?.board === 2 ? 2 : 1);

const jeopardyTeams = (jeopardy) => (Array.isArray(jeopardy?.teams) ? jeopardy.teams : []);
const jeopardyTeamOf = (teams, uid) => { for (const t of (teams || [])) if ((t?.members || []).includes(uid)) return t.id; return null; };

// Per-tile raw scores: winner +pts, everyone else who tried −half. Colour
// tiles can have several winners (a tie; in team mode one per winning team).
const jeopardyRawScores = (round) => {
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
const jeoRoundTeams = (round, jeopardy) => (Array.isArray(round?.teams)
  ? round.teams.filter(t => t && t.id && Array.isArray(t.members) && t.members.length)
  : jeopardyTeams(jeopardy));

// Per-player round scores. In team mode every team member shares the team total.
const jeopardyRoundScores = (round, jeopardy) => {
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
const jeopardyRoundTeamScores = (round, teams) => {
  const raw = jeopardyRawScores(round);
  const ts = {};
  for (const t of teams) ts[t.id] = 0;
  for (const [uid, s] of Object.entries(raw)) { const t = jeopardyTeamOf(teams, uid); if (t) ts[t] = (ts[t] || 0) + s; }
  return ts;
};

// Place of one entry among { id: score } (0 = first). A tie shares the better
// place, like in every other game.
const placeIndexOf = (scores, id) => (id in scores
  ? Object.values(scores).filter(v => v > scores[id]).length : -1);

const computeJeopardyPoints = (userId, jeopardy) => {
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
const computeChallengePoints = (userId, challenges, entries = []) => {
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

const computeTotalPoints = (userId, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party) =>
  computeCompetitionPoints(userId, competitions, matches)
  + computeJeopardyPoints(userId, jeopardy)
  + ggPointsBreakdown(userId, gg).reduce((n, x) => n + x.pts, 0)
  + swPointsBreakdown(userId, sw).reduce((n, x) => n + x.pts, 0)
  + wzPointsBreakdown(userId, wz).reduce((n, x) => n + x.pts, 0)
  + partyPoints(userId, party)
  + computeChallengePoints(userId, challenges, challengeEntries)
  + (Number(s?.bonus) || 0); // manual host adjustment

// ============================================================
// Root
// ============================================================

export default function App() {
  const [booted, setBooted] = useState(false);
  // Bumping this tears down + rebuilds every realtime subscription. Used to
  // recover from a wedged HTTP/2 connection (iOS suspends the PWA → the shared
  // connection the SSE holds open comes back dead, failing every request).
  const [rtEpoch, setRtEpoch] = useState(0);
  const hiddenAtRef = useRef(0);
  const [me, setMe] = useState(pb.authStore.record);
  const [sessionExpired, setSessionExpired] = useState(false);
  // Email-verification token from the link in the verification mail (?verify=).
  const [verifyToken, setVerifyToken] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('verify') || null; } catch { return null; }
  });
  // Password-reset token from the link in the reset mail (?reset=).
  const [resetToken, setResetToken] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('reset') || null; } catch { return null; }
  });
  const [myMemberships, setMyMemberships] = useState([]);
  const [myInvites, setMyInvites] = useState([]);
  const [currentEventId, setCurrentEventId] = useState(null);
  const [currentEvent, setCurrentEvent] = useState(null);
  const eventRef = useRef(null);
  useEffect(() => { eventRef.current = currentEvent; }, [currentEvent]);
  const [eventMembers, setEventMembers] = useState([]);
  const [statsMap, setStatsMap] = useState({});
  const [jeopardy, setJeopardy] = useState(null);
  const jeopardyRef = useRef(null);
  useEffect(() => { jeopardyRef.current = jeopardy; }, [jeopardy]);
  // Timestamp of the last LOCAL jeopardy write. The poll backstop uses this to
  // avoid clobbering an optimistic move that hasn't round-tripped yet (which
  // made tiles flash open→closed).
  const jeopardyWriteRef = useRef(0);
  const [kitty, setKitty] = useState(null);
  const kittyRef = useRef(null);
  useEffect(() => { kittyRef.current = kitty; }, [kitty]);
  const [schnelleFragen, setSchnelleFragen] = useState(null);
  const [ggGames, setGgGames] = useState(null); // "Gleich gedacht" row (written only by hooks)
  const [swGames, setSwGames] = useState(null); // "Stichwort" row (written only by hooks)
  const [party, setParty] = useState({}); // party games by kind, { skala: row, … } (written only by hooks)
  const [wzGames, setWzGames] = useState(null); // "Wortzirkus" row (written only by hooks)
  const schnelleFragenRef = useRef(null);
  useEffect(() => { schnelleFragenRef.current = schnelleFragen; }, [schnelleFragen]);
  const [competitions, setCompetitions] = useState([]);
  const [matches, setMatches] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const scheduleRef = useRef(null);
  useEffect(() => { scheduleRef.current = schedule; }, [schedule]);
  const [polls, setPolls] = useState([]);
  const pollsRef = useRef([]);
  useEffect(() => { pollsRef.current = polls; }, [polls]);
  const [pollVotes, setPollVotes] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [challengeVotes, setChallengeVotes] = useState([]);
  const [challengeEntries, setChallengeEntries] = useState([]);
  const [messages, setMessages] = useState([]);
  const [inbox, setInbox] = useState([]);
  const inboxRef = useRef([]);
  useEffect(() => { inboxRef.current = inbox; }, [inbox]);
  const pendingReadUrlRef = useRef(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [inboxFresh, setInboxFresh] = useState(() => new Set()); // ids that were unread when the bell opened
  const [chatRead, setChatRead] = useState({}); // { convKey: ms } — last read per conversation (this device)
  const [allEvents, setAllEvents] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  // Event navigation, iOS style: a bottom tab plus one page stack per tab.
  // A stack entry is a route like { p: 'jeopardy' } or { p: 'thread', id }.
  // Opening something pushes onto the CURRENT tab's stack, so "back" always
  // returns to where you came from; each tab keeps its own stack.
  const [nav, setNav] = useState(NAV_INIT);
  const view = nav.tab;
  const navStack = nav.stacks[nav.tab] || [];
  const navTop = navStack[navStack.length - 1] || null;
  const curPage = navTop ? navTop.p : null; // page on screen, null = tab root
  const chatOpen = navTop?.p === 'thread' ? navTop.id : null;
  const navPush = useCallback((route) => setNav(n => ({ ...n, stacks: { ...n.stacks, [n.tab]: [...(n.stacks[n.tab] || []), route] } })), []);
  const navPop = useCallback(() => setNav(n => ({ ...n, stacks: { ...n.stacks, [n.tab]: (n.stacks[n.tab] || []).slice(0, -1) } })), []);
  const navReset = useCallback(() => setNav(NAV_INIT), []);
  const scrollMemo = useRef({}); // `${tab}:${pageKey}` → scrollTop, survives tab switches
  const [moduleSettingsOpen, setModuleSettingsOpen] = useState(null); // module id or null
  const [challengeJump, setChallengeJump] = useState(null); // challenge id from a challenge push
  const [detailUserId, setDetailUserId] = useState(null);
  const [authView, setAuthView] = useState('login');
  const [lobbyView, setLobbyView] = useState('list');
  const [toast, setToast] = useState(null);
  const [confirmDlg, setConfirmDlg] = useState(null);

  // Wire the confirm singleton to this component's state.
  useEffect(() => { _initConfirm(setConfirmDlg); return () => _initConfirm(null); }, []);

  const showToast = (msg) => {
    setToast({ msg, id: Date.now() });
    // Clear after animation completes (2.8s) + small buffer
    setTimeout(() => setToast(t => (t && Date.now() - t.id >= 2600) ? null : t), 3000);
  };

  const showEventNotification = useCallback(async (eventName, kind) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const icon = `${window.location.origin}${import.meta.env.BASE_URL}pwa-192x192.png`;
    const isStart = kind === 'start';
    const title = isStart ? 'Event gestartet! 🍻' : 'Event pausiert ⏸';
    const body = isStart
      ? `${eventName} ist jetzt aktiv — es geht los! 🎉`
      : `${eventName} wurde pausiert. Stand wird festgehalten.`;
    const opts = { body, icon, badge: icon, tag: `event-${kind}`, renotify: true };
    try {
      const sw = await navigator.serviceWorker?.ready;
      if (sw?.showNotification) { sw.showNotification(title, opts); return; }
    } catch { /* no sw */ }
    try { new Notification(title, opts); } catch { /* permission or unsupported */ }
  }, []);

  useEffect(() => pb.authStore.onChange(() => setMe(pb.authStore.record)), []);
  // On a network-level failure, the api layer drops the realtime connection;
  // rebuild all subscriptions so live updates resume on the fresh connection.
  useEffect(() => { onRealtimeWedge(() => setRtEpoch(e => e + 1)); }, []);

  // Web-Push: once logged in with notification permission granted, make sure
  // this device has a push subscription registered (idempotent).
  useEffect(() => {
    if (!me?.id) return;
    if ('Notification' in window && Notification.permission === 'granted') {
      ensurePushSubscription();
    }
  }, [me?.id]);

  // Deep links from push notifications: /?event=<id>&goto=challenges|jeopardy|kitty
  // Applied once on boot (cold launch via notification tap) and whenever the
  // already-running app gets a navigate message from the service worker.
  // Deep links (push, bell) land in the section's home tab with a fresh stack
  // — like tapping a notification in any iOS app.
  const openSection = useCallback((target, sub = null) => {
    let tab = 'start'; let stack = [];
    if (target === 'challenges') { tab = 'challenges'; if (sub) setChallengeJump(sub); }
    else if (target === 'chat') { tab = 'chat'; if (sub) stack = [{ p: 'thread', id: sub }]; }
    else if (target === 'games') { tab = 'games'; if (sub) stack = [{ p: sub }]; }
    else if (target === 'more') { tab = 'more'; if (sub) stack = [{ p: sub }]; }
    else if (GAME_PAGES.includes(target)) { tab = 'games'; stack = [{ p: target }]; }
    else if (MORE_PAGES.includes(target)) { tab = 'more'; stack = [{ p: target }]; }
    setNav({ tab, stacks: { ...NAV_INIT.stacks, [tab]: stack } });
  }, []);

  const applyDeepLink = useCallback((urlOrSearch) => {
    try {
      const params = typeof urlOrSearch === 'string'
        ? new URL(urlOrSearch, window.location.origin).searchParams
        : urlOrSearch;
      const goto = params.get('goto');
      const evId = params.get('event');
      // Event-less admin deep-link (e.g. new-signup push → user management).
      if (!evId) {
        if (goto === 'users') { setCurrentEventId(null); setLobbyView('users'); return true; }
        // Invitation link → land in the lobby list where the invite card shows.
        if (params.get('invite')) { setCurrentEventId(null); setLobbyView('list'); return true; }
        return false;
      }
      setCurrentEventId(evId);
      openSection(goto, goto === 'challenges' ? params.get('challenge') : goto === 'chat' ? params.get('chat') : null);
      // Arriving via a push counts as reading the matching bell entries.
      const path = `/?${params.toString()}`;
      const hit = inboxRef.current.filter(n => !n.read && n.url && n.url === path).map(n => n.id);
      if (hit.length) {
        setInbox(prev => prev.map(n => hit.includes(n.id) ? { ...n, read: true } : n));
        markInboxRead(hit);
      } else if (!inboxRef.current.length) pendingReadUrlRef.current = path;
      return true;
    } catch { return false; }
  }, []);

  useEffect(() => {
    if (!me?.id) return;
    // Cold launch: consume the deep link from the URL, then clean it up so a
    // reload doesn't re-apply it.
    if (applyDeepLink(new URLSearchParams(window.location.search))) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    const onMsg = (e) => {
      if (e.data?.type === 'push-navigate' && e.data.url) applyDeepLink(e.data.url);
    };
    navigator.serviceWorker?.addEventListener?.('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener?.('message', onMsg);
  }, [me?.id, applyDeepLink]);

  // An EXPIRED token leaves authStore.record in place while isValid flips to
  // false. The app then still looks signed in (me is set, so no login screen),
  // but every loader short-circuits on !isValid and returns nothing — the
  // lobby shows "Noch keine Events", which reads as "all my events are gone".
  // Sign out properly instead and say why.
  useEffect(() => {
    if (pb.authStore.record && !pb.authStore.isValid) {
      pb.authStore.clear();
      setSessionExpired(true);
    }
  }, []);

  // Refresh own auth record from server on boot so role changes made while
  // we were offline (e.g., admin promoted us to host) are picked up.
  useEffect(() => {
    if (pb.authStore.isValid) {
      pb.collection('users').authRefresh().catch((e) => {
        // Only sign out on a DEFINITIVE auth failure (token rejected / user
        // gone). A transient error — network blip, or the backend restarting
        // during a deploy — must NOT clear the session, or users get randomly
        // logged out whenever they open the app mid-deploy.
        if (e?.status === 401 || e?.status === 403) pb.authStore.clear();
      });
    }
  }, []);

  // Live subscription on own user record. When admin changes our role,
  // pull a fresh auth record so the UI flips to host/admin mode immediately.
  useEffect(() => {
    if (!me?.id) return;
    let unsub; let cancelled = false;
    pb.collection('users').subscribe(me.id, () => {
      pb.collection('users').authRefresh().catch(() => {});
    }).then(fn => { if (cancelled) { try { fn(); } catch (_) {} } else { unsub = fn; } }).catch(() => {});
    return () => { cancelled = true; if (unsub) { try { unsub(); } catch (_) {} } };
  }, [me?.id, rtEpoch]);

  const refreshMemberships = useCallback(async () => {
    if (!pb.authStore.isValid) { setMyMemberships([]); return; }
    try { setMyMemberships(await listMyMemberships()); }
    catch (e) { console.warn('refreshMemberships', e); }
  }, []);
  const refreshInvites = useCallback(async () => {
    if (!pb.authStore.isValid) { setMyInvites([]); return; }
    try { setMyInvites(await listMyInvites()); }
    catch (_) {}
  }, []);

  const refreshCurrentEvent = useCallback(async () => {
    if (!currentEventId) {
      setCurrentEvent(null); setEventMembers([]); setStatsMap({}); setJeopardy(null); setKitty(null); setSchnelleFragen(null); setGgGames(null); setSwGames(null); setCompetitions([]); setMatches([]); setSchedule(null); setPolls([]); setPollVotes([]); setChallenges([]); setChallengeVotes([]); setChallengeEntries([]); setMessages([]);
      return;
    }
    // Fast path: one request for the whole event.
    try {
      const snap = await getEventSnapshot(currentEventId);
      if (snap.event) { eventRef.current = snap.event; setCurrentEvent(snap.event); }
      setEventMembers(snap.members || []); setStatsMap(snap.stats || {});
      setJeopardy(snap.jeopardy || null); setKitty(snap.kitty || null); setSchnelleFragen(snap.schnelleFragen || null); setGgGames(snap.ggGames || null); setSwGames(snap.swGames || null); setWzGames(snap.wzGames || null);
      setParty(Object.fromEntries((snap.party || []).map(r => [r.kind, r])));
      setCompetitions(snap.competitions || []); setMatches(snap.matches || []);
      setSchedule(snap.schedule || null); setPolls(snap.polls || []); setPollVotes(snap.pollVotes || []);
      setChallenges(snap.challenges || []); setChallengeVotes(snap.challengeVotes || []); setChallengeEntries(snap.challengeEntries || []);
      setMessages(snap.messages || []);
      return;
    } catch (_) {
      // Older backend, not a member (site admin peeking), deleted event, or a
      // network blip → the individual requests below sort it out precisely.
    }
    // Fetch the event first. ONLY a genuinely missing event (404) kicks the
    // user back to the lobby — a transient failure of any sub-fetch must not.
    let ev;
    try {
      ev = await getEvent(currentEventId);
    } catch (e) {
      if (e?.status === 404) { setCurrentEventId(null); }
      else { console.warn('refreshCurrentEvent: getEvent failed (kept)', e); }
      return;
    }
    setCurrentEvent(ev);
    // Sub-fetches: each tolerates its own failure, never resets the event.
    const safe = (p, fallback) => p.catch(() => fallback);
    try {
      const [members, stats, je, kt, sf, comps, mts, sc, pl, pv, ch, cvotes, cents, msgs, ggr, swr, wzr, pgr] = await Promise.all([
        safe(listEventMembers(currentEventId), []),
        safe(loadEventStats(currentEventId), {}),
        safe(getJeopardy(currentEventId), null),
        safe(getKitty(currentEventId), null),
        safe(getSchnelleFragen(currentEventId), null),
        safe(listCompetitions(currentEventId), []),
        safe(listMatches(currentEventId), []),
        safe(getSchedule(currentEventId), null),
        safe(listPolls(currentEventId), []),
        safe(listPollVotes(currentEventId), []),
        safe(listChallenges(currentEventId), []),
        safe(listChallengeVotes(currentEventId), []),
        safe(listChallengeEntries(currentEventId), []),
        safe(listMessages(currentEventId), []),
        safe(getGgGames(currentEventId), null),
        safe(getSwGames(currentEventId), null),
        safe(getWzGames(currentEventId), null),
        safe(getPartyGames(currentEventId), {}),
      ]);
      setEventMembers(members); setStatsMap(stats);
      setJeopardy(je); setKitty(kt); setSchnelleFragen(sf); setCompetitions(comps); setMatches(mts);
      setSchedule(sc); setPolls(pl); setPollVotes(pv); setChallenges(ch); setChallengeVotes(cvotes); setChallengeEntries(cents);
      setMessages(msgs); setGgGames(ggr); setSwGames(swr); setWzGames(wzr); setParty(pgr);
    } catch (e) {
      console.warn('refreshCurrentEvent sub-fetch', e);
    }
  }, [currentEventId]);

  const refreshAllEvents = useCallback(async () => {
    if (!isSiteAdmin(me)) return;
    try { setAllEvents(await listAllEvents()); }
    catch (e) { console.warn('refreshAllEvents', e); }
  }, [me]);

  const refreshAllUsers = useCallback(async () => {
    if (!isSiteAdmin(me)) return;
    try { setAllUsers(await loadAllUsers()); }
    catch (e) { console.warn('refreshAllUsers', e); }
  }, [me]);

  useEffect(() => {
    (async () => { await refreshMemberships(); setBooted(true); })();
  }, [refreshMemberships, me?.id]);
  useEffect(() => { refreshInvites(); }, [refreshInvites, me?.id]);

  useEffect(() => {
    if (!me) return;
    let unsub; let cancelled = false;
    subscribeMyMemberships(() => refreshMemberships()).then(fn => { if (cancelled) { try { fn(); } catch (_) {} } else { unsub = fn; } });
    return () => { cancelled = true; if (unsub) { try { unsub(); } catch (_) {} } };
  }, [me, refreshMemberships, rtEpoch]);
  useEffect(() => {
    if (!me) return;
    let unsub; let cancelled = false;
    subscribeMyInvites(() => refreshInvites()).then(fn => { if (cancelled) { try { fn(); } catch (_) {} } else { unsub = fn; } });
    return () => { cancelled = true; if (unsub) { try { unsub(); } catch (_) {} } };
  }, [me, refreshInvites, rtEpoch]);

  useEffect(() => { refreshCurrentEvent(); }, [refreshCurrentEvent]);

  // Stable realtime handler — applies records incrementally, no refetch storm.
  const realtimeHandler = useCallback((collection, ev) => {
    const rec = ev.record;
    if (!rec) return;
    if (collection === 'events') {
      if (ev.action === 'delete') { setCurrentEventId(null); return; }
      const wasActive = eventRef.current?.active;
      setCurrentEvent(prev => {
        const next = prev ? { ...prev, ...rec } : rec;
        eventRef.current = next;
        return next;
      });
      const evName = rec.name || eventRef.current?.name || 'Event';
      if (!wasActive && rec.active) showEventNotification(evName, 'start');
      else if (wasActive && !rec.active) showEventNotification(evName, 'pause');
      return;
    }

    // Generic delta for list collections: apply the record in place instead of
    // refetching the whole list (that was a full round trip per vote/tap).
    // `keyOf` lets an arriving server record replace the optimistic `tmp-…`
    // row it belongs to (same poll+user, same challenge+voter+phase), instead
    // of showing the vote twice.
    const upsert = (setter, prepend = false, keyOf = null) => setter(prev0 => {
      if (ev.action === 'delete') return prev0.filter(x => x.id !== rec.id);
      const k = keyOf ? keyOf(rec) : null;
      const prev = k ? prev0.filter(x => !(String(x.id).startsWith('tmp-') && keyOf(x) === k)) : prev0;
      const idx = prev.findIndex(x => x.id === rec.id);
      if (idx === -1) return prepend ? [rec, ...prev] : [...prev, rec];
      const copy = [...prev]; copy[idx] = { ...copy[idx], ...rec }; return copy;
    });

    if (collection === 'stats') {
      if (ev.action === 'delete') {
        setStatsMap(m => { const c = { ...m }; delete c[rec.user]; return c; });
        return;
      }
      setStatsMap(m => ({ ...m, [rec.user]: { ...(m[rec.user] || {}), id: rec.id, bonus: Number(rec.bonus) || 0 } }));
      return;
    }

    if (collection === 'jeopardy') {
      setJeopardy(prev => {
        // Ignore out-of-order/stale events: never apply a record older than
        // what we already show (server `updated` is monotonic per record).
        // This stops a late echo from reverting a fresher state.
        if (prev && prev.updated && rec.updated && rec.updated < prev.updated) return prev;
        const next = prev ? { ...prev, ...rec } : rec;
        jeopardyRef.current = next;
        return next;
      });
      return;
    }

    if (collection === 'kitty') {
      setKitty(prev => {
        const next = prev ? { ...prev, ...rec } : rec;
        kittyRef.current = next;
        return next;
      });
      return;
    }

    if (collection === 'party_games') {
      setParty(prev => ({ ...prev, [rec.kind]: ev.action === 'delete' ? undefined : rec }));
      return;
    }

    if (collection === 'wz_games') {
      if (ev.action === 'delete') { setWzGames(null); return; }
      setWzGames(rec);
      return;
    }

    if (collection === 'sw_games') {
      if (ev.action === 'delete') { setSwGames(null); return; }
      setSwGames(rec);
      return;
    }

    if (collection === 'gg_games') {
      if (ev.action === 'delete') { setGgGames(null); return; }
      setGgGames(rec);
      return;
    }

    if (collection === 'schnelle_fragen') {
      setSchnelleFragen(prev => {
        const next = prev ? { ...prev, ...rec } : rec;
        schnelleFragenRef.current = next;
        return next;
      });
      return;
    }

    if (collection === 'schedule') {
      setSchedule(prev => {
        const next = prev ? { ...prev, ...rec } : rec;
        scheduleRef.current = next;
        return next;
      });
      return;
    }

    if (collection === 'competitions') { upsert(setCompetitions); return; }
    if (collection === 'competition_matches') { upsert(setMatches, true); return; }
    if (collection === 'polls') { upsert(setPolls, true); return; }
    if (collection === 'poll_votes') {
      // poll_votes aren't filtered by event server-side — ignore foreign polls.
      if (!pollsRef.current.some(p => p.id === rec.poll)) return;
      upsert(setPollVotes, false, v => `${v.poll}|${v.user}`); return;
    }
    if (collection === 'challenges') { upsert(setChallenges, true); return; }
    if (collection === 'challenge_votes') { upsert(setChallengeVotes, false, v => `${v.challenge}|${v.voter}|${v.phase}`); return; }
    if (collection === 'challenge_entries') { upsert(setChallengeEntries); return; }

    // Chat: an arriving message replaces its optimistic tmp- twin.
    if (collection === 'messages') { upsert(setMessages, false, m => `${m.sender}|${m.to || ''}|${m.text}`); return; }

    if (collection === 'event_members') {
      // Members need expand=user; refetch members list once (one HTTP call,
      // not the whole event payload).
      const eid = eventRef.current?.id;
      if (eid) listEventMembers(eid).then(setEventMembers).catch(() => {});
      return;
    }

    if (collection === 'users') {
      // Profile change: patch the embedded user in our members list.
      setEventMembers(prev => prev.map(m =>
        m.expand?.user?.id === rec.id ? { ...m, expand: { ...m.expand, user: { ...m.expand.user, ...rec } } } : m
      ));
      return;
    }
  }, [showEventNotification]);

  useEffect(() => {
    if (!currentEventId) return;
    let unsub; let cancelled = false;
    subscribeEvent(currentEventId, realtimeHandler).then(fn => { if (cancelled) { try { fn(); } catch (_) {} } else { unsub = fn; } });
    return () => { cancelled = true; if (unsub) { try { unsub(); } catch (_) {} } };
  }, [currentEventId, realtimeHandler, rtEpoch]);

  // Resilience: PocketBase's realtime (SSE) can silently die on mobile —
  // backgrounding the app, a network blip, or a flaky connection — and then a
  // tile someone else opened never arrives until the app is killed + reopened.
  // Two safety nets:
  //  (a) When the app returns to the foreground (or the network comes back),
  //      proactively refresh the auth token (prevents random sign-outs from an
  //      expired token) and re-pull the current event so any missed realtime
  //      events are caught up.
  //  (b) While a Jeopardy round is live, poll the jeopardy record every few
  //      seconds as a backstop so the board self-heals within seconds even if
  //      realtime is dead for one player.
  useEffect(() => {
    if (!me?.id) return;
    let last = 0;
    const onForeground = (ev) => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const isOnline = ev?.type === 'online';
      const now = Date.now();
      if (now - last < 1500) return; // debounce focus/visibility/online storms
      last = now;
      // Coming back after a real background: the HTTP/2 connection the realtime
      // SSE keeps open can return wedged (iOS suspend), failing EVERY request.
      // Drop the SSE so a fresh connection is opened, then rebuild subscriptions.
      const hiddenFor = hiddenAtRef.current ? now - hiddenAtRef.current : 0;
      const wasHidden = hiddenFor > 8000;
      const wasAway = hiddenFor > 2000 || isOnline;
      hiddenAtRef.current = 0;
      if (wasHidden) {
        try { pb.realtime.unsubscribe(); } catch (_) {}
        setRtEpoch(e => e + 1);
      }
      // Re-pull only when realtime could actually have missed something: after
      // the app was really in the background, or on a reconnect. A plain focus
      // (closing the photo picker, a share sheet, a notification banner) used
      // to refetch the whole event every time.
      if (!wasAway) return;
      if (pb.authStore.isValid) {
        pb.collection('users').authRefresh().catch(() => {});
      }
      if (eventRef.current?.id) refreshCurrentEvent();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenAtRef.current = Date.now(); return; }
      onForeground();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onForeground);
    window.addEventListener('online', onForeground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onForeground);
      window.removeEventListener('online', onForeground);
    };
  }, [me?.id, refreshCurrentEvent]);

  // (b) Jeopardy poll backstop — only runs while a round is unfinished.
  // Also while the server generates a round: jeopardy.gen carries the
  // progress, and the poll catches the round if realtime misses it.
  const jeopardyRoundLive = (() => {
    const rs = jeopardy?.rounds || [];
    const last = rs[rs.length - 1];
    return !!(last && !last.finishedAt) || jeopardy?.gen?.status === 'running';
  })();
  useEffect(() => {
    if (!currentEventId || !jeopardyRoundLive) return;
    // Backstop for when realtime (SSE) is slow/dropping. Apply the server copy
    // ONLY when it's strictly newer than what we already show (by the record's
    // monotonic `updated`). Optimistic local moves don't bump `updated`, so an
    // in-flight move is NEVER reverted by the poll (that was the "tile closes
    // again" / "Richtig does nothing" bug). Poll fast so others see moves
    // within ~2s even if realtime is dead.
    const id = setInterval(async () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      try {
        const fresh = await getJeopardy(currentEventId);
        if (!fresh) return;
        const cur = jeopardyRef.current;
        const curUpd = cur?.updated || '';
        if (!curUpd || (fresh.updated && fresh.updated > curUpd)) {
          jeopardyRef.current = fresh; setJeopardy(fresh);
        }
      } catch (_) {}
    }, 2000);
    return () => clearInterval(id);
  }, [currentEventId, jeopardyRoundLive]);

  // "Deine Runde ist da" for the host who started a background generation:
  // gen (with my id) disappears and a new round shows up.
  const jeoGenSeenRef = useRef(null); // last running job { id, by }
  useEffect(() => {
    const gen = jeopardy?.gen;
    if (gen?.status === 'running') { jeoGenSeenRef.current = { id: gen.id, by: gen.by }; return; }
    const prev = jeoGenSeenRef.current;
    if (!prev) return;
    jeoGenSeenRef.current = null;
    const landed = (jeopardy?.rounds || []).some(r => r.jobId === prev.id);
    if (landed && prev.by === me?.id) showToast('Die Runde ist da 🎤 Viel Spaß!');
  }, [jeopardy?.gen, jeopardy?.rounds, me?.id]);

  useEffect(() => { if (lobbyView === 'admin') refreshAllEvents(); }, [lobbyView, refreshAllEvents]);

  // Load global user list when admin opens the USER tab in the lobby
  useEffect(() => { if (lobbyView === 'users') refreshAllUsers(); }, [lobbyView, refreshAllUsers]);

  // Leave a game that a host just switched off.
  useEffect(() => {
    if (!currentEvent) return;
    const mods = currentEvent.modules || [];
    const gone = (r) => (GAME_PAGES.includes(r.p) || r.p === 'challenges') && !mods.includes(r.p);
    setNav(n => {
      if (!Object.values(n.stacks).some(st => st.some(gone))) return n;
      const stacks = {};
      for (const [k, st] of Object.entries(n.stacks)) { const i = st.findIndex(gone); stacks[k] = i < 0 ? st : st.slice(0, i); }
      return { tab: n.tab === 'challenges' && !mods.includes('challenges') ? 'start' : n.tab, stacks };
    });
  }, [currentEvent]);

  // ---- Unread / "something new" indicators ----------------------------
  // Per section: when something new happened there (ms), vs a per-device
  // "last seen" map in localStorage. Only real news counts — a new result,
  // a new challenge, a Jeopardy round starting or ending — and never your own
  // actions; a record merely being touched (`updated`) doesn't.
  const moduleActivity = useMemo(() => {
    const ms = (v) => { const t = Date.parse(String(v || '').replace(' ', 'T')); return Number.isFinite(t) ? t : 0; };
    const newest = (arr, field, isMine) => (Array.isArray(arr) ? arr : [])
      .reduce((m, x) => (x && !isMine(x) ? Math.max(m, ms(x[field])) : m), 0);
    const meId = me?.id;
    const rs = Array.isArray(jeopardy?.rounds) ? jeopardy.rounds : [];
    const last = rs[rs.length - 1];
    return {
      competitions: Math.max(newest(competitions, 'created', x => x.createdBy === meId), newest(matches, 'created', x => x.createdBy === meId)),
      jeopardy: last ? Math.max(ms(last.startedAt), ms(last.finishedAt)) : 0,
      challenges: Math.max(
        newest(challenges, 'updated', x => x.fromUser === meId),
        newest(challengeEntries, 'updated', x => x.user === meId || x.partner === meId),
      ),
      stichwort: (() => {
        const gs = Array.isArray(swGames?.games) ? swGames.games : [];
        const t = (gs[gs.length - 1]?.turns || []).slice(-1)[0];
        return t ? Math.max(ms(t.startedAt), ms(t.clue?.at), ms(t.endedAt)) : 0;
      })(),
      ...Object.fromEntries(PARTY_KINDS.map(k => [k, ms(partyInfo(party[k]).game?.startedAt)])),
      wortzirkus: (() => {
        const gs = Array.isArray(wzGames?.games) ? wzGames.games : [];
        const g = gs[gs.length - 1];
        return g && !g.finishedAt ? ms(g.startedAt) : 0;
      })(),
      gleich_gedacht: (() => {
        const gs = Array.isArray(ggGames?.games) ? ggGames.games : [];
        const rr = gs[gs.length - 1]?.rounds || [];
        const r = rr[rr.length - 1];
        return r ? Math.max(ms(r.startedAt), ms(r.revealedAt)) : 0;
      })(),
      schedule: ms(schedule?.updated),
      kitty: ms(kitty?.updated),
      polls: newest(polls, 'created', x => x.createdBy === meId),
    };
  }, [me?.id, competitions, matches, jeopardy, ggGames, swGames, wzGames, party, schedule, challenges, challengeEntries, kitty, polls]);
  const moduleActivityRef = useRef(moduleActivity);
  useEffect(() => { moduleActivityRef.current = moduleActivity; }, [moduleActivity]);

  // { key, map } so a switch to another event never shows the old event's map.
  // First visit of an event on this device: everything that already exists
  // counts as seen (`_since`), otherwise every game would light up at once.
  const seenKey = currentEventId && me?.id ? `boiz_seen2_${currentEventId}_${me.id}` : null;
  const [seenState, setSeenState] = useState({ key: null, map: {} });
  useEffect(() => {
    if (!seenKey) { setSeenState({ key: null, map: {} }); return; }
    let map = null;
    try { map = JSON.parse(localStorage.getItem(seenKey) || 'null'); } catch (_) {}
    if (!map || typeof map !== 'object') {
      map = { _since: Date.now() };
      try { localStorage.setItem(seenKey, JSON.stringify(map)); } catch (_) {}
    }
    setSeenState({ key: seenKey, map });
  }, [seenKey]);

  const markSeen = useCallback((id) => {
    if (!id || !seenKey) return;
    const activity = moduleActivityRef.current[id] || 0;
    setSeenState(prev => {
      if (prev.key !== seenKey) return prev;
      const seen = prev.map[id] || 0;
      if (seen && seen >= activity) return prev; // nothing new since the last look
      const map = { ...prev.map, [id]: Math.max(activity, Date.now()) };
      try { localStorage.setItem(seenKey, JSON.stringify(map)); } catch (_) {}
      return { key: seenKey, map };
    });
  }, [seenKey]);

  // ---- Inbox (bell): personal, across all events ----
  const refreshInbox = useCallback(async () => {
    if (!pb.authStore.isValid) { setInbox([]); return; }
    try {
      const items = await listInbox();
      // A push tapped on cold launch arrives before the inbox is loaded.
      const pending = pendingReadUrlRef.current;
      pendingReadUrlRef.current = null;
      const hit = pending ? items.filter(n => !n.read && n.url === pending).map(n => n.id) : [];
      setInbox(hit.length ? items.map(n => hit.includes(n.id) ? { ...n, read: true } : n) : items);
      if (hit.length) markInboxRead(hit);
    } catch (_) {}
  }, []);
  useEffect(() => { refreshInbox(); }, [refreshInbox, me?.id, rtEpoch]);
  useEffect(() => {
    if (!me?.id) return;
    let unsub; let cancelled = false;
    subscribeInbox((ev) => {
      const rec = ev.record;
      setInbox(prev => {
        if (ev.action === 'delete') return prev.filter(n => n.id !== rec.id);
        const i = prev.findIndex(n => n.id === rec.id);
        if (i === -1) return [rec, ...prev];
        const copy = [...prev]; copy[i] = { ...copy[i], ...rec }; return copy;
      });
    }).then(fn => { if (cancelled) { try { fn(); } catch (_) {} } else { unsub = fn; } });
    return () => { cancelled = true; if (unsub) { try { unsub(); } catch (_) {} } };
  }, [me?.id, rtEpoch]);
  const inboxUnread = inbox.reduce((n, x) => n + (x.read ? 0 : 1), 0);
  // Opening the bell clears the badge; what was new stays highlighted while
  // the sheet is open.
  const openNotifs = () => {
    const fresh = inbox.filter(n => !n.read).map(n => n.id);
    setInboxFresh(new Set(fresh));
    setNotifOpen(true);
    if (fresh.length) {
      setInbox(prev => prev.map(n => n.read ? n : { ...n, read: true }));
      markInboxRead(fresh);
    }
  };
  const onNotifClick = (n) => { setNotifOpen(false); if (n?.url) applyDeepLink(n.url); };
  const onNotifDelete = async (id) => {
    setInbox(prev => prev.filter(x => x.id !== id));
    try { await deleteInboxItem(id); } catch (_) {}
  };

  // ---- Chat: unread per conversation, remembered per device ----
  const chatReadKey = currentEventId && me?.id ? `boiz_chatread_${currentEventId}_${me.id}` : null;
  useEffect(() => {
    if (!chatReadKey) { setChatRead({}); return; }
    try { setChatRead(JSON.parse(localStorage.getItem(chatReadKey) || '{}') || {}); } catch { setChatRead({}); }
  }, [chatReadKey]);
  const markChatRead = useCallback((key, at) => {
    setChatRead(prev => {
      if ((prev[key] || 0) >= at) return prev;
      const next = { ...prev, [key]: at };
      try { if (chatReadKey) localStorage.setItem(chatReadKey, JSON.stringify(next)); } catch (_) {}
      return next;
    });
  }, [chatReadKey]);
  const chatUnreadBy = useMemo(() => {
    const out = {};
    if (!me?.id) return out;
    for (const m of messages) {
      if (m.sender === me.id) continue;
      const key = chatKeyOf(m, me.id);
      if (msgTime(m) > (chatRead[key] || 0)) out[key] = (out[key] || 0) + 1;
    }
    return out;
  }, [messages, chatRead, me?.id]);
  const chatUnread = Object.values(chatUnreadBy).reduce((a, b) => a + b, 0);
  // Reading a conversation keeps it read while new messages stream in.
  useEffect(() => {
    if (view !== 'chat' || !chatOpen || !me?.id) return;
    let last = 0;
    for (const m of messages) if (chatKeyOf(m, me.id) === chatOpen) last = Math.max(last, msgTime(m));
    if (last) markChatRead(chatOpen, last);
  }, [view, chatOpen, messages, me?.id, markChatRead]);

  // Home-screen icon badge (installed PWA, iOS 16.4+ / Chromium).
  useEffect(() => {
    const n = inboxUnread + chatUnread;
    try {
      if (n > 0) navigator.setAppBadge?.(n)?.catch?.(() => {});
      else navigator.clearAppBadge?.()?.catch?.(() => {});
    } catch (_) {}
  }, [inboxUnread, chatUnread]);

  const isUnread = useCallback((id) => {
    if (seenState.key !== seenKey) return false;
    const a = moduleActivity[id] || 0;
    const seen = Math.max(seenState.map[id] || 0, seenState.map._since || 0);
    return a > seen;
  }, [moduleActivity, seenState, seenKey]);

  // The tab/tool you're currently looking at counts as seen (and keeps being
  // marked seen as fresh activity streams in while you watch).
  const challengesOnScreen = curPage === 'challenges' || (view === 'challenges' && !curPage);
  useEffect(() => {
    if (curPage && curPage !== 'thread' && curPage !== 'challenges') markSeen(curPage);
    if (challengesOnScreen) markSeen('challenges');
  }, [curPage, challengesOnScreen, moduleActivity, markSeen]);

  // Roll-ups for the bottom nav (when you're NOT on that section). Only count
  // modules that are actually enabled (i.e. have a visible tab) — otherwise a
  // disabled module with leftover activity (e.g. an auto-created schedule row)
  // would flag Home forever, since there's no tab to open and clear it.
  const gameModuleIds = [
    ...GAME_MODULES.filter(m => (currentEvent?.modules || []).includes(m.id)).map(m => m.id),
  ];
  const gamesUnread = gameModuleIds.some(id => id !== 'challenges' && curPage !== id && isUnread(id));
  const challengesUnread = gameModuleIds.includes('challenges') && !challengesOnScreen && isUnread('challenges');
  const moreUnread = ['kitty', 'polls', 'schedule'].some(id => isUnread(id) && curPage !== id);

  // ---- Handlers ----
  const onLogin = async (email, password) => {
    // Transient failures (network blip, 5xx, a still-closing realtime socket
    // from a previous session) can make the first re-login attempt fail even
    // with correct credentials. Retry a couple of times with a short backoff;
    // only a genuine 400 (wrong credentials / not verified) fails fast.
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await login(email, password); showToast('Eingeloggt 🍻'); return; }
      catch (e) {
        lastErr = e;
        const status = e?.status || 0;
        if (status === 400 || status === 403) throw e; // credential/verify error — don't retry
        await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    throw lastErr;
  };
  const onRegister = async (data) => { await register(data); showToast('Fast fertig — bestätige deine E-Mail 📧'); };
  // Re-fetch the auth record so the onboarding gate flips to ✓ live when the
  // email gets confirmed or an admin approves (no manual reload).
  const refreshAuth = useCallback(async () => {
    try { await pb.collection('users').authRefresh(); } catch (_) {}
  }, []);
  const onLogout = () => {
    logout(); setCurrentEventId(null); setMyMemberships([]);
    navReset(); setLobbyView('list'); setAuthView('login');
    showToast('Tschüss 👋');
  };

  const onJoin = async (code) => {
    const ev = await joinByCode(code);
    await refreshMemberships();
    setCurrentEventId(ev.id); navReset(); setLobbyView('list');
    showToast(`In "${ev.name}" eingecheckt 🚪`);
  };
  const onAcceptInvite = async (invite) => {
    try {
      await acceptInvite(invite);
      setMyInvites(prev => prev.filter(i => i.id !== invite.id));
      await refreshMemberships();
      setCurrentEventId(invite.event); navReset(); setLobbyView('list');
      showToast('Beigetreten 🍻');
    } catch (e) { showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`); }
  };
  const onDeclineInvite = async (inviteId) => {
    setMyInvites(prev => prev.filter(i => i.id !== inviteId));
    try { await declineInvite(inviteId); } catch (_) {}
  };

  const onCreateEvent = async (data) => {
    const ev = await createEvent(data);
    await refreshMemberships();
    setCurrentEventId(ev.id); navReset(); setLobbyView('list');
    showToast(`Event "${ev.name}" erstellt — Code ${ev.code}`);
  };

  const onSaveEvent = async (patch, { quiet = false } = {}) => {
    const cur = eventRef.current;
    if (!cur) return;
    const nextEv = { ...cur, ...patch };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    try { await updateEvent(cur.id, patch); if (!quiet) showToast('Gespeichert ✓'); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onToggleActive = async () => {
    const cur = eventRef.current;
    if (!cur) return;
    const next = !cur.active;
    const nextEv = { ...cur, active: next };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    showToast(next ? 'Event aktiv ▶' : 'Event pausiert ⏸');
    try { await updateEvent(cur.id, { active: next }); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onToggleModule = async (id) => {
    const cur = eventRef.current;
    if (!cur) return;
    const mods = cur.modules || [];
    const nextMods = mods.includes(id) ? mods.filter(x => x !== id) : [...mods, id];
    const nextEv = { ...cur, modules: nextMods };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    try { await updateEvent(cur.id, { modules: nextMods }); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onResetCounters = async () => {
    if (!currentEvent) return;
    if (!await appConfirm('Alle Wettkampf-Ergebnisse und Bonuspunkte dieses Events löschen?', { title: 'Zurücksetzen?', okLabel: 'Zurücksetzen' })) return;
    try {
      const ids = matches.map(m => m.id);
      setMatches([]);
      setStatsMap(prev => {
        const next = {};
        for (const k of Object.keys(prev)) next[k] = { ...prev[k], bonus: 0 };
        return next;
      });
      await Promise.all([resetEventStats(currentEvent.id), ...ids.map(id => deleteMatch(id))]);
      showToast('Ergebnisse zurückgesetzt 🔄');
    } catch (e) {
      console.warn('reset', e);
      showToast('Zurücksetzen fehlgeschlagen 😬');
      refreshCurrentEvent();
    }
  };

  const onLeaveEvent = async () => {
    if (!currentEvent || !me) return;
    if (!await appConfirm(`"${currentEvent.name}" verlassen?`, { title: 'Event verlassen?' })) return;
    try {
      await leaveEvent(currentEvent.id);
      setCurrentEventId(null);
      await refreshMemberships();
      showToast('Event verlassen');
    } catch (e) { showToast('Konnte nicht verlassen'); }
  };

  const onSaveProfile = async (patch) => {
    await updateMyProfile(me.id, patch);
    showToast('Profil gespeichert ✓');
  };
  const onSaveNotifPrefs = async (prefs) => {
    try { await updateMyProfile(me.id, { notifPrefs: prefs }); }
    catch (_) { showToast('Konnte nicht speichern 😬'); }
  };

  // ---- Chat ----
  const onSendMessage = async (to, text) => {
    const tmp = { id: `tmp-${Date.now()}`, event: currentEventId, sender: me.id, to: to || '', text, created: new Date().toISOString() };
    setMessages(prev => [...prev, tmp]);
    try {
      const rec = await sendMessage({ eventId: currentEventId, to, text });
      setMessages(prev => {
        const rest = prev.filter(x => x.id !== tmp.id);
        return rest.some(x => x.id === rec.id) ? rest : [...rest, rec];
      });
    } catch (_) {
      setMessages(prev => prev.map(x => x.id === tmp.id ? { ...x, failed: true } : x));
      showToast('Nachricht nicht gesendet 😬');
    }
  };
  const onDeleteMessage = async (id) => {
    if (String(id).startsWith('tmp-')) { setMessages(prev => prev.filter(x => x.id !== id)); return; }
    const before = messages;
    setMessages(prev => prev.filter(x => x.id !== id));
    try { await deleteMessage(id); }
    catch (_) { setMessages(before); showToast('Konnte nicht löschen'); }
  };

  // ---- Polls ----
  const onPollCreate = async ({ question, options, allowText }) => {
    try {
      await createPoll({
        event: currentEventId, question, options,
        allowText: !!allowText, closed: false,
        createdBy: me.id,
      });
      showToast('Umfrage erstellt 📊');
    } catch (e) { showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`); }
  };
  const onPollUpdate = async (id, patch) => {
    setPolls(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p));
    try { await updatePoll(id, patch); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };
  const onPollDelete = async (id) => {
    if (!(await appConfirm('Umfrage wirklich löschen?'))) return;
    try { await deletePoll(id); setPolls(prev => prev.filter(p => p.id !== id)); showToast('Umfrage gelöscht'); }
    catch (e) { showToast('Fehler 😬'); }
  };
  const onVote = async (pollId, vote) => {
    // optimistic local upsert
    setPollVotes(prev => {
      const idx = prev.findIndex(v => v.poll === pollId && v.user === me.id);
      if (idx === -1) return [...prev, { id: `tmp-${pollId}`, poll: pollId, user: me.id, ...vote }];
      const copy = [...prev]; copy[idx] = { ...copy[idx], ...vote }; return copy;
    });
    try { await castVote(pollId, vote); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  // ---- Challenges (peer dares) ----
  // Single/random: `toUsers` is a 1-entry array → one normal 1:1 challenge.
  // Group: `group` + `participants` → ONE combined challenge row + one entry per
  // participant (each with their own photo + verdict, one push per person).
  const onChallengeCreate = async ({ toUsers, participants, couples, group = false, text, reward, secret = false, isPhoto = false }) => {
    try {
      if (couples?.length) {
        await createGroupChallenge({ eventId: currentEventId, couples, text, reward, isPhoto });
        showToast(`💞 Challenge an ${couples.length} Pärchen gestellt`);
        return;
      }
      if (group) {
        const takers = (participants || []).filter(Boolean);
        if (takers.length === 0) return;
        await createGroupChallenge({ eventId: currentEventId, participants: takers, text, reward, isPhoto });
        showToast(`👥 Gruppen-Challenge an ${takers.length} 🎯`);
        return;
      }
      const targets = (toUsers || []).filter(Boolean);
      if (targets.length === 0) return;
      await createChallenge({ eventId: currentEventId, toUser: targets[0], text, reward, secret, isPhoto });
      showToast(secret ? '🤫 Geheime Challenge gestellt' : 'Challenge gestellt 🎯');
    } catch (e) { showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`); }
  };
  const onChallengeResolve = async (id, patch) => {
    setChallenges(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
    try { await updateChallenge(id, patch); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };
  const onChallengeDelete = async (id) => {
    if (!(await appConfirm('Challenge wirklich löschen?'))) return;
    try { await deleteChallenge(id); setChallenges(prev => prev.filter(c => c.id !== id)); showToast('Challenge gelöscht'); }
    catch (e) { showToast('Fehler 😬'); }
  };
  const onChallengeVote = async (challengeId, phase, value) => {
    const meId = me.id;
    // Optimistic: reflect my vote immediately.
    setChallengeVotes(prev => {
      const idx = prev.findIndex(v => v.challenge === challengeId && v.voter === meId && v.phase === phase);
      const patch = phase === 'points' ? { points: Number(value) || 0 } : { verdict: value };
      if (idx === -1) return [...prev, { id: `tmp-${challengeId}-${phase}`, challenge: challengeId, event: currentEventId, voter: meId, phase, ...patch }];
      const copy = [...prev]; copy[idx] = { ...copy[idx], ...patch }; return copy;
    });
    try { await castChallengeVote(challengeId, currentEventId, phase, value); }
    catch (e) { showToast('Vote fehlgeschlagen 😬'); listChallengeVotes(currentEventId).then(setChallengeVotes).catch(() => {}); }
  };
  const onChallengePhoto = async (challengeId, file) => {
    try {
      const rec = await uploadChallengePhoto(challengeId, file);
      setChallenges(prev => prev.map(c => c.id === challengeId ? { ...c, photo: rec.photo } : c));
      showToast('Fotobeweis hochgeladen 📸');
    } catch (e) { showToast(`Upload fehlgeschlagen: ${e?.status || ''} ${e?.message || ''}`); }
  };
  // ---- Group-challenge entries (per participant) ----
  const onEntryResolve = async (id, patch) => {
    setChallengeEntries(prev => prev.map(en => en.id === id ? { ...en, ...patch } : en));
    try { await updateChallengeEntry(id, patch); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };
  // Uploading the proof reports the entry in the same step.
  const onEntryPhoto = async (entryId, file) => {
    try {
      const open = (challengeEntries.find(en => en.id === entryId)?.status || 'pending') === 'pending';
      const rec = await uploadChallengeEntryPhoto(entryId, file, open);
      setChallengeEntries(prev => prev.map(en => en.id === entryId ? { ...en, photo: rec.photo, status: rec.status } : en));
      showToast(open ? 'Foto ist da, Challenge gemeldet 📸' : 'Foto ausgetauscht 📸');
    } catch (e) { showToast(`Upload fehlgeschlagen: ${e?.status || ''} ${e?.message || ''}`); }
  };

  // ---- Couples ----
  const couples = useMemo(() => couplesOf(currentEvent, eventMembers), [currentEvent?.couples, eventMembers]);
  const onSetCouple = async (user, partner) => {
    try {
      const list = await setCouple(currentEventId, user, partner);
      if (eventRef.current) { const ev = { ...eventRef.current, couples: list }; eventRef.current = ev; setCurrentEvent(ev); }
      return true;
    } catch (e) { showToast(e?.message || 'Das hat nicht geklappt 😬'); return false; }
  };

  // ---- Host: manual point adjustment ----
  const onSetBonus = async (statsId, userId, bonus) => {
    if (!statsId) { showToast('Keine Stats-Zeile für diesen Spieler'); return; }
    setStatsMap(m => ({ ...m, [userId]: { ...(m[userId] || {}), bonus } }));
    try { await setStatsBonus(statsId, bonus); }
    catch (e) { showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`); refreshCurrentEvent(); }
  };

  // Event-specific wishes saved on my membership row for the current event.
  const onSaveMyWishes = async (patch) => {
    const mine = eventMembers.find(m => m.expand?.user?.id === me.id || m.user === me.id);
    if (!mine) { showToast('Mitgliedschaft nicht gefunden'); return; }
    // optimistic
    setEventMembers(prev => prev.map(m => m.id === mine.id ? { ...m, ...patch } : m));
    try { await updateMembership(mine.id, patch); showToast('Wünsche gespeichert ✓'); }
    catch (e) { showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onJeopardyPatch = async (patch) => {
    let cur = jeopardyRef.current;
    if (!cur) {
      // Lazy seed for events created before the migration backfill ran
      cur = await ensureJeopardy(currentEventId);
      jeopardyRef.current = cur; setJeopardy(cur);
    }
    const nextJ = { ...cur, ...patch };
    jeopardyWriteRef.current = Date.now(); // mark dirty so the poll backs off
    jeopardyRef.current = nextJ; setJeopardy(nextJ);
    try { await updateJeopardy(cur.id, patch); jeopardyWriteRef.current = Date.now(); }
    catch (e) { console.warn('jeopardy update', e); showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onJeopardyGenerate = async (categories, opts = {}) => {
    const surprise = !!opts.surprise;
    // Flag questions are built offline (the server has no flag bank) and sent
    // along; the slow AI generation + round creation + save happens server-side.
    const usedFlagCodes = [];
    for (const r of (jeopardyRef.current?.rounds || [])) {
      for (const q of (r.questions || [])) {
        if (q.type === 'flag' && q.flagCode) usedFlagCodes.push(q.flagCode);
      }
    }
    let flagQuestions = [];
    let aiCategories = [];
    if (!surprise) {
      const flagCats = categories.filter(isFlagsCategory);
      aiCategories = categories.filter(c => !isFlagsCategory(c) && !isJeoColorCat(c));
      for (const cat of flagCats) {
        for (const f of pickFlagRound(usedFlagCodes)) {
          usedFlagCodes.push(f.code);
          flagQuestions.push({ category: cat, level: f.level, flagCode: f.code, q: 'Welches Land zeigt diese Flagge?', a: f.name });
        }
      }
    }

    // The server answers right away: either the round is already there (all
    // categories came from the question catalog) or it generates in the
    // background — jeopardy.gen shows the progress on every device, so the
    // host can keep using the app or lock the phone.
    setModuleSettingsOpen(null);
    const curEv = eventRef.current;
    if (curEv && !curEv.active) { const nextEv = { ...curEv, active: true }; eventRef.current = nextEv; setCurrentEvent(nextEv); }
    try {
      const boards = opts.boards === 2 ? 2 : 1;
      const res = await startJeopardyRound(currentEventId, { categories, aiCategories, flagQuestions, surprise, boards, split: boards === 2 ? Number(opts.split) || 0 : 0 });
      if (res?.instant) showToast('Neue Runde ⚡ aus dem Fragen-Katalog');
      else showToast('Fragen werden im Hintergrund generiert ⏳');
      const fresh = await getJeopardy(currentEventId).catch(() => null);
      if (fresh) { jeopardyRef.current = fresh; setJeopardy(fresh); }
    } catch (e) {
      showToast(`Runde konnte nicht starten: ${e?.message?.slice?.(0, 90) || e}`);
    }
  };

  // Regenerate a single bad/wrong question on demand. Reuses the existing
  // generator for that one category and swaps the q/a in place (resetting the
  // attempt state) so play can continue with a fresh question.
  const onJeopardyRegenerate = async (ri, qi) => {
    const cur = jeopardyRef.current;
    const rounds = cur?.rounds || [];
    const q = rounds[ri]?.questions?.[qi];
    if (!q) return;
    // Answers on this round's board must not come back as the replacement.
    // (The server additionally skips everything from earlier rounds and
    // everything the players have seen before.)
    const usedFlagCodes = [];
    for (const r of rounds) {
      for (const qq of (r.questions || [])) if (qq.type === 'flag' && qq.flagCode) usedFlagCodes.push(qq.flagCode);
    }
    const boardAnswers = (rounds[ri]?.questions || []).filter(qq => qq.type !== 'flag' && qq.a).map(qq => qq.a);
    let patchFields;
    try {
      if (q.type === 'flag') {
        const pick = pickFlagRound(usedFlagCodes).find(f => f.level === q.level) || pickFlagRound(usedFlagCodes)[0];
        if (!pick) throw new Error('keine Flagge');
        patchFields = { type: 'flag', flagCode: pick.code, q: 'Welches Land zeigt diese Flagge?', a: pick.name };
      } else {
        const res = await replaceJeopardyQuestion(currentEventId, { category: q.category, level: q.level, exclude: boardAnswers, replaceCid: q.cid || '' });
        const chosen = (res.questions || [])[0];
        if (!chosen) throw new Error('keine Frage');
        patchFields = { q: String(chosen.q || ''), a: String(chosen.a || ''), cid: chosen.cid || '', type: undefined, flagCode: undefined };
      }
    } catch (e) {
      showToast(`Neu-Generieren fehlgeschlagen: ${e?.message?.slice?.(0, 60) || e}`);
      throw e;
    }
    // Swap the question, reset its attempt state, keep it open + same dran.
    // Count regenerations so the UI can cap them (2× per question).
    const latest = jeopardyRef.current?.rounds || rounds;
    const next = latest.map((r, i) => i !== ri ? r : {
      ...r,
      questions: r.questions.map((x, j) => j !== qi ? x : {
        ...x, ...patchFields,
        winnerUserId: null, revealed: false, resolved: false, triedUsers: [], typedAnswer: '',
        regenCount: (x.regenCount || 0) + 1,
      }),
    });
    await onJeopardyPatch({ rounds: next });
    showToast('Neue Frage 🔄');
  };

  const onKittyPatch = async (patch) => {
    let cur = kittyRef.current;
    if (!cur) {
      cur = await ensureKitty(currentEventId);
      kittyRef.current = cur; setKitty(cur);
    }
    const nextK = { ...cur, ...patch };
    kittyRef.current = nextK; setKitty(nextK);
    try { await updateKitty(cur.id, patch); }
    catch (e) { console.warn('kitty update', e); showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  const onSchnellePatch = async (patch) => {
    let cur = schnelleFragenRef.current;
    if (!cur) {
      cur = await ensureSchnelleFragen(currentEventId);
      schnelleFragenRef.current = cur; setSchnelleFragen(cur);
    }
    const nextS = { ...cur, ...patch };
    schnelleFragenRef.current = nextS; setSchnelleFragen(nextS);
    try { await updateSchnelleFragen(cur.id, patch); }
    catch (e) { console.warn('schnelle update', e); showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  // ---- Schedule / Programm ----
  const onSchedulePatch = async (patch) => {
    let cur = scheduleRef.current;
    if (!cur) {
      cur = await ensureSchedule(currentEventId);
      scheduleRef.current = cur; setSchedule(cur);
    }
    const next = { ...cur, ...patch };
    scheduleRef.current = next; setSchedule(next);
    try { await updateSchedule(cur.id, patch); }
    catch (e) { console.warn('schedule update', e); showToast('Fehler 😬'); refreshCurrentEvent(); }
  };

  // ---- Wettkämpfe ----
  const onCompetitionCreate = async (data) => {
    try {
      const rec = await createCompetition({ eventId: currentEventId, ...data });
      setCompetitions(prev => prev.some(c => c.id === rec.id) ? prev : [...prev, rec]);
      return rec;
    } catch (e) { showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`); return null; }
  };
  const onCompetitionPatch = async (id, patch) => {
    setCompetitions(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
    try { await updateCompetition(id, patch); }
    catch (e) { showToast('Speichern fehlgeschlagen 😬'); refreshCurrentEvent(); }
  };
  const onCompetitionDelete = async (id) => {
    const comp = competitions.find(c => c.id === id);
    if (!await appConfirm(`„${comp?.name || 'Wettkampf'}“ samt allen Ergebnissen löschen?`, { title: 'Wettkampf löschen?', okLabel: 'Löschen' })) return false;
    setCompetitions(prev => prev.filter(c => c.id !== id));
    setMatches(prev => prev.filter(m => m.competition !== id));
    try { await deleteCompetition(id); showToast('Wettkampf gelöscht'); return true; }
    catch (e) { showToast('Löschen fehlgeschlagen 😬'); refreshCurrentEvent(); return false; }
  };
  // Optimistic: the result shows instantly under a temp id and is swapped for
  // the server record when it lands (or rolled back on failure).
  const onMatchSave = async (compId, data, editId = null) => {
    if (editId) {
      setMatches(prev => prev.map(m => m.id === editId ? { ...m, ...data } : m));
      try { await updateMatch(editId, data); showToast('Ergebnis geändert ✓'); }
      catch (e) { showToast('Speichern fehlgeschlagen 😬'); refreshCurrentEvent(); }
      return;
    }
    const tmpId = `tmp-${Date.now()}`;
    setMatches(prev => [{ id: tmpId, competition: compId, event: currentEventId, createdBy: me.id, created: new Date().toISOString(), ...data }, ...prev]);
    try {
      const rec = await createMatch({ competitionId: compId, eventId: currentEventId, ...data });
      setMatches(prev => {
        const without = prev.filter(m => m.id !== tmpId && m.id !== rec.id);
        return [rec, ...without];
      });
      showToast('Ergebnis eingetragen ✓');
    } catch (e) {
      setMatches(prev => prev.filter(m => m.id !== tmpId));
      showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`);
    }
  };
  const onMatchDelete = async (id) => {
    if (!await appConfirm('Dieses Ergebnis löschen?', { title: 'Ergebnis löschen?', okLabel: 'Löschen' })) return;
    const before = matches;
    setMatches(prev => prev.filter(m => m.id !== id));
    try { await deleteMatch(id); }
    catch (e) { setMatches(before); showToast('Löschen fehlgeschlagen 😬'); }
  };

  // ---- Render ----
  if (!booted) return <BootScreen />;

  // Password-reset link landed here (?reset=…) — set a new password in-app.
  if (resetToken) {
    return (
      <div className="ww-app">
        <ResetPasswordScreen
          token={resetToken}
          onDone={() => { setResetToken(null); try { window.history.replaceState({}, '', window.location.pathname); } catch (_) {} }}
        />
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  // Email-verification link landed here (?verify=…) — confirm it in-app.
  if (verifyToken) {
    return (
      <div className="ww-app">
        <VerifyConfirmScreen
          token={verifyToken}
          loggedIn={!!me}
          onRefresh={refreshAuth}
          onDone={() => { setVerifyToken(null); try { window.history.replaceState({}, '', window.location.pathname); } catch (_) {} }}
        />
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  if (!me) {
    return (
      <div className="ww-app">
        <AuthScreen
          view={authView} setView={setAuthView}
          onLogin={async (...a) => { const r = await onLogin(...a); setSessionExpired(false); return r; }}
          onRegister={onRegister}
          sessionExpired={sessionExpired}
        />
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  if (!me.verified || (!me.approved && me.role !== 'admin')) {
    return (
      <div className="ww-app">
        <OnboardingGate me={me} onLogout={onLogout} onRefresh={refreshAuth} />
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  if (!currentEventId) {
    return (
      <div className="ww-app">
        <Lobby
          me={me} memberships={myMemberships} allEvents={allEvents} allUsers={allUsers}
          view={lobbyView} setView={setLobbyView}
          invites={myInvites} onAcceptInvite={onAcceptInvite} onDeclineInvite={onDeclineInvite}
          onPick={(id) => { setCurrentEventId(id); navReset(); }}
          onJoin={onJoin} onCreate={onCreateEvent} onLogout={onLogout}
          onSaveProfile={onSaveProfile}
          onRefreshAll={refreshAllEvents}
          onDeleteEvent={async (id) => {
            if (!await appConfirm('Event wirklich löschen?', { title: 'Event löschen?' })) return;
            try { await deleteEvent(id); await refreshAllEvents(); showToast('Event gelöscht'); }
            catch (e) { showToast(`Löschen fehlgeschlagen: ${e?.status || ''} ${e?.message || ''}`); }
          }}
          onToggleActiveAdmin={async (id, next) => {
            await updateEvent(id, { active: next }); await refreshAllEvents();
          }}
          onSetUserRole={async (id, role) => {
            // Optimistic: update the row immediately so the picker reflects the click
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, role } : u));
            try {
              await setUserRole(id, role);
              showToast(`Rolle: ${role.toUpperCase()}`);
              await refreshAllUsers();
            } catch (e) {
              const detail = e?.response?.data
                ? Object.entries(e.response.data).map(([k, v]) => `${k}: ${v.message}`).join(' / ')
                : (e?.response?.message || e?.message || 'unbekannt');
              showToast(`Fehler: ${e?.status || ''} ${detail}`);
              await refreshAllUsers();
            }
          }}
          onSetUserApproved={async (id, approved) => {
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, approved } : u));
            try {
              await setUserApproved(id, approved);
              showToast(approved ? 'User freigeschaltet ✓' : 'Freigabe entzogen');
              await refreshAllUsers();
            } catch (e) {
              showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`);
              await refreshAllUsers();
            }
          }}
          onSetUserVerified={async (id, verified) => {
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, verified } : u));
            try {
              await setUserVerified(id, verified);
              showToast(verified ? 'E-Mail manuell verifiziert ✓' : 'Verifizierung entzogen');
              await refreshAllUsers();
            } catch (e) {
              showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`);
              await refreshAllUsers();
            }
          }}
          onDeleteUser={async (id) => {
            if (!await appConfirm('User wirklich löschen? Gilt global, alle Events.', { title: 'User löschen?' })) return;
            try {
              await deleteUser(id);
              showToast('User gelöscht');
              await refreshAllUsers();
            } catch (e) {
              showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`);
              await refreshAllUsers();
            }
          }}
        />
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  if (!currentEvent) return <BootScreen />;

  const admin = isEventAdmin(me, currentEvent);
  const modules = currentEvent.modules || [];

  const notifPanel = notifOpen ? (
    <InboxPanel
      items={inbox}
      fresh={inboxFresh}
      usersById={Object.fromEntries(eventMembers.filter(m => m.expand?.user).map(m => [m.expand.user.id, m.expand.user]))}
      eventNames={Object.fromEntries(myMemberships.filter(m => m.expand?.event).map(m => [m.expand.event.id, m.expand.event.name]))}
      currentEventId={currentEventId}
      admin={admin}
      onClose={() => setNotifOpen(false)}
      onOpen={onNotifClick}
      onDelete={onNotifDelete}
    />
  ) : null;

  const exitEvent = () => { setSwitcherOpen(false); setCurrentEventId(null); navReset(); };
  const unreadByEvent = {};
  for (const n of inbox) if (!n.read && n.event) unreadByEvent[n.event] = (unreadByEvent[n.event] || 0) + 1;
  const otherEventsUnread = Object.entries(unreadByEvent).some(([id, n]) => id !== currentEventId && n > 0);
  const switcher = switcherOpen ? (
    <EventSwitcher
      me={me} memberships={myMemberships} currentId={currentEventId} unreadByEvent={unreadByEvent}
      onPick={(id) => { setSwitcherOpen(false); if (id !== currentEventId) { setCurrentEventId(id); navReset(); } }}
      onJoin={async (code) => { await onJoin(code); setSwitcherOpen(false); }}
      onCreate={async (data) => { await onCreateEvent(data); setSwitcherOpen(false); }}
      onOverview={exitEvent}
      onClose={() => setSwitcherOpen(false)}
    />
  ) : null;
  const topBarProps = {
    event: currentEvent, notifUnread: inboxUnread, onOpenNotifs: openNotifs,
    onOpenSwitcher: () => setSwitcherOpen(o => !o), switcherOpen, switcherDot: otherEventsUnread,
  };

  if (!currentEvent.active && !admin) {
    return (
      <div className="ww-app">
        <TopBar {...topBarProps} />
        {notifPanel}
        {switcher}
        <main className="ww-main">
          <WaitingScreen
            event={currentEvent} onLeave={onLeaveEvent}
            me={me} polls={polls} pollVotes={pollVotes} onVote={onVote}
            schedule={schedule} scheduleOn
          />
        </main>
        {toast && <Toast toast={toast} />}
        {confirmDlg && <ConfirmDialog {...confirmDlg} />}
      </div>
    );
  }

  const tabs = [
    { k: 'start', label: 'Start', icon: <Home size={23} /> },
    { k: 'games', label: 'Spiele', icon: <Gamepad2 size={23} />, dot: gamesUnread },
    ...(modules.includes('challenges') ? [{ k: 'challenges', label: 'Challenges', icon: <Target size={23} />, dot: challengesUnread }] : []),
    { k: 'chat', label: 'Chat', icon: <MessageCircle size={23} />, badge: view === 'chat' && !chatOpen ? 0 : chatUnread },
    { k: 'more', label: 'Mehr', icon: <LayoutGrid size={23} />, dot: moreUnread },
  ];
  // Tapping the active tab pops back to its root, or — already there — scrolls
  // to the top (iOS behaviour).
  const selectTab = (k) => {
    if (k !== view) { setNav(n => ({ ...n, tab: k })); return; }
    if (navStack.length) setNav(n => ({ ...n, stacks: { ...n.stacks, [k]: [] } }));
    else document.querySelector('.nv-layer.nv-top')?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // Opening something from a page pushes it onto the current tab's stack.
  const openPage = (p, jump = null) => {
    if (p === 'challenges' && jump) setChallengeJump(jump);
    navPush({ p });
  };

  const challengesBody = modules.includes('challenges') ? (
    <ChallengesView
      me={me} admin={admin} members={eventMembers} challenges={challenges} votes={challengeVotes} entries={challengeEntries}
      onCreate={onChallengeCreate} onResolve={onChallengeResolve} onDelete={onChallengeDelete} onVote={onChallengeVote} onPhoto={onChallengePhoto}
      onEntryResolve={onEntryResolve} onEntryPhoto={onEntryPhoto} onSetCouple={onSetCouple}
      jump={challengeJump} onJumpDone={() => setChallengeJump(null)}
    />
  ) : null;

  const pageTitle = (p) => {
    if (GAME_PAGES.includes(p)) { const m = moduleById(p); return m ? `${m.icon} ${m.name}` : ''; }
    if (p === 'challenges') return 'Challenges';
    return MORE_TITLES[p] || '';
  };

  // Content of a pushed page (its title lives in the top bar).
  const refreshParty = () => getPartyGames(currentEventId).then(setParty).catch(() => {});
  const renderPage = (p) => {
    if (p === 'challenges') return challengesBody;
    if (p === 'competitions') return (
      <CompetitionsView
        me={me} admin={admin} members={eventMembers}
        competitions={competitions} matches={matches}
        onCreate={onCompetitionCreate} onPatch={onCompetitionPatch} onDelete={onCompetitionDelete}
        onMatchSave={onMatchSave} onMatchDelete={onMatchDelete}
      />
    );
    if (p === 'jeopardy') return (
      <JeopardyView
        me={me} jeopardy={jeopardy} members={eventMembers} admin={admin} active={currentEvent.active}
        onPatch={onJeopardyPatch} onJeopardyRegenerate={onJeopardyRegenerate} onStartRound={onJeopardyGenerate}
        onOpenSettings={() => setModuleSettingsOpen('jeopardy')}
      />
    );
    if (p === 'schnelle_fragen') return <SchnelleFragenView state={schnelleFragen} onPatch={onSchnellePatch} />;
    if (p === 'skala') return (
      <SkalaView me={me} row={party.skala} members={eventMembers} admin={admin} event={currentEvent} toast={showToast} onRefresh={refreshParty} />
    );
    if (p === 'imposter') return (
      <ImposterView me={me} row={party.imposter} members={eventMembers} admin={admin} event={currentEvent} toast={showToast} onRefresh={refreshParty} />
    );
    if (p === 'wortzirkus') return (
      <WortzirkusView me={me} wz={wzGames} members={eventMembers} admin={admin} event={currentEvent} toast={showToast}
        onRefresh={() => getWzGames(currentEventId).then(r => { if (r) setWzGames(r); })} />
    );
    if (p === 'stichwort') return (
      <StichwortView me={me} sw={swGames} members={eventMembers} admin={admin} event={currentEvent} toast={showToast}
        onRefresh={() => getSwGames(currentEventId).then(r => { if (r) setSwGames(r); })} />
    );
    if (p === 'gleich_gedacht') return (
      <GleichGedachtView me={me} gg={ggGames} members={eventMembers} admin={admin} event={currentEvent} toast={showToast}
        onRefresh={() => getGgGames(currentEventId).then(r => { if (r) setGgGames(r); })} />
    );
    if (p === 'crew') return <CrewView members={eventMembers} statsMap={statsMap} event={currentEvent} competitions={competitions} matches={matches} jeopardy={jeopardy} gg={ggGames} sw={swGames} wz={wzGames} party={party} challenges={challenges} challengeEntries={challengeEntries} myId={me.id} onShowUserDetail={setDetailUserId} onSaveMyWishes={onSaveMyWishes} admin={admin} onSetCouple={onSetCouple} />;
    if (p === 'schedule') return <ScheduleView schedule={schedule} admin={admin} onPatch={onSchedulePatch} eventStart={currentEvent.date} eventEnd={currentEvent.endDate} />;
    if (p === 'kitty') return <KittyView me={me} kitty={kitty} members={eventMembers} admin={admin} onPatch={onKittyPatch} />;
    if (p === 'polls') return <PollsView me={me} admin={admin} members={eventMembers} polls={polls} pollVotes={pollVotes} onCreate={onPollCreate} onUpdate={onPollUpdate} onDelete={onPollDelete} onVote={onVote} />;
    if (p === 'team_split') return <TeamSplitView event={currentEvent} members={eventMembers} admin={admin} onSaveEvent={onSaveEvent} />;
    if (p === 'chessclock') return <ChessClockView />;
    if (p === 'invite') return <InviteView event={currentEvent} admin={admin} />;
    if (p === 'profile') return <ProfileView me={me} onSave={onSaveProfile} onSavePrefs={onSaveNotifPrefs} onLogout={onLogout} />;
    if (p === 'settings') return admin
      ? <EventSettingsView
          event={currentEvent} me={me} members={eventMembers}
          onSave={onSaveEvent} onToggleActive={onToggleActive}
          onToggleModule={onToggleModule}
          onResetCounters={onResetCounters}
          onDeleteEvent={async () => {
            if (!await appConfirm('Event endgültig löschen?', { title: 'Event löschen?' })) return;
            const id = currentEvent.id;
            // Leave the settings page first so a stale currentEvent can't
            // crash it mid-delete.
            navReset();
            try {
              await deleteEvent(id);
              setCurrentEventId(null);
              await refreshMemberships();
              showToast('Event gelöscht');
            } catch (e) {
              showToast(`Löschen fehlgeschlagen: ${e?.status || ''} ${e?.message || ''}`);
            }
          }}
          onKickMember={async (memberId) => {
            if (!await appConfirm('User wirklich aus diesem Event entfernen?', { title: 'Aus Event entfernen?' })) return;
            try { await kickMember(memberId); showToast('Aus Event entfernt'); }
            catch (e) { showToast('Konnte nicht entfernen 😬'); }
          }}
          onToggleEventHost={async (userId, makeHost) => {
            const cur = Array.isArray(currentEvent.hostUsers) ? currentEvent.hostUsers : [];
            const next = makeHost
              ? [...new Set([...cur, userId])]
              : cur.filter(id => id !== userId);
            const nextEv = { ...currentEvent, hostUsers: next };
            eventRef.current = nextEv; setCurrentEvent(nextEv);
            try {
              await updateEvent(currentEvent.id, { hostUsers: next });
              showToast(makeHost ? 'Zum Event-Host gemacht 👑' : 'Event-Host-Rolle entzogen');
            } catch (e) {
              showToast(`Fehler: ${e?.status || ''} ${e?.message || ''}`);
              refreshCurrentEvent();
            }
          }}
        />
      : <NotAllowed onBack={navPop} />;
    return null;
  };

  // Root page of each tab (with its own large title).
  const renderRoot = (t) => {
    if (t === 'games') return (
      <GamesView
        admin={admin} modules={modules} onOpen={openPage} onToggleModule={onToggleModule} isUnread={isUnread}
        competitions={competitions} matches={matches} jeopardy={jeopardy} gg={ggGames} sw={swGames} wz={wzGames} party={party} challenges={challenges}
      />
    );
    if (t === 'challenges') return (
      <div className="ab-page">
        <PageHeader title="Challenges" />
        {challengesBody}
      </div>
    );
    if (t === 'chat') return (
      <ChatView
        me={me} event={currentEvent} members={eventMembers} messages={messages}
        unreadBy={chatUnreadBy} open={chatOpen} onOpen={(k) => navPush({ p: 'thread', id: k })} onBack={navPop}
        onSend={onSendMessage} onDelete={onDeleteMessage}
      />
    );
    if (t === 'more') return (
      <MoreView me={me} admin={admin} members={eventMembers} onOpen={openPage}
        isUnread={isUnread} onSwitchEvent={() => setSwitcherOpen(true)} onLogout={onLogout} />
    );
    return (
      <StartView
        me={me} event={currentEvent} members={eventMembers} statsMap={statsMap}
        competitions={competitions} matches={matches} jeopardy={jeopardy} gg={ggGames} sw={swGames} wz={wzGames} party={party}
        challenges={challenges} challengeVotes={challengeVotes} challengeEntries={challengeEntries}
        kitty={kitty} polls={polls} pollVotes={pollVotes} schedule={schedule} modules={modules}
        onGo={openPage} onShowUserDetail={setDetailUserId}
      />
    );
  };

  // The chat thread is a full-screen layer of its own (it follows the
  // keyboard), so it isn't one of the stack's pages.
  const stackPages = navStack.filter(r => r.p !== 'thread');
  const pages = [
    { key: 'root', title: TAB_TITLES[view], node: renderRoot(view) },
    ...stackPages.map((r, i) => ({ key: `${i}:${r.p}`, title: pageTitle(r.p), node: <div className="ab-page pushed">{renderPage(r.p)}</div> })),
  ];
  const topPage = pages[pages.length - 1];
  const prevPage = pages.length > 1 ? pages[pages.length - 2] : null;

  return (
    <CouplesContext.Provider value={couples}>
    <div className="ww-app">
      <TopBar {...topBarProps} back={prevPage?.title} title={topPage.title} onBack={navPop} />
      {notifPanel}
      {switcher}
      <NavStack key={view} pages={pages} onPop={navPop} scrollMemo={scrollMemo} memoPrefix={`${view}:`} />
      {moduleSettingsOpen === 'jeopardy' && admin && (
        <ModuleSettingsDrawer title="🎤 Jeopardy — Einstellungen" onClose={() => setModuleSettingsOpen(null)}>
          <JeopardyLiveSettings jeopardy={jeopardy} members={eventMembers} onPatch={onJeopardyPatch} onGenerate={onJeopardyGenerate} />
        </ModuleSettingsDrawer>
      )}
      <TabBar view={view} onSelect={selectTab} tabs={tabs} />
      {detailUserId && (
        <UserDetailDrawer
          user={(eventMembers.find(m => m.expand?.user?.id === detailUserId) || {}).expand?.user}
          membership={eventMembers.find(m => m.expand?.user?.id === detailUserId)}
          stats={statsMap[detailUserId]}
          competitions={competitions} matches={matches}
          jeopardy={jeopardy}
          gg={ggGames} sw={swGames} wz={wzGames} party={party}
          challenges={challenges}
          challengeEntries={challengeEntries}
          isMe={detailUserId === me.id}
          admin={admin}
          onSetBonus={onSetBonus}
          onClose={() => setDetailUserId(null)}
        />
      )}
      {toast && <Toast toast={toast} />}
      {confirmDlg && <ConfirmDialog {...confirmDlg} />}
    </div>
    </CouplesContext.Provider>
  );
}

function BootScreen() {
  return (
    <div className="ww-boot">
      <div className="ww-boot-inner">
        <div className="ww-boot-emoji">🍺</div>
        <div className="ww-boot-text">LOADING</div>
      </div>
    </div>
  );
}

// Combined onboarding gate: email confirmation AND admin approval shown side
// by side, both required, both fulfillable in parallel. Polls the auth record
// so each flips to ✓ live.
function OnboardingGate({ me, onLogout, onRefresh }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const needsEmail = !me.verified;
  const needsApproval = !me.approved && me.role !== 'admin';

  useEffect(() => {
    const t = setInterval(() => { onRefresh?.(); }, 4000);
    const onFocus = () => onRefresh?.();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [onRefresh]);

  const resend = async () => {
    setBusy(true); setMsg('');
    try { await requestVerification(me.email); setMsg('✓ Bestätigungs-Mail erneut verschickt — schau auch im Spam-Ordner.'); }
    catch (_) { setMsg('Konnte Mail gerade nicht senden — versuch es gleich nochmal.'); }
    finally { setBusy(false); }
  };

  const Step = ({ done, icon, head, children }) => (
    <div className={`ww-onb-step ${done ? 'done' : 'pending'}`}>
      <span className="ww-onb-state">{done ? '✅' : '⏳'}</span>
      <div className="ww-onb-body">
        <div className="ww-onb-head">{icon} {head}</div>
        <div className="ww-onb-sub">{children}</div>
      </div>
    </div>
  );

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        <div className="ww-pending-emoji">🎉</div>
        <h2 className="ww-pending-title">Fast geschafft, {me.displayName || 'Boi'}!</h2>
        <p className="ww-pending-text">Zwei Dinge fehlen noch — beides läuft parallel:</p>

        <div className="ww-onb-steps">
          <Step done={!needsEmail} icon="📧" head="E-Mail bestätigen">
            {needsEmail ? <>Link an <b>{me.email}</b> — klick ihn an.</> : 'Bestätigt.'}
          </Step>
          <Step done={!needsApproval} icon="🛡️" head="Admin-Freigabe">
            {needsApproval ? 'Ein Admin muss dich noch freischalten.' : 'Freigegeben.'}
          </Step>
        </div>

        {needsEmail && (
          <>
            {msg && <div className={msg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'}>{msg}</div>}
            <button className="ww-big-cta" onClick={resend} disabled={busy} style={{ marginTop: 8 }}>
              {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>Mail erneut senden</span>
            </button>
          </>
        )}
        <p className="ww-pending-text" style={{ fontSize: 12, marginTop: 12, opacity: 0.8 }}>
          Sobald beides ✅ ist, geht's automatisch los — die Seite aktualisiert sich selbst.
        </p>
        <button className="ww-text-btn" onClick={onLogout}><LogOut size={14} /> Abmelden</button>
      </div>
    </div>
  );
}

// Sets a new password in-app from a reset link (?reset=…), so it works without
// the PocketBase dashboard.
function ResetPasswordScreen({ token, onDone }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const valid = pw.length >= 8 && pw === pw2;

  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try {
      await confirmPasswordReset(token, pw, pw2);
      try { logout(); } catch (_) {} // reset invalidates sessions → sign in fresh
      setDone(true);
    } catch (_) {
      setErr('Link ungültig oder abgelaufen — fordere einen neuen Reset-Link an.');
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="ww-pending">
        <div className="ww-pending-card">
          <div className="ww-pending-emoji">✅</div>
          <h2 className="ww-pending-title">Passwort geändert!</h2>
          <p className="ww-pending-text">Log dich jetzt mit deinem neuen Passwort ein.</p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Zum Login</span></button>
        </div>
      </div>
    );
  }

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        <div className="ww-pending-emoji">🔑</div>
        <h2 className="ww-pending-title">Neues Passwort</h2>
        <p className="ww-pending-text">Wähle ein neues Passwort (min. 8 Zeichen).</p>
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> NEUES PASSWORT</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw} onChange={e => setPw(e.target.value)} />
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> WIEDERHOLEN</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw2} onChange={e => setPw2(e.target.value)} />
        {pw2 && pw !== pw2 && <div className="ww-err" style={{ marginTop: 6 }}>Passwörter stimmen nicht überein.</div>}
        {err && <div className="ww-err" style={{ marginTop: 6 }}>{err}</div>}
        <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy} style={{ marginTop: 10 }}>
          {busy ? <span className="ww-spinner" /> : <Check size={18} />}<span>Passwort speichern</span>
        </button>
        <button className="ww-text-btn" onClick={onDone}>Abbrechen</button>
      </div>
    </div>
  );
}

// Confirms an email-verification token in-app (the mail link lands here via
// ?verify=…), so it works without the PocketBase dashboard.
function VerifyConfirmScreen({ token, loggedIn, onRefresh, onDone }) {
  const [state, setState] = useState('pending'); // 'pending' | 'ok' | 'err'
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await confirmVerification(token);
        if (!alive) return;
        setState('ok');
        if (loggedIn) { try { await onRefresh?.(); } catch (_) {} }
      } catch (_) { if (alive) setState('err'); }
    })();
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        {state === 'pending' && (<>
          <div className="ww-pending-emoji">⏳</div>
          <h2 className="ww-pending-title">E-Mail wird bestätigt…</h2>
        </>)}
        {state === 'ok' && (<>
          <div className="ww-pending-emoji">✅</div>
          <h2 className="ww-pending-title">E-Mail bestätigt!</h2>
          <p className="ww-pending-text">
            {loggedIn
              ? 'Geschafft — sobald auch die Admin-Freigabe da ist, geht’s automatisch los.'
              : 'Du kannst dich jetzt einloggen.'}
          </p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Weiter</span></button>
        </>)}
        {state === 'err' && (<>
          <div className="ww-pending-emoji">⚠️</div>
          <h2 className="ww-pending-title">Link ungültig oder abgelaufen</h2>
          <p className="ww-pending-text">
            Der Bestätigungslink ist abgelaufen oder wurde schon benutzt. Log dich
            ein und fordere im nächsten Schritt eine neue Mail an.
          </p>
          <button className="ww-big-cta" onClick={onDone}><span>Weiter</span></button>
        </>)}
      </div>
    </div>
  );
}

// ============================================================
// Auth
// ============================================================

function AuthScreen({ view, setView, onLogin, onRegister, sessionExpired }) {
  return (
    <div className="ww-auth">
      <div className="ww-auth-fixed">
        <div className="ww-auth-header">
          <div className="ww-tag">BOIZ</div>
          <h1 className="ww-display ww-title-huge">Weekend Manager</h1>
          <p className="ww-muted">
            {sessionExpired
              ? 'Deine Sitzung ist abgelaufen — logg dich neu ein, dann sind deine Events wieder da.'
              : 'Logg dich ein oder mach einen Account.'}
          </p>
        </div>
        <div className="ww-auth-tabs">
          <button className={`ww-auth-tab ${view === 'login' ? 'active' : ''}`} onClick={() => setView('login')}>Login</button>
          <button className={`ww-auth-tab ${view === 'register' ? 'active' : ''}`} onClick={() => setView('register')}>Neu hier</button>
        </div>
      </div>
      <div className="ww-auth-scroll">
        {view === 'login' ? <LoginForm onSubmit={onLogin} /> : <RegisterForm onSubmit={onRegister} onGoLogin={() => setView('login')} />}
      </div>
    </div>
  );
}

function LoginForm({ onSubmit }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetMsg, setResetMsg] = useState('');
  const valid = email.includes('@') && password.length >= 8;
  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try { await onSubmit(email.trim(), password); }
    catch (e) {
      // PocketBase returns the verification-gate message in the response
      const msg = e?.response?.message || e?.message || '';
      if (/bestätige|verif/i.test(msg)) {
        setErr('E-Mail noch nicht bestätigt — schau in deine Inbox (auch Spam).');
      } else {
        setErr('Login fehlgeschlagen — falsche Daten?');
      }
    }
    finally { setBusy(false); }
  };
  const doReset = async () => {
    if (!email.includes('@')) { setResetMsg('Gib zuerst deine E-Mail ein.'); return; }
    setBusy(true); setResetMsg('');
    try {
      await requestPasswordReset(email.trim());
      setResetMsg('✓ E-Mail verschickt — folge dem Link zum Zurücksetzen.');
    } catch (e) {
      setResetMsg('Konnte keine E-Mail verschicken (E-Mail evtl. unbekannt).');
    } finally { setBusy(false); }
  };

  if (resetMode) {
    return (
      <div>
        <label className="ww-label"><Mail size={12} /> E-MAIL</label>
        <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
        {resetMsg && <div className={resetMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 8 }}>{resetMsg}</div>}
        <button className={`ww-big-cta ${email.includes('@') && !busy ? '' : 'disabled'}`} onClick={doReset} disabled={!email.includes('@') || busy}>
          {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>Reset-Link senden</span>
        </button>
        <button className="ww-text-btn" onClick={() => { setResetMode(false); setResetMsg(''); }}>
          <ArrowLeft size={14} /> zurück zum Login
        </button>
      </div>
    );
  }

  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-MAIL</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> PASSWORT</label>
      <input className="ww-input" type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{busy ? 'Einloggen…' : 'Einloggen'}</span>
      </button>
      <button className="ww-text-btn" onClick={() => { setResetMode(true); setErr(''); }} style={{ color: 'var(--muted)' }}>
        Passwort vergessen?
      </button>
    </div>
  );
}

function RegisterForm({ onSubmit, onGoLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [emoji, setEmoji] = useState(EMOJI_AVATARS[0]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const valid = email.includes('@') && password.length >= 8 && displayName.trim().length >= 2;
  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try {
      await onSubmit({
        email: email.trim(), password,
        displayName: displayName.trim(), emoji,
      });
      setDone(true);
    } catch (e) {
      setErr(e?.response?.data
        ? Object.values(e.response.data).map(v => v.message).join(' / ')
        : 'Registrierung fehlgeschlagen');
    } finally { setBusy(false); }
  };
  const resend = async () => {
    setResendMsg('');
    try { await requestVerification(email.trim()); setResendMsg('✓ Bestätigungs-Mail erneut verschickt.'); }
    catch (_) { setResendMsg('Konnte Mail nicht erneut senden.'); }
  };

  if (done) {
    return (
      <div className="ww-verify-done">
        <div className="ww-verify-emoji">📧</div>
        <h3 className="ww-verify-title">Bestätige deine E-Mail</h3>
        <p className="ww-verify-text">
          Wir haben dir einen Link an <b>{email.trim()}</b> geschickt. Klick ihn an,
          danach kannst du dich einloggen. (Schau auch im Spam-Ordner.)
        </p>
        <p className="ww-verify-text" style={{ color: 'var(--muted-2)', fontSize: 12 }}>
          Danach muss dich noch ein Admin freischalten, bevor du loslegen kannst.
        </p>
        {resendMsg && <div className={resendMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 4 }}>{resendMsg}</div>}
        <button className="ww-big-cta" onClick={onGoLogin} style={{ marginTop: 12 }}>
          <Check size={18} /><span>Zum Login</span>
        </button>
        <button className="ww-text-btn" onClick={resend}>Mail erneut senden</button>
      </div>
    );
  }
  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-MAIL</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> PASSWORT (min. 8)</label>
      <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      <label className="ww-label">DEIN NAME</label>
      <input className="ww-input" placeholder="z.B. Max" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} />
      <label className="ww-label">AVATAR</label>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <UserPlus size={20} />}<span>{busy ? 'Erstelle…' : 'Account erstellen'}</span>
      </button>
    </div>
  );
}

// ============================================================
// Lobby
// ============================================================

function Lobby({
  me, memberships, allEvents, allUsers, view, setView, onPick, onJoin, onCreate,
  onLogout, onSaveProfile, onDeleteEvent, onToggleActiveAdmin, onSetUserRole, onDeleteUser, onSetUserApproved, onSetUserVerified,
  invites = [], onAcceptInvite, onDeclineInvite,
}) {
  const siteAdmin = isSiteAdmin(me);
  const canCreate = isHost(me);
  const onProfile = view === 'profile';
  return (
    <div className="ww-auth">
      <div className="ww-auth-fixed">
        <div className="ww-lobby-top">
          <div className="ww-auth-header" style={{ flex: 1 }}>
            <div className="ww-tag">SERVUS, {(me.displayName || me.email).toUpperCase()}</div>
            <h1 className="ww-display ww-title-huge">{onProfile ? 'Profil' : 'Events'}</h1>
            {!onProfile && <p className="ww-muted">Tritt einem Event bei{canCreate ? ' oder erstelle ein neues' : ''}.</p>}
          </div>
          <button
            className={`ww-avatar-btn ${onProfile ? 'active' : ''}`}
            onClick={() => setView(onProfile ? 'list' : 'profile')}
            aria-label="Profil"
            title="Profil & Einstellungen"
          >
            {me.emoji || '🍺'}
          </button>
        </div>
        {!onProfile && (
          <div className="ww-auth-tabs">
            <button className={`ww-auth-tab ${view === 'list' ? 'active' : ''}`} onClick={() => setView('list')}>Meine</button>
            <button className={`ww-auth-tab ${view === 'join' ? 'active' : ''}`} onClick={() => setView('join')}>Beitreten</button>
            {canCreate && <button className={`ww-auth-tab ${view === 'create' ? 'active' : ''}`} onClick={() => setView('create')}>NEU</button>}
            {siteAdmin && <button className={`ww-auth-tab ${view === 'admin' ? 'active' : ''}`} onClick={() => setView('admin')}>Alle</button>}
            {siteAdmin && <button className={`ww-auth-tab ${view === 'users' ? 'active' : ''}`} onClick={() => setView('users')}>User</button>}
          </div>
        )}
      </div>
      <div className="ww-auth-scroll">
        {!onProfile && (
          <>
            {view === 'list' && (
              <div>
                {invites.length > 0 && (
                  <div className="ww-invite-block">
                    <p className="ww-label" style={{ marginTop: 0 }}>🎉 EINLADUNGEN ({invites.length})</p>
                    {invites.map(inv => {
                      const ev = inv.expand?.event;
                      const by = inv.expand?.invitedBy;
                      return (
                        <div key={inv.id} className="ww-invite-card">
                          <div className="ww-invite-info">
                            <div className="ww-invite-name">{ev?.name || 'Event'}</div>
                            <div className="ww-invite-by">von {by ? `${by.emoji || '🍺'} ${by.displayName || by.email?.split('@')[0]}` : 'einem Host'}{ev?.date ? ` · ${ev.date}` : ''}</div>
                          </div>
                          <div className="ww-invite-actions">
                            <button className="ww-mini-btn green" onClick={() => onAcceptInvite?.(inv)}><Check size={13} /> Beitreten</button>
                            <button className="ww-mini-btn red" onClick={() => onDeclineInvite?.(inv.id)}><X size={12} /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {memberships.length === 0 && invites.length === 0 && <p className="ww-muted">Noch keine Events. Joine eins per Code 🎟️</p>}
                <div className="ww-user-grid">
                  {memberships.map(m => {
                    const ev = m.expand?.event;
                    if (!ev) return null;
                    return (
                      <button key={m.id} className="ww-user-card" onClick={() => onPick(ev.id)}>
                        <div className="ww-user-emoji">{ev.active ? '🟢' : '⏸'}</div>
                        <div>
                          <div className="ww-user-name">{ev.name}</div>
                          <div className="ww-muted" style={{ fontSize: 11 }}>{formatEventDates(ev)} · CODE {ev.code}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {view === 'join' && <JoinForm onSubmit={onJoin} />}
            {view === 'create' && canCreate && <CreateEventForm onSubmit={onCreate} />}
            {view === 'admin' && siteAdmin && (
              <AdminAllEvents events={allEvents} onPick={onPick} onDelete={onDeleteEvent} onToggleActive={onToggleActiveAdmin} />
            )}
            {view === 'users' && siteAdmin && (
              <AdminAllUsers me={me} users={allUsers} onSetRole={onSetUserRole} onDelete={onDeleteUser} onSetApproved={onSetUserApproved} onSetVerified={onSetUserVerified} />
            )}
          </>
        )}
        {onProfile && <ProfileView me={me} onSave={onSaveProfile} onLogout={onLogout} />}
      </div>
    </div>
  );
}

function AdminAllUsers({ me, users, onSetRole, onDelete, onSetApproved, onSetVerified }) {
  if (users.length === 0) return <p className="ww-muted">Lade…</p>;
  const others = users.filter(u => u.id !== me.id);
  const pending = others.filter(u => !u.approved && u.role !== 'admin');
  const renderRow = (u) => (
    <div key={u.id} className="ww-user-mgmt-row">
      <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
      <span className="ww-user-mgmt-name">
        {u.displayName || u.email}
        {u.role === 'admin' && <span className="ww-admin-badge"><ShieldCheck size={9} /> ADMIN</span>}
        {u.role === 'host' && <span className="ww-host-badge"><Shield size={9} /> HOST</span>}
        {!u.approved && u.role !== 'admin' && <span className="ww-pending-badge">WARTET</span>}
        {!u.verified && <span className="ww-pending-badge" style={{ background: 'var(--muted-2)', color: '#fff' }}>UNVERIFIZIERT</span>}
      </span>
      {!u.approved && u.role !== 'admin' ? (
        <button className="ww-mini-btn green" onClick={() => onSetApproved(u.id, true)} title="Freischalten">
          <Check size={13} /> OK
        </button>
      ) : (
        <div className="ww-role-pick" role="radiogroup" aria-label="Rolle">
          {['member', 'host', 'admin'].map(r => (
            <button
              key={r}
              className={`ww-role-btn ${(u.role || 'member') === r ? 'active' : ''}`}
              onClick={() => (u.role || 'member') !== r && onSetRole(u.id, r)}
              aria-pressed={(u.role || 'member') === r}
              title={r.toUpperCase()}
            >{r[0].toUpperCase()}</button>
          ))}
        </div>
      )}
      {!u.verified && onSetVerified && (
        <button className="ww-mini-btn" onClick={() => onSetVerified(u.id, true)} title="E-Mail manuell verifizieren">
          <Mail size={12} /> ✓
        </button>
      )}
      <button className="ww-mini-btn red" onClick={() => onDelete(u.id)} title="User löschen"><X size={12} /></button>
    </div>
  );
  return (
    <div>
      {pending.length > 0 && (
        <div className="ww-pending-block">
          <p className="ww-label" style={{ marginTop: 0 }}>⏳ WARTEN AUF FREIGABE ({pending.length})</p>
          <div className="ww-user-mgmt">{pending.map(renderRow)}</div>
        </div>
      )}
      <p className="ww-muted" style={{ fontSize: 12 }}>
        Alle registrierten User. Tap auf <b>M</b> / <b>H</b> / <b>A</b> setzt die Rolle:
        Member kann nur joinen, Host darf Events erstellen, Admin alles.
      </p>
      <div className="ww-user-mgmt">
        {others.filter(u => u.approved || u.role === 'admin').map(renderRow)}
      </div>
    </div>
  );
}

function JoinForm({ onSubmit }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr('');
    try { await onSubmit(code); }
    catch (e) { setErr('Code ungültig.'); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <label className="ww-label"><KeyRound size={12} /> EVENT-CODE</label>
      <input
        className="ww-input ww-code-input"
        value={code}
        onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
        placeholder="ABC123" maxLength={6}
        autoFocus autoCapitalize="characters" autoComplete="off" enterKeyHint="go"
        onKeyDown={e => { if (e.key === 'Enter' && code.length === 6 && !busy) submit(); }}
      />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${code.length === 6 && !busy ? '' : 'disabled'}`} onClick={submit} disabled={code.length !== 6 || busy}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{busy ? 'Trete bei…' : 'Beitreten'}</span>
      </button>
    </div>
  );
}

function CreateEventForm({ onSubmit }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [openEnded, setOpenEnded] = useState(false);
  const [modules, setModules] = useState(['jeopardy', 'challenges', 'competitions']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const valid = name.trim().length >= 2;
  const toggle = (id) => setModules(arr => arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);

  // Keep end ≥ start
  const onStartChange = (v) => {
    setDate(v);
    if (endDate && v && endDate < v) setEndDate(v);
  };

  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    const payload = openEnded
      ? { date: '', endDate: '' }
      : { date, endDate: endDate || date };
    try { await onSubmit({ name: name.trim(), ...payload, modules }); }
    catch (e) {
      const detail = e?.response?.data
        ? Object.entries(e.response.data).map(([k, v]) => `${k}: ${v.message}`).join(' / ')
        : (e?.response?.message || e?.message || 'Unbekannter Fehler');
      setErr(`${e?.status || ''} ${detail}`);
    } finally { setBusy(false); }
  };
  return (
    <div>
      <label className="ww-label">EVENT-NAME</label>
      <input className="ww-input" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="z.B. Boiz Sommer-Wochenende" />
      <div className="ww-daterange-head">
        <label className="ww-label" style={{ margin: 0 }}>ZEITRAUM</label>
        <button
          type="button"
          className={`ww-chip-toggle ${openEnded ? 'on' : ''}`}
          onClick={() => setOpenEnded(v => !v)}
          aria-pressed={openEnded}
        >
          {openEnded ? <Check size={12} /> : null} Ohne festes Datum
        </button>
      </div>
      {openEnded ? (
        <p className="ww-muted" style={{ fontSize: 11, marginTop: 2 }}>
          Läuft unbegrenzt — z.B. für tägliche Spiele im selben Event.
        </p>
      ) : (
        <div className="ww-daterange">
          <div className="ww-daterange-field">
            <span className="ww-daterange-cap">VON</span>
            <input className="ww-input ww-input-date" type="date" value={date} onChange={e => onStartChange(e.target.value)} />
          </div>
          <span className="ww-daterange-sep">→</span>
          <div className="ww-daterange-field">
            <span className="ww-daterange-cap">BIS</span>
            <input className="ww-input ww-input-date" type="date" value={endDate} min={date || undefined} onChange={e => setEndDate(e.target.value)} />
          </div>
        </div>
      )}
      <label className="ww-label">SPIELE</label>
      <div className="ww-modules">
        {GAME_MODULES.map(m => (
          <button key={m.id}
            className={`ww-mod-card ${modules.includes(m.id) ? 'sel' : ''} ${m.available ? '' : 'disabled'}`}
            onClick={() => m.available && toggle(m.id)} disabled={!m.available}>
            <div className="ww-mod-icon">{m.icon}</div>
            <div className="ww-mod-name">{m.name}</div>
            {!m.available && <div className="ww-mod-soon">SOON</div>}
          </button>
        ))}
      </div>

      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <Plus size={20} />}<span>{busy ? 'Erstelle…' : 'Event erstellen'}</span>
      </button>
    </div>
  );
}

function AdminAllEvents({ events, onPick, onDelete, onToggleActive }) {
  if (!events.length) return <p className="ww-muted">Keine Events erstellt.</p>;
  return (
    <div className="ww-user-grid">
      {events.map(ev => (
        <div key={ev.id} className="ww-admin-event-card">
          <button className="ww-admin-event-main" onClick={() => onPick(ev.id)}>
            <div className="ww-user-emoji">{ev.active ? '🟢' : '⏸'}</div>
            <div>
              <div className="ww-user-name">{ev.name}</div>
              <div className="ww-muted" style={{ fontSize: 11 }}>{formatEventDates(ev)} · CODE {ev.code}</div>
            </div>
          </button>
          <div className="ww-admin-event-actions">
            <button className="ww-mini-btn" onClick={() => onToggleActive(ev.id, !ev.active)}>
              {ev.active ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Start</>}
            </button>
            <button className="ww-mini-btn red" onClick={() => onDelete(ev.id)}><X size={11} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// App shell: top bar, page header, tab bar
// ============================================================

// Top bar. On a tab's root it shows the event (tap → event switcher); on a
// pushed page it turns into an iOS nav bar: back button + page title.
function TopBar({ event, notifUnread = 0, onOpenNotifs, onOpenSwitcher, switcherOpen, switcherDot, back, title, onBack }) {
  return (
    <header className={`ab-top ${back ? 'nav' : ''}`}>
      {back ? (
        <button key={`b-${back}`} className="ab-top-back" onClick={onBack} aria-label={`Zurück zu ${back}`}>
          <ChevronLeft size={28} strokeWidth={2.4} /><span className="ab-top-back-label">{back}</span>
        </button>
      ) : (
        <button className={`ab-switch ${switcherOpen ? 'open' : ''}`} onClick={onOpenSwitcher}
          aria-haspopup="menu" aria-expanded={!!switcherOpen} aria-label={`${event.name} — Event wechseln`}>
          <span className="ab-switch-name">{event.name}</span>
          <span className="ab-switch-chev-wrap">
            <ChevronDown size={16} className="ab-switch-chev" />
            {switcherDot && <span className="ab-switch-dot" aria-label="Neues in anderen Events" />}
          </span>
        </button>
      )}
      {back && <span key={`t-${title}`} className="ab-top-title">{title}</span>}
      <div className="ab-top-right">
        {event.active === false && <span className="ab-chip pause"><Pause size={10} /> Pausiert</span>}
        <button className="ab-iconbtn" onClick={onOpenNotifs}
          aria-label={notifUnread ? `${notifUnread} neue Benachrichtigungen` : 'Benachrichtigungen'}>
          <Bell size={21} />
          {notifUnread > 0 && <span className="ab-badge">{notifUnread > 9 ? '9+' : notifUnread}</span>}
        </button>
      </div>
    </header>
  );
}

// ============================================================
// iOS-style navigation: one stack of pages per tab. Pages slide in from the
// right; swipe right anywhere on a page to go back (the page underneath
// follows with the usual parallax). Every page is its own scroller, so going
// back lands exactly where you left off.
// ============================================================

const NAV_MS = 300;
const prefersReducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A touch starting here should keep its normal meaning: text fields, sliders,
// drawing surfaces, and horizontal scrollers that can still scroll back to the left.
function swipeBlocked(el, stop) {
  for (let n = el; n && n !== stop && n.nodeType === 1; n = n.parentElement) {
    if (n.matches('input, textarea, select, canvas, [contenteditable="true"], [data-noswipe]')) return true;
    if (n.scrollLeft > 0 && n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

// "Swipe right to go back" on `hostRef`. getLayers() returns the element
// that follows the finger (`top`) and optionally the one revealed under it
// (`below`, moved with parallax). onCommit runs once the page has slid out.
function useSwipeBack(hostRef, { enabled, getLayers, onCommit }) {
  const opts = useRef(null);
  opts.current = { enabled, getLayers, onCommit };
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let st = null;
    let busy = false;
    const paint = (s, d) => {
      s.top.style.transform = `translate3d(${d}px,0,0)`;
      if (s.below) s.below.style.transform = `translate3d(${(d / s.w - 1) * 30}%,0,0)`;
    };
    const onStart = (e) => {
      st = null;
      if (busy || !opts.current.enabled || e.touches.length !== 1) return;
      if (swipeBlocked(e.target, host)) return;
      const t = e.touches[0];
      st = { x0: t.clientX, y0: t.clientY, dx: 0, lock: false, lx: t.clientX, lt: e.timeStamp, v: 0 };
    };
    const onMove = (e) => {
      if (!st) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x0;
      const dy = t.clientY - st.y0;
      if (!st.lock) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (dx <= 0 || Math.abs(dx) < Math.abs(dy) * 1.3) { st = null; return; }
        const layers = opts.current.getLayers();
        if (!layers?.top) { st = null; return; }
        Object.assign(st, layers, { lock: true, w: host.clientWidth || window.innerWidth });
        host.classList.add('nv-dragging');
        st.top.style.transition = 'none';
        if (st.below) st.below.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      st.dx = Math.max(0, dx);
      const dt = e.timeStamp - st.lt;
      if (dt > 0) { st.v = (t.clientX - st.lx) / dt; st.lx = t.clientX; st.lt = e.timeStamp; }
      paint(st, st.dx);
    };
    const onEnd = () => {
      const s = st;
      st = null;
      if (!s || !s.lock) return;
      const commit = s.dx > s.w * 0.4 || (s.v > 0.35 && s.dx > 24);
      const ms = prefersReducedMotion() ? 0 : 240;
      const ease = `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
      s.top.style.transition = ease;
      if (s.below) s.below.style.transition = ease;
      paint(s, commit ? s.w : 0);
      busy = true;
      setTimeout(() => {
        busy = false;
        if (commit) flushSync(() => opts.current.onCommit());
        host.classList.remove('nv-dragging');
        for (const el of [s.top, s.below]) if (el && el.isConnected) { el.style.transition = ''; el.style.transform = ''; }
      }, ms + 20);
    };
    host.addEventListener('touchstart', onStart, { passive: true });
    host.addEventListener('touchmove', onMove, { passive: false });
    host.addEventListener('touchend', onEnd);
    host.addEventListener('touchcancel', onEnd);
    return () => {
      host.removeEventListener('touchstart', onStart);
      host.removeEventListener('touchmove', onMove);
      host.removeEventListener('touchend', onEnd);
      host.removeEventListener('touchcancel', onEnd);
    };
  }, [hostRef]);
}

// pages: [{ key, title, node }], root first. Changing the list animates:
// a longer list with the same prefix = push, a shorter one = pop.
function NavStack({ pages, onPop, scrollMemo, memoPrefix }) {
  const hostRef = useRef(null);
  const els = useRef({});
  const restored = useRef(new Set());
  const [anim, setAnim] = useState(null); // { type: 'push', key } | { type: 'pop', page }
  const skipAnim = useRef(false);
  const keys = pages.map(p => p.key).join('|');
  const prevKeys = useRef(keys);
  const lastPages = useRef(pages);

  useLayoutEffect(() => {
    const before = prevKeys.current.split('|');
    const now = keys.split('|');
    prevKeys.current = keys;
    for (const k of before) if (!now.includes(k)) { delete scrollMemo.current[memoPrefix + k]; restored.current.delete(k); }
    if (skipAnim.current || prefersReducedMotion()) { skipAnim.current = false; setAnim(null); return; }
    if (now.length > before.length && before.every((k, i) => now[i] === k)) setAnim({ type: 'push', key: now[now.length - 1] });
    else if (now.length < before.length && now.every((k, i) => before[i] === k)) {
      const gone = lastPages.current.find(pg => pg.key === before[before.length - 1]);
      setAnim(gone ? { type: 'pop', page: gone } : null);
    } else setAnim(null);
  }, [keys]);
  useLayoutEffect(() => { lastPages.current = pages; });
  useEffect(() => {
    if (!anim) return undefined;
    const t = setTimeout(() => setAnim(null), NAV_MS + 30);
    return () => clearTimeout(t);
  }, [anim]);
  // Restore each page's scroll offset when it (re)mounts, e.g. after a tab switch.
  useLayoutEffect(() => {
    for (const pg of pages) {
      const el = els.current[pg.key];
      if (el && !restored.current.has(pg.key)) {
        restored.current.add(pg.key);
        el.scrollTop = scrollMemo.current[memoPrefix + pg.key] || 0;
      }
    }
  });

  const topIdx = pages.length - 1;
  useSwipeBack(hostRef, {
    enabled: topIdx > 0 && !anim,
    getLayers: () => ({ top: els.current[pages[topIdx]?.key], below: els.current[pages[topIdx - 1]?.key] }),
    onCommit: () => { skipAnim.current = true; onPop(); },
  });

  const layer = (pg, cls) => (
    <div
      key={pg.key}
      ref={(el) => { if (el) els.current[pg.key] = el; else delete els.current[pg.key]; }}
      className={cls}
      onScroll={(e) => { scrollMemo.current[memoPrefix + pg.key] = e.currentTarget.scrollTop; }}
    >
      {pg.node}
    </div>
  );
  const out = pages.map((pg, i) => {
    let cls = `nv-layer${i > 0 ? ' nv-pushed' : ''}`;
    if (i === topIdx) cls += ' nv-top';
    else if (i === topIdx - 1) cls += ' nv-below';
    else cls += ' nv-hidden';
    if (anim?.type === 'push') {
      if (pg.key === anim.key) cls += ' nv-in';
      else if (i === topIdx - 1) cls += ' nv-under-in';
    }
    if (anim?.type === 'pop' && i === topIdx) cls += ' nv-under-out';
    return layer(pg, cls);
  });
  if (anim?.type === 'pop') out.push(layer(anim.page, 'nv-layer nv-pushed nv-top nv-out'));
  return <main ref={hostRef} className="ww-main nv-host">{out}</main>;
}

// Dropdown under the event name: jump straight into another of your events,
// join one by code or create one — without detouring through the lobby.
function EventSwitcher({ me, memberships, currentId, unreadByEvent = {}, onPick, onJoin, onCreate, onOverview, onClose }) {
  const [mode, setMode] = useState('list'); // list | join | create
  const events = memberships.map(m => m.expand?.event).filter(Boolean)
    .sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : 0)
      || (Number(!!b.active) - Number(!!a.active))
      || String(b.date || b.created || '').localeCompare(String(a.date || a.created || '')));
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="es-overlay" onClick={onClose}>
      <div className={`es-menu ${mode !== 'list' ? 'form' : ''}`} role="menu" onClick={e => e.stopPropagation()}>
        {mode === 'list' ? (
          <>
            <div className="es-head">Deine Events</div>
            <div className="es-list">
              {events.map(ev => {
                const cur = ev.id === currentId;
                const n = unreadByEvent[ev.id] || 0;
                return (
                  <button key={ev.id} className={`es-item ${cur ? 'current' : ''}`} role="menuitemradio" aria-checked={cur}
                    onClick={() => onPick(ev.id)}>
                    <span className="es-check">{cur && <Check size={18} strokeWidth={2.6} />}</span>
                    <span className="es-main">
                      <span className="es-name">{ev.name}</span>
                      <span className="es-sub">
                        {ev.active ? <span className="es-live">Live</span> : <span>Pausiert</span>}
                        {formatEventDates(ev) ? ` · ${formatEventDates(ev)}` : ''}
                      </span>
                    </span>
                    {n > 0 && !cur && <span className="es-badge">{n > 9 ? '9+' : n}</span>}
                  </button>
                );
              })}
            </div>
            <div className="es-actions">
              <button className="es-action" role="menuitem" onClick={() => setMode('join')}><KeyRound size={18} /><span>Mit Code beitreten</span></button>
              {isHost(me) && <button className="es-action" role="menuitem" onClick={() => setMode('create')}><Plus size={18} /><span>Neues Event</span></button>}
              <button className="es-action muted" role="menuitem" onClick={onOverview}><LayoutGrid size={18} /><span>Event-Übersicht</span></button>
            </div>
          </>
        ) : (
          <div className="es-form">
            <div className="es-form-head">
              <button className="es-form-back" onClick={() => setMode('list')}><ChevronLeft size={22} /><span>Events</span></button>
              <span className="es-form-title">{mode === 'join' ? 'Beitreten' : 'Neues Event'}</span>
              <span />
            </div>
            {mode === 'join' ? <JoinForm onSubmit={onJoin} /> : <CreateEventForm onSubmit={onCreate} />}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

// iOS-style large title, with an optional back link above it.
function PageHeader({ title, subtitle, back, onBack, right }) {
  return (
    <div className="ab-page-head">
      {back && (
        <button className="ab-back" onClick={onBack}><ChevronLeft size={22} /><span>{back}</span></button>
      )}
      <div className="ab-page-row">
        <h1 className="ab-title">{title}</h1>
        {right}
      </div>
      {subtitle && <div className="ab-subtitle">{subtitle}</div>}
    </div>
  );
}

function TabBar({ view, onSelect, tabs }) {
  return (
    <nav className="ab-tabbar" aria-label="Navigation">
      {tabs.map(t => (
        <button key={t.k} className={`ab-tab ${view === t.k ? 'active' : ''}`} onClick={() => onSelect(t.k)}
          aria-current={view === t.k ? 'page' : undefined}>
          <span className="ab-tab-icon">
            {t.icon}
            {t.badge > 0 && <span className="ab-tab-badge">{t.badge > 9 ? '9+' : t.badge}</span>}
            {!t.badge && t.dot && view !== t.k && <span className="ab-tab-dot" aria-label="Neu" />}
          </span>
          <span className="ab-tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

// A row in an iOS-style grouped list.
function ListRow({ icon, title, sub, value, onClick, danger, dot, chevron = true }) {
  return (
    <button className={`ab-row ${danger ? 'danger' : ''}`} onClick={onClick}>
      {icon && <span className="ab-row-icon">{icon}</span>}
      <span className="ab-row-main">
        <span className="ab-row-title">{title}</span>
        {sub && <span className="ab-row-sub">{sub}</span>}
      </span>
      {value != null && <span className="ab-row-value">{value}</span>}
      {dot && <span className="ab-row-dot" aria-label="Neu" />}
      {chevron && <ChevronRight size={18} className="ab-row-chev" />}
    </button>
  );
}

const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Noch wach';
  if (h < 11) return 'Moin';
  if (h < 18) return 'Servus';
  return 'Na';
};

const fmtEur = (n) => `${(Math.round(n * 100) / 100).toFixed(2).replace('.', ',')} €`;

// Next upcoming schedule entry (today or later), or null.
function nextScheduleEntry(schedule) {
  const list = Array.isArray(schedule?.entries) ? schedule.entries : [];
  const now = new Date();
  const today = localISODay(now);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return list
    .filter(e => e.day && (e.day > today || (e.day === today && (!e.time || e.time >= hhmm))))
    .sort((a, b) => (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || ''))[0] || null;
}

// ============================================================
// Start tab: what needs me right now + the standings
// ============================================================

function StartView({
  me, event, members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party,
  challenges, challengeVotes, challengeEntries, kitty, polls, pollVotes, schedule, modules,
  onGo, onShowUserDetail,
}) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || 'Jemand';

  const cards = useMemo(() => {
    const out = [];
    if (modules.includes('challenges')) {
      const mine = challenges.filter(c => !c.group && c.toUser === me.id && c.status !== 'done' && c.status !== 'failed');
      const myEntries = challengeEntries.filter(en => (en.user === me.id || en.partner === me.id) && (en.status || 'pending') === 'pending');
      const n = mine.length + myEntries.length;
      if (n) {
        const first = mine[0];
        out.push({
          key: 'chal-mine', icon: '🎯', tone: 'accent',
          title: n === 1 ? 'Eine Challenge wartet auf dich' : `${n} Challenges warten auf dich`,
          sub: (() => {
            const c = first || challenges.find(x => x.id === myEntries[0]?.challenge);
            return c ? `${nm(c.fromUser)}: ${c.text}` : 'Tippen zum Ansehen';
          })(),
          go: ['challenges', first?.id || myEntries[0]?.challenge],
        });
      }
      const voted = (cid, phase) => challengeVotes.some(v => v.challenge === cid && v.voter === me.id && v.phase === phase);
      const pending = challenges.filter(c => !c.group && !c.secret && c.toUser !== me.id
        && ((c.status === 'voting' && !voted(c.id, 'points')) || (c.status === 'judging' && !voted(c.id, 'done'))));
      if (pending.length) {
        const c = pending[0];
        out.push({
          key: 'chal-vote', icon: '🗳️',
          title: pending.length === 1 ? 'Deine Stimme fehlt' : `${pending.length} Abstimmungen warten`,
          sub: c.status === 'voting' ? `Wie viele Punkte für ${nm(c.toUser)}?` : `Hat ${nm(c.toUser)} es geschafft?`,
          go: ['challenges', c.id],
        });
      }
    }
    if (modules.includes('jeopardy')) {
      const rs = jeopardy?.rounds || [];
      const last = rs[rs.length - 1];
      const gen = jeopardy?.gen;
      if (gen?.status === 'running' && Date.now() - (Date.parse(gen.startedAt || '') || 0) < JEO_GEN_STALE_MS) {
        const done = Object.keys(gen.parts || {}).length;
        out.push({ key: 'jeo-gen', icon: <span className="ww-spinner" style={{ color: 'var(--amber)' }} />, title: 'Neue Jeopardy-Runde kommt', sub: `Fragen werden generiert · ${done}/${(gen.categories || []).length} Kategorien`, go: ['jeopardy'] });
      } else if (last && !last.finishedAt) {
        out.push({ key: 'jeo', icon: '🎤', tone: 'live', title: 'Jeopardy läuft', sub: `Runde ${rs.length} · tippen zum Mitspielen`, go: ['jeopardy'] });
      }
    }
    if (modules.includes('skala')) {
      const { game: g, turn: t, team } = partyInfo(party.skala);
      const mine = !!team && team.members.includes(me.id);
      if (t && t.performer === me.id && t.phase === 'clue') out.push({ key: 'skala', icon: '🌡️', tone: 'live', title: 'Boizometer: Du bist dran', sub: `${t.cat}: nenn ein Beispiel für deine Zahl`, go: ['skala'] });
      else if (t && mine && t.phase === 'guess' && t.performer !== me.id) out.push({ key: 'skala', icon: '🌡️', tone: 'live', title: 'Boizometer: Dein Team rät', sub: t.clue ? `${t.cat}: „${t.clue}"` : t.cat, go: ['skala'] });
      else if (g) out.push({ key: 'skala', icon: '🌡️', title: 'Boizometer läuft', sub: team ? `${team.name} · ${t.cat}` : 'Partie läuft', go: ['skala'] });
    }
    if (modules.includes('imposter')) {
      const { game: g } = partyInfo(party.imposter);
      const r = g?.rounds?.[g.rounds.length - 1];
      if (r) {
        const todo = !g.players.includes(me.id) || r.phase === 'done' ? null
          : r.phase === 'vote' ? (r.voted.includes(me.id) ? null : 'Stimm ab, wer der Imposter ist')
          : r.phase === 'guess' ? (r.imps.includes(me.id) && r.accused.includes(me.id) ? 'Erwischt! Errätst du das Wort?' : null)
          : 'Schau dir heimlich dein Wort an';
        out.push({ key: 'imposter', icon: '🕵️', tone: todo ? 'live' : undefined, title: 'Imposter läuft', sub: todo || `Runde ${g.rounds.length}`, go: ['imposter'] });
      }
    }
    if (modules.includes('wortzirkus')) {
      const { game: g, turn: t, team } = wzTurnInfo(wz);
      if (t && t.performer === me.id) out.push({ key: 'wz', icon: '🎪', tone: 'live', title: 'BoizTivity: Du bist dran', sub: `${WZ_MODE[t.mode]?.icon} ${WZ_MODE[t.mode]?.you}`, go: ['wortzirkus'] });
      else if (g) out.push({ key: 'wz', icon: '🎪', title: 'BoizTivity läuft', sub: team ? `${team.name} ist dran · ${WZ_MODE[t.mode]?.label}` : 'Partie läuft', go: ['wortzirkus'] });
    }
    if (modules.includes('stichwort')) {
      const { game: g, turn: t, iTip, iGuess } = swTurnInfo(sw, me.id);
      if (t && iTip && !t.clue && !g.local) out.push({ key: 'sw', icon: '🗝️', tone: 'live', title: 'BoizNames: Du gibst den Hinweis', sub: 'Dein Team wartet auf den nächsten Hinweis', go: ['stichwort'] });
      else if (t && iGuess && t.clue) out.push({ key: 'sw', icon: '🗝️', tone: 'live', title: `BoizNames: „${t.clue.word}" · ${t.clue.n}`, sub: 'Dein Team rät, tipp die Wörter an', go: ['stichwort'] });
      else if (g) out.push({ key: 'sw', icon: '🗝️', title: 'BoizNames läuft', sub: `Zug ${g.turns.length}`, go: ['stichwort'] });
    }
    if (modules.includes('gleich_gedacht')) {
      const gs = Array.isArray(gg?.games) ? gg.games : [];
      const g = gs[gs.length - 1];
      const rr = g && !g.finishedAt ? (g.rounds || []) : [];
      const r = rr[rr.length - 1];
      if (r && !r.revealedAt) {
        const plays = (g.teams || []).some(t => (t.members || []).includes(me.id));
        const done = (r.submitted || []).includes(me.id);
        out.push(plays && !done
          ? { key: 'gg', icon: '🧠', tone: 'live', title: `Gleich gedacht: „${r.category}"`, sub: 'Schreib deinen Begriff', go: ['gleich_gedacht'] }
          : { key: 'gg', icon: '🧠', title: 'Gleich gedacht läuft', sub: `Runde ${rr.length} · „${r.category}"`, go: ['gleich_gedacht'] });
      }
    }
    const openPolls = polls.filter(p => !p.closed && !pollVotes.some(v => v.poll === p.id && v.user === me.id));
    if (openPolls.length) {
      out.push({
        key: 'poll', icon: '📊',
        title: openPolls.length === 1 ? 'Neue Umfrage' : `${openPolls.length} offene Umfragen`,
        sub: openPolls[0].question, go: ['polls'],
      });
    }
    const users = members.map(m => m.expand?.user).filter(Boolean);
    const ext = (Array.isArray(kitty?.externals) ? kitty.externals : []).map(x => ({ id: x.id }));
    const txs = kittySettlement(kitty?.expenses || [], [...users, ...ext]);
    const owe = txs.filter(t => t.from === me.id).reduce((s, t) => s + t.amount, 0);
    const get = txs.filter(t => t.to === me.id).reduce((s, t) => s + t.amount, 0);
    if (owe > 0.005) out.push({ key: 'kitty', icon: '💸', title: `Du schuldest ${fmtEur(owe)}`, sub: 'Im Kassensturz siehst du, an wen', go: ['kitty'] });
    else if (get > 0.005) out.push({ key: 'kitty', icon: '💰', title: `Du bekommst ${fmtEur(get)}`, sub: 'Im Kassensturz siehst du, von wem', go: ['kitty'] });
    return out;
  }, [me.id, modules, challenges, challengeVotes, challengeEntries, jeopardy, gg, sw, wz, party, polls, pollVotes, kitty, members, usersById]);

  const next = nextScheduleEntry(schedule);

  return (
    <div className="ab-page">
      <PageHeader title={`${greeting()}, ${(me.displayName || '').split(' ')[0] || 'du'}`} subtitle={formatEventDates(event)} />

      {cards.length > 0 && (
        <section className="ab-section">
          <div className="ab-section-title">Für dich</div>
          <div className="ab-cards">
            {cards.map(c => (
              <button key={c.key} className={`ab-card ${c.tone || ''}`} onClick={() => onGo(...c.go)}>
                <span className="ab-card-icon">{c.icon}</span>
                <span className="ab-card-main">
                  <span className="ab-card-title">{c.title}</span>
                  {c.sub && <span className="ab-card-sub">{c.sub}</span>}
                </span>
                <ChevronRight size={18} className="ab-row-chev" />
              </button>
            ))}
          </div>
        </section>
      )}

      {next && (
        <section className="ab-section">
          <div className="ab-section-title">Als Nächstes</div>
          <button className="ab-card" onClick={() => onGo('schedule')}>
            <span className="ab-card-icon time">
              <b>{next.time || '—'}</b>
              <small>{next.day === localISODay(new Date()) ? 'heute' : formatScheduleDay(next.day).split(',')[0]}</small>
            </span>
            <span className="ab-card-main">
              <span className="ab-card-title">{next.title}</span>
              {next.location && <span className="ab-card-sub">📍 {next.location}</span>}
            </span>
            <ChevronRight size={18} className="ab-row-chev" />
          </button>
        </section>
      )}

      <OverviewView me={me} members={members} statsMap={statsMap} competitions={competitions} matches={matches} jeopardy={jeopardy} gg={gg} sw={sw} wz={wz} party={party} challenges={challenges} challengeEntries={challengeEntries} onShowUserDetail={onShowUserDetail} />
    </div>
  );
}

// ============================================================
// Spiele tab: list of the event's games → one game full-screen
// ============================================================

function GamesView({
  admin, modules, onOpen, onToggleModule, isUnread = () => false,
  competitions, matches, jeopardy, gg, sw, wz, party, challenges = [],
}) {
  const [manageOpen, setManageOpen] = useState(false);
  // Challenges has its own tab, but it's switched on here like a game — so it
  // shows up in this list too (otherwise "I turned it on, where is it?").
  const games = GAME_MODULES.filter(m => m.available && modules.includes(m.id));

  const statusOf = (id) => {
    if (id === 'competitions') {
      if (!competitions.length) return 'Beer Pong, Padel, Darts & Co.';
      return `${competitions.length} ${competitions.length === 1 ? 'Wettkampf' : 'Wettkämpfe'} · ${matches.length} ${matches.length === 1 ? 'Ergebnis' : 'Ergebnisse'}`;
    }
    if (id === 'jeopardy') {
      const rs = jeopardy?.rounds || [];
      const last = rs[rs.length - 1];
      const gen = jeopardy?.gen;
      if (gen?.status === 'running' && Date.now() - (Date.parse(gen.startedAt || '') || 0) < JEO_GEN_STALE_MS) {
        return <><span className="ww-spinner" style={{ width: 11, height: 11, borderWidth: 1.5, marginRight: 6, color: 'var(--amber)' }} />Runde wird generiert · {Object.keys(gen.parts || {}).length}/{(gen.categories || []).length}</>;
      }
      if (gen?.status === 'error') return '⚠️ Generierung fehlgeschlagen';
      if (last && !last.finishedAt) return `🔴 Runde ${rs.length} läuft`;
      return rs.length ? `${rs.length} ${rs.length === 1 ? 'Runde' : 'Runden'} gespielt` : 'KI-Quiz mit euren Kategorien';
    }
    if (id === 'schnelle_fragen') return 'Fünf Antworten, eine Frage, keine Zeit';
    if (id === 'skala') {
      const { games: gs, game: g, turn: t, team } = partyInfo(party.skala);
      if (g) return t && team ? `🔴 ${team.name} · ${t.cat}` : '🔴 Partie läuft';
      const n = gs.filter(x => x.finishedAt).length;
      return n ? `${n} ${n === 1 ? 'Partie' : 'Partien'} gespielt` : 'Wie geil ist das von 1 bis 10?';
    }
    if (id === 'imposter') {
      const { games: gs, game: g } = partyInfo(party.imposter);
      if (g) return `🔴 Runde ${g.rounds.length} läuft`;
      const n = gs.filter(x => x.finishedAt).length;
      return n ? `${n} ${n === 1 ? 'Partie' : 'Partien'} gespielt` : 'Einer kennt das Wort nicht';
    }
    if (id === 'wortzirkus') {
      const { games: gs, game: g, turn: t, team } = wzTurnInfo(wz);
      if (g) return t && team ? `🔴 ${team.name} ist dran · ${WZ_MODE[t.mode]?.label}` : '🔴 Partie läuft';
      const n = gs.filter(x => x.finishedAt).length;
      return n ? `${n} ${n === 1 ? 'Partie' : 'Partien'} gespielt` : 'Erklären, zeichnen, vormachen';
    }
    if (id === 'stichwort') {
      const { games: gs, game: g, turn: t } = swTurnInfo(sw, null);
      if (g) return t?.clue ? `🔴 Zug ${g.turns.length} · „${t.clue.word}" · ${t.clue.n}` : `🔴 Partie läuft${g.local ? ' (vor Ort)' : ''} · Zug ${g.turns.length}`;
      const n = gs.filter(x => x.finishedAt).length;
      return n ? `${n} ${n === 1 ? 'Partie' : 'Partien'} gespielt` : 'Ein Wort, mehrere Treffer';
    }
    if (id === 'gleich_gedacht') {
      const gs = Array.isArray(gg?.games) ? gg.games : [];
      const g = gs[gs.length - 1];
      if (g && !g.finishedAt) {
        const r = (g.rounds || [])[(g.rounds || []).length - 1];
        if (r && !r.revealedAt) return `🔴 Runde ${g.rounds.length} · „${r.category}"`;
        return `Partie läuft · ${(g.rounds || []).length} ${(g.rounds || []).length === 1 ? 'Runde' : 'Runden'}`;
      }
      const n = gs.filter(x => x.finishedAt).length;
      return n ? `${n} ${n === 1 ? 'Partie' : 'Partien'} gespielt` : 'Teams, die gleich denken, punkten';
    }
    if (id === 'challenges') {
      const open = challenges.filter(c => c.status !== 'done' && c.status !== 'failed').length;
      return open ? `${open} offen · auch unten im eigenen Tab` : 'Stellt euch gegenseitig Aufgaben';
    }
    return '';
  };

  return (
    <div className="ab-page">
      <PageHeader title="Spiele" right={admin && (
        <button className="ab-pill-btn" onClick={() => setManageOpen(true)}>Verwalten</button>
      )} />
      {games.length === 0 ? (
        <div className="ab-empty">
          <div className="ab-empty-emoji">🎲</div>
          <h3>Noch keine Spiele an</h3>
          <p>{admin ? 'Tippe oben auf „Verwalten“ und schalte Wettkämpfe, Jeopardy oder 5 Schnelle ein.' : 'Der Host hat noch keine Spiele eingeschaltet.'}</p>
        </div>
      ) : (
        <div className="ab-game-list">
          {games.map(g => (
            <button key={g.id} className="ab-game" onClick={() => onOpen(g.id)}>
              <span className="ab-game-icon">{g.icon}</span>
              <span className="ab-card-main">
                <span className="ab-game-name">{g.name}</span>
                <span className="ab-card-sub">{statusOf(g.id)}</span>
              </span>
              {isUnread(g.id) && <span className="ab-row-dot" aria-label="Neu" />}
              <ChevronRight size={18} className="ab-row-chev" />
            </button>
          ))}
        </div>
      )}

      {manageOpen && admin && (
        <ModuleSettingsDrawer title="Spiele verwalten" onClose={() => setManageOpen(false)}>
          <p className="ww-muted" style={{ fontSize: 14, marginTop: 0 }}>
            Gilt für alle. Ausgeschaltete Spiele verschwinden, ihre Punkte bleiben erhalten.
          </p>
          <div className="ab-group">
            {GAME_MODULES.filter(m => m.available).map(m => {
              const on = modules.includes(m.id);
              return (
                <button key={m.id} className="ab-row" onClick={() => onToggleModule(m.id)} role="switch" aria-checked={on}>
                  <span className="ab-row-icon">{m.icon}</span>
                  <span className="ab-row-main">
                    <span className="ab-row-title">{m.name}</span>
                    {m.id === 'challenges' && <span className="ab-row-sub">Bekommt zusätzlich einen eigenen Tab</span>}
                  </span>
                  <span className={`ab-switch-ctl ${on ? 'on' : ''}`} aria-hidden="true"><span /></span>
                </button>
              );
            })}
          </div>
        </ModuleSettingsDrawer>
      )}
    </div>
  );
}

// ============================================================
// Mehr tab: crew, tools, invite, profile, settings
// ============================================================

const MORE_TITLES = {
  crew: 'Crew', schedule: 'Programm', kitty: 'Kassensturz', polls: 'Umfragen',
  team_split: 'Teams auslosen', chessclock: 'Schachuhr', invite: 'Leute einladen',
  profile: 'Profil', settings: 'Event-Einstellungen',
};
const MORE_PAGES = Object.keys(MORE_TITLES);
const GAME_PAGES = ['competitions', 'jeopardy', 'schnelle_fragen', 'gleich_gedacht', 'stichwort', 'wortzirkus', 'skala', 'imposter'];
const TAB_TITLES = { start: 'Start', games: 'Spiele', challenges: 'Challenges', chat: 'Chat', more: 'Mehr' };
const NAV_INIT = { tab: 'start', stacks: { start: [], games: [], challenges: [], chat: [], more: [] } };

function MoreView({ me, admin, members, onOpen, isUnread = () => false, onSwitchEvent, onLogout }) {
  const setOpen = onOpen;
  const tool = (id) => moduleById(id) || {};
  return (
    <div className="ab-page">
      <PageHeader title="Mehr" />
      <div className="ab-group">
        <ListRow icon={<span className="ab-row-avatar">{me.emoji || '🍺'}</span>} title={me.displayName || me.email} sub="Profil, Avatar, Wünsche" onClick={() => setOpen('profile')} />
      </div>

      <div className="ab-section-title">Event</div>
      <div className="ab-group">
        <ListRow icon="👥" title="Crew" value={members.length} onClick={() => setOpen('crew')} />
        {['schedule', 'kitty', 'polls', 'team_split', 'chessclock'].map(id => (
          <ListRow key={id} icon={tool(id).icon} title={MORE_TITLES[id]} dot={isUnread(id)} onClick={() => setOpen(id)} />
        ))}
      </div>

      <div className="ab-group">
        <ListRow icon="✉️" title="Leute einladen" sub="Join-Code teilen" onClick={() => setOpen('invite')} />
        {admin && <ListRow icon="⚙️" title="Event-Einstellungen" sub="Live schalten, Hosts, Ansagen" onClick={() => setOpen('settings')} />}
      </div>

      <div className="ab-group">
        <ListRow icon="🔁" title="Event wechseln" onClick={onSwitchEvent} />
        <ListRow icon={<LogOut size={18} />} title="Abmelden" danger chevron={false} onClick={onLogout} />
      </div>
    </div>
  );
}

// ============================================================
// Chat — group chat of the event + direct messages
// ============================================================

// Which conversation a message belongs to, seen from `meId`.
function chatKeyOf(m, meId) {
  if (!m.to) return 'all';
  return m.sender === meId ? m.to : m.sender;
}
function msgTime(m) {
  const t = Date.parse(String(m?.created || '').replace(' ', 'T'));
  return Number.isFinite(t) ? t : 0;
}
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function chatListTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  if (sameDay(ms, Date.now())) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(ms, Date.now() - 86400000)) return 'Gestern';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}
function chatDayLabel(ms) {
  if (sameDay(ms, Date.now())) return 'Heute';
  if (sameDay(ms, Date.now() - 86400000)) return 'Gestern';
  return new Date(ms).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}
// Plain text with tappable links — nothing else is interpreted.
function Linkified({ text }) {
  const parts = String(text || '').split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a>
    : <Fragment key={i}>{p}</Fragment>);
}

// The area the user can actually see (keyboard and iOS page-shift included).
function useVisualViewport() {
  const [vp, setVp] = useState(() => ({ top: 0, height: window.innerHeight, kb: 0 }));
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp({
        top: Math.round(vv.offsetTop),
        height: Math.round(vv.height),
        kb: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)),
      }));
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => { cancelAnimationFrame(raf); vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }, []);
  return vp;
}

function ChatView({ me, event, members, messages, unreadBy, open, onOpen, onBack, onSend, onDelete }) {
  const setOpen = onOpen;
  const people = members.map(m => m.expand?.user).filter(u => u && u.id !== me.id);
  const byId = Object.fromEntries(members.map(m => m.expand?.user).filter(Boolean).map(u => [u.id, u]));
  const lastBy = {};
  for (const m of messages) lastBy[chatKeyOf(m, me.id)] = m; // messages are oldest → newest
  const preview = (m, group) => {
    if (!m) return group ? 'Schreib was an alle' : 'Noch keine Nachrichten';
    const who = m.sender === me.id ? 'Du' : (group ? (byId[m.sender]?.displayName || 'Jemand') : '');
    return who ? `${who}: ${m.text}` : m.text;
  };
  const dms = [...people].sort((a, b) =>
    (msgTime(lastBy[b.id]) - msgTime(lastBy[a.id])) || (a.displayName || '').localeCompare(b.displayName || ''));

  let threadEl = null;
  if (open) {
    const partner = open === 'all' ? null : byId[open];
    const thread = messages.filter(m => chatKeyOf(m, me.id) === open);
    threadEl = (
      <ChatThread key={open}
        me={me} byId={byId} partner={partner} group={open === 'all'}
        title={open === 'all' ? event.name : (partner ? partner.displayName : 'Unbekannt')}
        subtitle={open === 'all' ? `${members.length} Leute` : ''}
        avatar={open === 'all' ? '👥' : (partner?.emoji || '🙂')}
        messages={thread}
        backBadge={Object.entries(unreadBy).reduce((n, [k, v]) => n + (k === open ? 0 : v), 0)}
        onBack={onBack}
        onSend={(text) => onSend(open === 'all' ? '' : open, text)}
        onDelete={onDelete}
      />
    );
  }

  const Row = ({ k, avatar, title, m, group }) => {
    const unread = unreadBy[k] || 0;
    return (
      <button className={`cv-row ${unread ? 'unread' : ''}`} onClick={() => setOpen(k)}>
        <span className="cv-avatar">{avatar}</span>
        <span className="cv-main">
          <span className="cv-top">
            <span className="cv-title">{title}</span>
            <span className="cv-time">{chatListTime(msgTime(m))}</span>
          </span>
          <span className="cv-bottom">
            <span className="cv-preview">{preview(m, group)}</span>
            {unread > 0 && <span className="cv-badge">{unread > 99 ? '99+' : unread}</span>}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="ab-page">
      {threadEl}
      <PageHeader title="Chat" />
      <div className="ab-group">
        <Row k="all" avatar="👥" title={`Alle · ${event.name}`} m={lastBy.all} group />
      </div>
      {dms.length > 0 && (
        <>
          <h2 className="ab-section-title">Direkt</h2>
          <div className="ab-group">
            {dms.map(u => <Row key={u.id} k={u.id} avatar={u.emoji || '🙂'} title={u.displayName || 'Unbekannt'} m={lastBy[u.id]} />)}
          </div>
        </>
      )}
    </div>
  );
}

function ChatThread({ me, byId, partner, group, title, subtitle, avatar, messages, backBadge, onBack, onSend, onDelete }) {
  const vp = useVisualViewport();
  const screenRef = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const goBack = () => {
    if (leaving) return;
    if (prefersReducedMotion()) { onBack(); return; }
    inputRef.current?.blur();
    setLeaving(true);
    setTimeout(onBack, 260);
  };
  useSwipeBack(screenRef, {
    enabled: !leaving,
    getLayers: () => ({ top: screenRef.current }),
    onCommit: onBack,
  });
  const kbOpen = vp.kb > 20;
  const [text, setText] = useState('');
  const [selected, setSelected] = useState(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const atBottomRef = useRef(true);
  const lastCountRef = useRef(0);

  const toBottom = (smooth) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Open at the newest message; follow new ones if you're at the bottom (or
  // they're your own); stay put if you scrolled up to read.
  useEffect(() => {
    const first = lastCountRef.current === 0;
    const mineLast = messages[messages.length - 1]?.sender === me.id;
    if (first || atBottomRef.current || mineLast) toBottom(!first);
    lastCountRef.current = messages.length;
  }, [messages.length]);
  // Keyboard in/out changes the visible height — keep the latest in view.
  useEffect(() => { if (atBottomRef.current) toBottom(false); }, [vp.height]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const autosize = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  };
  useEffect(autosize, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onSend(t.slice(0, 2000));
    setText('');
    atBottomRef.current = true;
  };

  const rows = [];
  messages.forEach((m, i) => {
    const t = msgTime(m);
    const prev = messages[i - 1];
    const next = messages[i + 1];
    if (!prev || !sameDay(msgTime(prev), t)) rows.push(<div key={`d-${m.id}`} className="ct-day">{chatDayLabel(t)}</div>);
    const joinsPrev = prev && prev.sender === m.sender && t - msgTime(prev) < 5 * 60000 && sameDay(msgTime(prev), t);
    const joinsNext = next && next.sender === m.sender && msgTime(next) - t < 5 * 60000 && sameDay(msgTime(next), t);
    const mine = m.sender === me.id;
    const who = byId[m.sender];
    const pending = String(m.id).startsWith('tmp-');
    rows.push(
      <div key={m.id} className={`ct-msg ${mine ? 'mine' : 'theirs'} ${joinsPrev ? 'joined' : ''}`}>
        {!mine && group && <span className="ct-avatar">{joinsNext ? '' : (who?.emoji || '🙂')}</span>}
        <div className="ct-col">
          {!mine && group && !joinsPrev && <span className="ct-name">{who?.displayName || 'Jemand'}</span>}
          <button type="button" className={`ct-bubble ${joinsNext ? 'tail-off' : ''} ${m.failed ? 'failed' : ''} ${pending ? 'pending' : ''}`}
            onClick={() => setSelected(selected === m.id ? null : m.id)}>
            <Linkified text={m.text} />
          </button>
          {(selected === m.id || !joinsNext || m.failed) && (
            <span className="ct-meta">
              {m.failed ? 'Nicht gesendet' : pending ? 'Wird gesendet …' : new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
              {mine && selected === m.id && (
                <button type="button" className="ct-del" onClick={() => { setSelected(null); onDelete(m.id); }}>Löschen</button>
              )}
            </span>
          )}
        </div>
      </div>
    );
  });

  return createPortal(
    <div ref={screenRef} className={`ct-screen ${leaving ? 'leaving' : ''}`} style={{ top: vp.top, height: vp.height }}>
      <header className="ct-head">
        <button className="ct-back" onClick={goBack} aria-label="Zurück zu den Chats">
          <ChevronLeft size={26} />
          {backBadge > 0 ? <span className="ct-back-badge">{backBadge > 99 ? '99+' : backBadge}</span> : <span>Chats</span>}
        </button>
        <div className="ct-head-mid">
          <span className="ct-head-avatar">{avatar}</span>
          <span className="ct-head-title">{title}</span>
          {subtitle && <span className="ct-head-sub">{subtitle}</span>}
        </div>
        <span className="ct-head-spacer" />
      </header>
      <div className="ct-list" ref={listRef} onScroll={onScroll} onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
        {messages.length === 0 ? (
          <div className="ct-empty">
            <div className="ct-empty-emoji">{group ? '👋' : (partner?.emoji || '💬')}</div>
            <div>{group ? 'Noch nichts los hier. Sag Hallo!' : `Schreib ${partner?.displayName || 'ihm'} was — nur ihr zwei seht das.`}</div>
          </div>
        ) : rows}
      </div>
      <form className={`ct-composer ${kbOpen ? 'kb' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <textarea
          ref={inputRef} className="ct-input" rows={1} value={text} maxLength={2000}
          placeholder={group ? 'Nachricht an alle' : 'Nachricht'}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        />
        {/* pointerdown preventDefault keeps the keyboard up after sending */}
        <button type="submit" className="ct-send" disabled={!text.trim()} aria-label="Senden"
          onPointerDown={(e) => e.preventDefault()}>
          <Send size={18} />
        </button>
      </form>
    </div>,
    document.body
  );
}

// Bell: personal inbox across all events + host announcement composer.
function InboxPanel({ items, fresh, usersById, eventNames, currentEventId, admin, onClose, onOpen, onDelete }) {
  const [composeOpen, setComposeOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const sorted = [...items].sort((a, b) => msgTime(b) - msgTime(a));
  const isNew = (n) => fresh.has(n.id);
  const newOnes = sorted.filter(isNew);
  const older = sorted.filter(n => !isNew(n));

  const send = async () => {
    if (text.trim().length < 2) return;
    setBusy(true);
    try { await sendAnnouncement(currentEventId, text.trim()); setText(''); setSent(true); setTimeout(() => { setSent(false); setComposeOpen(false); }, 1800); }
    catch (_) { /* best-effort */ }
    finally { setBusy(false); }
  };

  const Item = ({ n }) => {
    const who = n.actor ? usersById?.[n.actor] : null;
    const otherEvent = n.event && n.event !== currentEventId ? eventNames?.[n.event] : null;
    return (
      <div className={`ib-item ${isNew(n) ? 'new' : ''}`}>
        <button className="ib-main" onClick={() => onOpen(n)}>
          <span className="ib-title">{n.title}</span>
          {n.body && <span className="ib-body">{n.body}</span>}
          <span className="ib-meta">
            {otherEvent && <span className="ib-event">{otherEvent}</span>}
            {who ? `${who.emoji || ''} ${who.displayName} · ` : ''}{formatNotifTime(n.created)}
          </span>
        </button>
        <button className="ib-del" onClick={() => onDelete(n.id)} aria-label="Entfernen"><X size={15} /></button>
      </div>
    );
  };

  return createPortal(
    <div className="ww-sheet-overlay" onClick={onClose}>
      <div className="ww-sheet ib-sheet" onClick={e => e.stopPropagation()}>
        <div className="ib-head">
          <h3>Mitteilungen</h3>
          <button className="ww-icon-btn" onClick={onClose} aria-label="Schließen"><X size={18} /></button>
        </div>

        {admin && (composeOpen ? (
          <div className="ib-compose">
            <textarea className="ww-textarea" rows={2} maxLength={400} value={text} autoFocus
              onChange={e => setText(e.target.value)} placeholder="z.B. Abendessen um 20 Uhr im Garten 🍝" />
            <div className="ib-compose-actions">
              <button className="ww-text-btn" onClick={() => setComposeOpen(false)}>Abbrechen</button>
              <button className={`ab-pill-btn ${sent ? 'ok' : ''}`} disabled={text.trim().length < 2 || busy} onClick={send}>
                {sent ? <><Check size={15} /> Verschickt</> : busy ? 'Sendet …' : 'An alle senden'}
              </button>
            </div>
          </div>
        ) : (
          <button className="ib-compose-open" onClick={() => setComposeOpen(true)}>📢 Ansage an alle schicken</button>
        ))}

        <div className="ib-list">
          {sorted.length === 0 && (
            <div className="ib-empty">
              <CheckCheck size={30} />
              <div>Alles erledigt</div>
              <small>Challenges, Spiele, Ausgaben und Ansagen landen hier. Nachrichten findest du im Chat.</small>
            </div>
          )}
          {newOnes.length > 0 && <div className="ib-section">Neu</div>}
          {newOnes.map(n => <Item key={n.id} n={n} />)}
          {older.length > 0 && newOnes.length > 0 && <div className="ib-section">Früher</div>}
          {older.map(n => <Item key={n.id} n={n} />)}
        </div>
      </div>
    </div>,
    document.body
  );
}

function formatNotifTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'));
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'gerade eben';
    if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min`;
    if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std`;
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

function WaitingScreen({ event, onLeave, me, polls = [], pollVotes = [], onVote, schedule, scheduleOn }) {
  const [notifPerm, setNotifPerm] = useState(() =>
    'Notification' in window ? Notification.permission : 'unsupported'
  );
  const requestPermission = async () => {
    const result = await Notification.requestPermission();
    setNotifPerm(result);
    if (result === 'granted') ensurePushSubscription();
  };
  const openPolls = (polls || []).filter(p => !p.closed);
  return (
    <div className="ww-waiting">
      <Hourglass size={64} className="ww-waiting-icon" />
      <h2 className="ww-display ww-title-big">Noch nicht gestartet</h2>
      <p className="ww-muted">
        Der Host hat <b>{event.name}</b> noch nicht aktiv gesetzt.<br />
        Sobald es losgeht, aktualisiert sich die App automatisch.
      </p>
      {notifPerm === 'default' && (
        <div className="ww-notif-banner">
          <button className="ww-big-cta" style={{ marginTop: 0, maxWidth: 300 }} onClick={requestPermission}>
            <Bell size={18} /><span>Benachrichtigung erlauben</span>
          </button>
          <div className="ww-muted" style={{ fontSize: 11, textAlign: 'center' }}>
            Einmalige Erlaubnis — wir schicken nur wenn das Event startet.
          </div>
        </div>
      )}
      {notifPerm === 'granted' && (
        <div className="ww-notif-banner-ok">
          <Bell size={13} /><span>Benachrichtigung aktiv — du kriegst Bescheid wenn es losgeht.</span>
        </div>
      )}
      {scheduleOn && Array.isArray(schedule?.entries) && schedule.entries.length > 0 && (
        <div className="ww-waiting-polls">
          <div className="ww-section-head"><span>🗓️</span><h3>Programm</h3></div>
          <ScheduleView schedule={schedule} admin={false} onPatch={() => {}} eventStart={event.date} eventEnd={event.endDate} />
        </div>
      )}
      {openPolls.length > 0 && onVote && (
        <div className="ww-waiting-polls">
          <div className="ww-section-head"><span>📊</span><h3>Umfragen</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {openPolls.map(p => (
              <PollCard
                key={p.id} poll={p} me={me} admin={false} members={[]}
                votes={pollVotes.filter(v => v.poll === p.id)}
                onVote={onVote} onUpdate={() => {}} onDelete={() => {}}
              />
            ))}
          </div>
        </div>
      )}
      <button className="ww-text-btn" onClick={onLeave}><X size={14} /> Event verlassen</button>
    </div>
  );
}

// ============================================================
// Event code card (prominent share for hosts at top of Home)
// ============================================================

function EventCodeCard({ event }) {
  const [flash, setFlash] = useState(null);
  const code = event?.code || '';
  if (!code) return null;
  const shareUrl = `${location.origin}/?code=${encodeURIComponent(code)}`;
  const handle = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: event.name,
          text: `Join "${event.name}" mit Code ${code}`,
          url: shareUrl,
        });
        setFlash('Geteilt ✓');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setFlash('Code kopiert ✓');
      }
    } catch (_) { /* user dismissed share sheet — silently ignore */ }
    if (flash !== null) return;
    setTimeout(() => setFlash(null), 1500);
  };
  return (
    <button className="ww-event-code-card" onClick={handle}>
      <div className="ww-event-code-card-left">
        <div className="ww-event-code-card-label">JOIN-CODE</div>
        <div className="ww-event-code-card-val">{code}</div>
      </div>
      <div className="ww-event-code-card-cta">
        {flash || (navigator.share ? '📤 Teilen' : '📋 Kopieren')}
      </div>
    </button>
  );
}

// ============================================================
// Team Split tool — random crew into N teams (kein Scoring)
// ============================================================

function TeamSplitView({ event, members, admin, onSaveEvent }) {
  const tools = event.tools || {};
  const teams = tools.team_split?.teams || [];
  const couples = useContext(CouplesContext);
  const [mode, setMode] = useState('mix');
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const ids = Object.keys(usersById);
  const maxTeams = Math.min(6, Math.floor(ids.length / 2));

  const save = (list) => onSaveEvent({ tools: { ...tools, team_split: { n: list.length || 2, teams: list } } }, { quiet: true });
  const draw = (n, m = mode) => save(dealTeams(ids, n, couples, m));

  if (!admin && !teams.length) {
    return (
      <div className="ab-empty">
        <div className="ab-empty-emoji">🎲</div>
        <h3>Noch keine Teams</h3>
        <p>Sobald ein Host auslost, stehen sie hier.</p>
      </div>
    );
  }
  return (
    <div className="gg">
      {admin && (maxTeams < 2 ? (
        <p className="gg-hint">Zum Auslosen braucht es mindestens 4 Leute im Event.</p>
      ) : (
        <div className="gg-card">
          <div className="gg-card-head"><b>Wie viele Teams?</b>{teams.length > 0 && <button className="gg-link" onClick={() => save([])}>Leeren</button>}</div>
          <div className="gg-seg">
            {Array.from({ length: maxTeams - 1 }, (_, i) => i + 2).map(n => (
              <button key={n} className={teams.length === n ? 'on' : ''} onClick={() => draw(n)}>{n}</button>
            ))}
          </div>
          {couples.length > 0 && <CoupleModeSeg mode={mode} onChange={(m) => { setMode(m); if (teams.length) draw(teams.length, m); }} />}
          {teams.length > 0 && <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => draw(teams.length)}><Dice5 size={18} /><span>Neu auslosen</span></button>}
          <div className="gg-hint">Alle sehen das Ergebnis. Teamspiele schlagen diese Teams beim Start vor.</div>
        </div>
      ))}
      {teams.map((team, i) => {
        const color = ENTRANT_PALETTE[i % ENTRANT_PALETTE.length];
        return (
          <div key={i} className="gg-setup-team-box" style={{ borderColor: color }}>
            <div className="gg-setup-team-head" style={{ color }}><span>Team {String.fromCharCode(65 + i)}</span><small>{team.length} Leute</small></div>
            <div className="gg-setup-people">
              {team.filter(u => usersById[u]).map(uid => (
                <span key={uid} className="gg-setup-person" style={{ borderColor: color }}>{usersById[uid].emoji || '🍺'} {usersById[uid].displayName}</span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
// Overview (leaderboard / standings)
// ============================================================

function OverviewView({ me, members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, onShowUserDetail }) {
  const leaderboard = useMemo(() => members
    .map(m => {
      const u = m.expand?.user; if (!u) return null;
      const s = statsMap[u.id] || {};
      return { ...u, points: computeTotalPoints(u.id, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party) };
    })
    .filter(Boolean)
    .sort((a, b) => b.points - a.points),
    [members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries]);

  const myEntry = leaderboard.find(u => u.id === me.id);
  const rankOf = (list, x) => list.filter(y => y.points > x.points).length; // ties share a place
  const couples = useContext(CouplesContext);
  const [byCouple, setByCouple] = useState(false);
  const showCouples = byCouple && couples.length > 1;
  const rows = !showCouples ? leaderboard : couples.map(c => {
    const [a, b] = c.map(id => leaderboard.find(u => u.id === id));
    return a && b ? {
      id: c.join('|'), emoji: `${a.emoji || '🍺'}${b.emoji || '🍺'}`, displayName: `${a.displayName} & ${b.displayName}`,
      points: a.points + b.points, mine: c.includes(me.id), couple: true,
    } : null;
  }).filter(Boolean).sort((a, b) => b.points - a.points);
  const maxPoints = Math.max(1, ...rows.map(u => u.points));

  return (
    <>
      <div className="ww-stats-row">
        <StatPill label="Punkte" value={myEntry?.points || 0} accent />
        <StatPill label="Rang" value={myEntry ? `#${rankOf(leaderboard, myEntry) + 1}` : '–'} />
      </div>
      <section className="ww-section">
        <div className="ww-section-head"><Trophy size={16} /><h3>Rangliste</h3></div>
        {couples.length > 1 && (
          <div className="ch-seg" role="tablist" style={{ marginBottom: 10 }}>
            <button role="tab" aria-selected={!showCouples} className={!showCouples ? 'on' : ''} onClick={() => setByCouple(false)}>Einzeln</button>
            <button role="tab" aria-selected={showCouples} className={showCouples ? 'on' : ''} onClick={() => setByCouple(true)}>💞 Pärchen</button>
          </div>
        )}
        <div className="ww-board">
          {rows.map((u) => (
            <button key={u.id} className={`ww-board-row clickable ${u.id === me.id || u.mine ? 'me' : ''} ${u.couple ? 'couple' : ''}`} onClick={() => !u.couple && onShowUserDetail?.(u.id)}>
              <div className="ww-board-rank">{rankBadge(rankOf(rows, u))}</div>
              <div className="ww-board-emoji">{u.emoji || '🍺'}</div>
              <div className="ww-board-name">{u.displayName || u.email}{u.id === me.id && <span className="ww-you">DU</span>}</div>
              <div className="ww-board-bar-wrap">
                <div className="ww-board-bar" style={{ width: `${(u.points / maxPoints) * 100}%` }} />
              </div>
              <div className="ww-board-pts">{u.points}<span>pkt</span></div>
            </button>
          ))}
          {leaderboard.length === 0 && <div className="ww-empty">Noch keiner gepunktet 💀</div>}
        </div>
      </section>
    </>
  );
}

// ============================================================
// Module header (title + gear for host)
// ============================================================

function ModuleHeader({ title, admin, onOpenSettings }) {
  return (
    <div className="ww-mod-header">
      <h3 className="ww-mod-header-title">{title}</h3>
      {admin && (
        <button className="ww-icon-btn ww-icon-btn-sm" onClick={onOpenSettings} aria-label="Live Settings">
          <Settings size={14} />
        </button>
      )}
    </div>
  );
}

function StatPill({ label, value, accent }) {
  return (
    <div className={`ww-stat ${accent ? 'accent' : ''}`}>
      <div className="ww-stat-val">{value}</div>
      <div className="ww-stat-lbl">{label}</div>
    </div>
  );
}

function rankBadge(i) {
  if (i === 0) return '🥇';
  if (i === 1) return '🥈';
  if (i === 2) return '🥉';
  return `${i + 1}.`;
}

// ============================================================
// Jeopardy module
// ============================================================

// Read-only recap of a finished round: every question with its answer
// and who won it. Shown when a past round is expanded in the history.
function JeoBoardReadonly({ round, usersById }) {
  const cats = round?.categories || [];
  const byCat = {};
  for (const c of cats) byCat[c] = [];
  for (const q of (round?.questions || [])) {
    if (!byCat[q.category]) byCat[q.category] = [];
    byCat[q.category].push(q);
  }
  for (const c of cats) byCat[c].sort((a, b) => (a.level || 0) - (b.level || 0));
  return (
    <div className="ww-jeo-recap">
      {cats.map((c, ci) => (
        <div key={c} className="ww-jeo-recap-cat">
          {round?.boards === 2 && (ci === 0 || ci === round.split) && (
            <div className="ww-label" style={{ marginTop: ci ? 10 : 0 }}>{ci ? 'BOARD 2 · DOPPELTE PUNKTE' : 'BOARD 1'}</div>
          )}
          <div className="ww-jeo-recap-cat-name">{c}</div>
          {(byCat[c] || []).map((q, i) => {
            const w = q.winnerUserId ? usersById[q.winnerUserId] : null;
            const isFlag = q.type === 'flag' && q.flagCode;
            const isColor = q.type === 'color' && q.color;
            return (
              <div key={i} className="ww-jeo-recap-row">
                <span className="ww-jeo-recap-pts">{qPoints(q)}</span>
                <div className="ww-jeo-recap-qa">
                  <div className="ww-jeo-recap-q">
                    {isFlag ? <>{flagEmoji(q.flagCode)} Welches Land?</> : q.q}
                  </div>
                  <div className="ww-jeo-recap-a">{isColor
                    ? <><i className="jc-dot" style={{ background: `#${q.color.hex}` }} /> {q.color.result?.guesses?.length ? `bester Tipp ${q.color.result.guesses[0].score} %` : 'nicht gespielt'}</>
                    : <>→ {q.a}</>}</div>
                </div>
                <span className="ww-jeo-recap-w">{isColor && (q.winners || []).length ? q.winners.map(u => usersById[u]?.emoji || '🍺').join('') : w ? (w.emoji || '🍺') : '—'}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// Renders a Jeopardy prompt: a big flag for flag-type questions, else text.
function JeoPrompt({ q }) {
  if (q?.type === 'flag' && q.flagCode) {
    return (
      <div className="ww-jeo-flag-wrap">
        <div className="ww-jeo-flag">{flagEmoji(q.flagCode)}</div>
        <div className="ww-jeo-flag-prompt">{q.q}</div>
      </div>
    );
  }
  return <div className="ww-jeo-question">{q.q}</div>;
}

// Remote mode: the dran player types their answer here; it's broadcast to the
// others to judge.
function JeoTypeAnswer({ onSubmit }) {
  const [text, setText] = useState('');
  const valid = text.trim().length >= 1;
  return (
    <div style={{ marginTop: 10 }}>
      <label className="ww-label">🤫 DEINE ANTWORT (tippen)</label>
      <input
        className="ww-input" value={text} maxLength={200} autoFocus
        placeholder="Antwort eingeben…"
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && valid) onSubmit(text.trim()); }}
      />
      <button className={`ww-big-cta green ${valid ? '' : 'disabled'}`} disabled={!valid}
        onClick={() => onSubmit(text.trim())}>
        <Check size={20} /><span>Antwort abschicken</span>
      </button>
      <p className="ww-muted" style={{ fontSize: 11, marginTop: 6, textAlign: 'center' }}>
        Die anderen sehen deine Antwort erst nach dem Abschicken.
      </p>
    </div>
  );
}

// Answer countdown. Driven from the persisted `answerStartedAt` timestamp so it
// stays in sync on every device via realtime. Purely visual — when it hits 0 it
// flashes "Zeit abgelaufen" and buzzes; the host still decides richtig/falsch.
function JeoCountdown({ startedAt, seconds }) {
  const total = Number(seconds) || 0;
  const start = startedAt ? new Date(startedAt).getTime() : 0;
  const calc = () => (!total || !start) ? total : Math.max(0, total - Math.floor((Date.now() - start) / 1000));
  const [remaining, setRemaining] = useState(calc);
  const buzzedRef = useRef(false);
  useEffect(() => {
    if (!total || !start) return;
    buzzedRef.current = false;
    const tick = () => {
      const rem = calc();
      setRemaining(rem);
      if (rem <= 0 && !buzzedRef.current) {
        buzzedRef.current = true;
        try { navigator.vibrate?.([120, 60, 120]); } catch (_) {}
      }
    };
    tick();
    const iv = setInterval(tick, 250);
    return () => clearInterval(iv);
  }, [total, start]);
  if (!total || !start) return null;
  const pct = Math.max(0, Math.min(100, (remaining / total) * 100));
  const expired = remaining <= 0;
  const danger = !expired && remaining <= 5;
  return (
    <div className={`ww-jeo-timer ${danger ? 'danger' : ''} ${expired ? 'expired' : ''}`}>
      <div className="ww-jeo-timer-bar"><div className="ww-jeo-timer-fill" style={{ width: `${pct}%` }} /></div>
      <div className="ww-jeo-timer-label">{expired ? '⏱ Zeit abgelaufen!' : `⏱ ${remaining}s`}</div>
    </div>
  );
}

// ---------- Farbgedächtnis ----------
// Colour tiles: a logo or flag with one striking colour left out (marked {C}
// in its SVG), or a picture with a mask (see colorImage.js). Everybody dials that colour in secret, the host reveals, the
// best team gets the points (see colorGuess / colorReveal in jeopardy_lib.js).

const isJeoColorCat = (c) => String(c || '').toLowerCase().replace(/ä/g, 'ae') === 'farbgedaechtnis';

const hsbToHex = (h, s, b) => {
  s /= 100; b /= 100;
  const f = (n) => { const k = (n + h / 60) % 6; return b - b * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
};

const JEO_COLOR_KIND = { flag: 'Flagge', logo: 'Logo', photo: 'Bild' };

// Picture tiles: original + mask, decoded once per size. Built-in photos are
// static files (public/jeo), uploads come from jeo_color_images.
const jeoPicCache = new Map();
function loadJeoPic(color, max) {
  const key = `${color.id}@${max}`;
  if (!jeoPicCache.has(key)) {
    const p = (async () => {
      const urls = color.rec ? await jeoColorImageUrls(color.rec, [color.image, color.mask])
        : [`${color.src}.webp?v=2`, `${color.src}-mask.webp?v=2`].map(f => `${import.meta.env.BASE_URL}${f}`);
      const [img, msk] = await Promise.all(urls.map(async (u) => {
        const r = await fetch(u);
        if (!r.ok) throw new Error(`Bild ${r.status}`);
        return createImageBitmap(await r.blob());
      }));
      const f = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * f), h = Math.round(img.height * f);
      const px = (bmp) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(bmp, 0, 0, w, h);
        return x.getImageData(0, 0, w, h).data;
      };
      const m = px(msk), mask = new Uint8Array(w * h);
      for (let i = 0; i < mask.length; i++) mask[i] = m[i * 4];
      return { w, h, src: px(img), mask };
    })();
    p.catch(() => jeoPicCache.delete(key));
    jeoPicCache.set(key, p);
  }
  return jeoPicCache.get(key);
}

function JeoColorPhoto({ color, fill, small, original }) {
  const ref = useRef(null);
  const [pic, setPic] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    setErr(false);
    loadJeoPic(color, small ? 240 : 640).then(p => { if (alive) setPic(p); }, () => { if (alive) setErr(true); });
    return () => { alive = false; };
  }, [color.id, small]);
  useEffect(() => {
    const c = ref.current;
    if (!pic || !c) return undefined;
    const raf = requestAnimationFrame(() => {
      if (c.width !== pic.w || c.height !== pic.h) { c.width = pic.w; c.height = pic.h; }
      const out = new ImageData(pic.w, pic.h);
      if (original) out.data.set(pic.src);
      else fillMasked(pic.src, pic.mask, pic.w, pic.h, color.hex, fill ? hexToRgb(fill) : null, out.data);
      c.getContext('2d').putImageData(out, 0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [pic, fill, original, color.hex]);
  return (
    <div className={`jc-art photo ${small ? 'small' : ''}`}>
      {pic ? <canvas ref={ref} width={pic.w} height={pic.h} /> : <span className="jc-photo-wait">{err ? 'Bild nicht verfügbar' : 'Bild lädt …'}</span>}
    </div>
  );
}

// fill: a hex (guess or original) or null = hatched "missing". original: show
// the untouched picture (same as fill = the target colour for logos / flags).
function JeoColorArt(props) {
  return props.color?.kind === 'photo' ? <JeoColorPhoto {...props} /> : <JeoColorSvg {...props} />;
}

function JeoColorSvg({ color, fill, small }) {
  const pid = useId().replace(/:/g, '');
  const html = useMemo(() => {
    const svg = String(color?.svg || '');
    const vb = (svg.match(/viewBox="[\d.\s-]*?([\d.]+)\s+[\d.]+"/) || [])[1];
    const w = (Number(vb) || 24) / 10;
    const defs = `<defs><pattern id="jc${pid}" patternUnits="userSpaceOnUse" width="${w}" height="${w}" patternTransform="rotate(45)"><rect width="${w}" height="${w}" fill="#a1a1aa"/><rect width="${w / 2}" height="${w}" fill="#52525b"/></pattern></defs>`;
    const paint = fill ? `#${String(fill).replace('#', '')}` : `url(#jc${pid})`;
    return svg.replace(/\{C\}/g, paint).replace(/^(<svg[^>]*>)/, `$1${defs}`);
  }, [color?.svg, fill, pid]);
  return <div className={`jc-art ${color?.kind === 'flag' ? 'flag' : 'logo'} ${small ? 'small' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Host: turn an own picture into a colour tile. Tap the colour that should be
// missing, fix the edges with brush / eraser, name it, done.
const JEO_PIC_MAX = 900;
function JeoPicEditor({ eventId, file, onDone, onClose }) {
  const canvasRef = useRef(null);
  const st = useRef(null); // { w, h, src, lab, raw, undo: [masks], seed }
  const drag = useRef(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState('fill'); // fill | add | erase | pick
  const [tol, setTol] = useState(30);
  const [everywhere, setEverywhere] = useState(false);
  const [size, setSize] = useState(4); // brush, % of the width
  const [test, setTest] = useState(null); // preview colour, null = hatch
  const [hex, setHex] = useState(null);
  const [picked, setPicked] = useState(false); // hex chosen by hand
  const [share, setShare] = useState(0);
  const [undoN, setUndoN] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const testRef = useRef(null); testRef.current = test;
  const hexRef = useRef(null); hexRef.current = hex;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const bmp = await createImageBitmap(file);
        const f = Math.min(1, JEO_PIC_MAX / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * f)), h = Math.max(1, Math.round(bmp.height * f));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.fillStyle = '#e4e4e7'; x.fillRect(0, 0, w, h); // transparent PNGs
        x.drawImage(bmp, 0, 0, w, h);
        const src = x.getImageData(0, 0, w, h).data;
        if (!alive) return;
        st.current = { w, h, src, lab: toLab(src), raw: new Uint8Array(w * h), undo: [], seed: null, canvas: c };
        setReady(true);
      } catch { if (alive) setErr('Das Bild lässt sich nicht öffnen. Nimm ein JPG, PNG oder WebP.'); }
    })();
    return () => { alive = false; };
  }, [file]);

  const paint = useCallback((quick) => {
    const s = st.current, c = canvasRef.current;
    if (!s || !c) return;
    const out = new ImageData(s.w, s.h);
    fillMasked(s.src, quick ? s.raw : finishMask(s.raw, s.w, s.h), s.w, s.h, hexRef.current || '808080', testRef.current ? hexToRgb(testRef.current) : null, out.data);
    c.getContext('2d').putImageData(out, 0, 0);
  }, []);
  // After every change of the area: new target colour, share, repaint.
  const settle = useCallback((keepHex) => {
    const s = st.current;
    const d = dominantColor(s.src, s.lab, s.raw);
    if (!keepHex || !d.hex) { hexRef.current = d.hex; setHex(d.hex); setPicked(false); }
    setShare(d.share); setUndoN(s.undo.length);
    paint();
  }, [paint]);
  useEffect(() => { if (ready) paint(); }, [ready, test, hex, paint]);

  const push = () => { const s = st.current; s.undo.push(s.raw.slice()); if (s.undo.length > 15) s.undo.shift(); };
  const applySeed = (t, all) => {
    const s = st.current;
    if (!s?.seed) return;
    s.raw = s.undo[s.undo.length - 1].slice();
    selectSimilar(s.lab, s.w, s.h, s.seed.x, s.seed.y, t, all, s.raw);
    settle();
  };
  const pos = (e) => {
    const r = canvasRef.current.getBoundingClientRect(), s = st.current;
    return { x: Math.max(0, Math.min(s.w - 1, Math.round((e.clientX - r.left) / r.width * s.w))), y: Math.max(0, Math.min(s.h - 1, Math.round((e.clientY - r.top) / r.height * s.h))) };
  };
  const down = (e) => {
    const s = st.current;
    if (!s || e.button > 0) return;
    const p = pos(e);
    setErr('');
    if (mode === 'pick') {
      const i = (p.y * s.w + p.x) * 4;
      const h = [s.src[i], s.src[i + 1], s.src[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
      setHex(h); setPicked(true);
      return;
    }
    push();
    if (mode === 'fill') { s.seed = p; applySeed(tol, everywhere); return; }
    s.seed = null;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = p;
    brush(s.raw, s.w, s.h, p.x, p.y, size / 100 * s.w / 2, mode === 'add' ? 255 : 0);
    paint(true);
  };
  const move = (e) => {
    if (!drag.current) return;
    const s = st.current, p = pos(e), a = drag.current, r = size / 100 * s.w / 2;
    const n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / Math.max(1, r / 2)));
    for (let i = 1; i <= n; i++) brush(s.raw, s.w, s.h, a.x + (p.x - a.x) * i / n, a.y + (p.y - a.y) * i / n, r, mode === 'add' ? 255 : 0);
    drag.current = p;
    paint(true);
  };
  const up = () => { if (drag.current) { drag.current = null; settle(picked); } };
  const undo = () => { const s = st.current; if (!s?.undo.length) return; s.raw = s.undo.pop(); s.seed = null; settle(); };

  const problem = !share ? 'Tippe im Bild auf die Farbe, die fehlen soll.'
    : share < 0.01 ? 'Die Fläche ist zu klein, man erkennt sie kaum.'
    : !isColorful(hex) ? 'Schwarz, Weiß und Grau lassen sich schlecht erraten. Nimm eine kräftigere Farbe.'
    : name.trim().length < 2 ? 'Gib dem Bild noch einen Namen.' : '';
  const save = async () => {
    const s = st.current;
    setBusy(true); setErr('');
    try {
      const blob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('Bild konnte nicht gespeichert werden'))), type, q));
      const mask = finishMask(s.raw, s.w, s.h), id = new ImageData(s.w, s.h);
      for (let i = 0; i < mask.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = mask[i]; id.data[i * 4 + 3] = 255; }
      const mc = document.createElement('canvas'); mc.width = s.w; mc.height = s.h; mc.getContext('2d').putImageData(id, 0, 0);
      await addJeoColorImage(eventId, { name: name.trim(), hex, image: await blob(s.canvas, 'image/jpeg', 0.88), mask: await blob(mc, 'image/png') });
      onDone();
    } catch (e) { setErr(e?.status === 403 || e?.status === 400 ? 'Speichern nicht möglich. Bilder hochladen dürfen nur Hosts dieses Events.' : (e.message || 'Fehler beim Speichern')); setBusy(false); }
  };

  const modes = [['fill', '🪄', 'Fläche'], ['add', '🖌️', 'Pinsel'], ['erase', '🧽', 'Radierer'], ['pick', '💧', 'Pipette']];
  const hint = { fill: 'Antippen wählt die zusammenhängende Fläche aus. Nochmal tippen nimmt weitere dazu.', add: 'Mal Stellen dazu, die noch fehlen. Übrige Farbreste verraten die Lösung.', erase: 'Nimm weg, was nicht dazugehört.', pick: 'Tippe auf den Farbton, den man genau treffen soll.' }[mode];
  return (
    <ModuleSettingsDrawer title="🎨 Neues Bild" onClose={onClose}>
      <div className="jp-editor" data-noswipe>
        <div className="jp-stage">{ready
          ? <canvas ref={canvasRef} width={st.current.w} height={st.current.h} className={mode === 'add' || mode === 'erase' ? 'draw' : ''}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          : <div className="jc-photo-wait" style={{ padding: 40 }}>{err ? '' : 'Bild lädt …'}</div>}</div>
        <div className="jp-modes">
          {modes.map(([k, ic, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}><i>{ic}</i>{l}</button>)}
        </div>
        <div className="gg-hint">{hint}</div>
        {mode === 'fill' && (
          <>
            <label className="jp-range"><span>Wie großzügig?</span>
              <input type="range" min={6} max={80} value={tol} onChange={e => { const v = Number(e.target.value); setTol(v); applySeed(v, everywhere); }} />
            </label>
            <button type="button" className={`wz-switch ${everywhere ? 'on' : ''}`} onClick={() => { setEverywhere(!everywhere); applySeed(tol, !everywhere); }}>
              <i /><span><b>Überall im Bild</b><small>Nimmt diese Farbe auch an anderen Stellen dazu.</small></span>
            </button>
          </>
        )}
        {(mode === 'add' || mode === 'erase') && (
          <label className="jp-range"><span>Pinselgröße</span><input type="range" min={1} max={15} value={size} onChange={e => setSize(Number(e.target.value))} /></label>
        )}
        <div className="jp-actions">
          <button type="button" className="gg-link" disabled={!undoN} onClick={undo}>↩︎ Rückgängig</button>
          <button type="button" className="gg-link" disabled={!share} onClick={() => setTest(test ? null : hsbToHex(Math.floor(Math.random() * 360), 80, 85))}>{test ? 'Testfarbe aus' : '🎲 Testfarbe'}</button>
          <span className="jp-target">{hex ? <><i style={{ background: `#${hex}` }} /> gesucht</> : null}</span>
        </div>
        <label className="ww-label" style={{ margin: 0 }}>WAS IST ZU SEHEN?</label>
        <input className="ww-input" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="z. B. Unser alter Bulli" />
        {(err || problem) && <div className="gg-hint" style={{ textAlign: 'center' }}>{err ? <span className="gg-setup-problem">⚠️ {err}</span> : problem}</div>}
        <button className="ww-big-cta green" disabled={busy || !!problem} onClick={save}><Check size={20} /><span>{busy ? 'Speichere …' : 'In den Katalog'}</span></button>
        <p className="ww-muted jc-note">Das Bild sehen nur eingeloggte Mitglieder. Lade nur Bilder hoch, die du verwenden darfst.</p>
      </div>
    </ModuleSettingsDrawer>
  );
}

// Settings card: own pictures for Farbgedächtnis. They land in the general
// catalog; the event they were uploaded for draws them first.
function JeoPicturesCard({ eventId }) {
  const me = pb.authStore.record;
  const [list, setList] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [file, setFile] = useState(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const l = await listJeoColorImages();
      setList(l); setErr('');
    } catch { setList([]); setErr('Bilder konnten nicht geladen werden.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!open || !list?.length) return undefined;
    let alive = true;
    const missing = list.filter(r => !thumbs[r.id]);
    Promise.all(missing.map(async r => [r.id, (await jeoColorImageUrls(r.id, [r.image], '240x240f'))[0]])).then(x => { if (alive && x.length) setThumbs(t => ({ ...t, ...Object.fromEntries(x) })); }, () => {});
    return () => { alive = false; };
  }, [open, list]);
  const del = async (r) => {
    if (!await appConfirm(`„${r.name}" aus dem Katalog löschen? Das Bild ist dann für alle Events weg.`, { title: 'Bild löschen?', okLabel: 'Löschen', destructive: true })) return;
    try { await deleteJeoColorImage(r.id); setList(l => l.filter(x => x.id !== r.id)); } catch { setErr('Löschen hat nicht geklappt.'); }
  };
  const mineN = (list || []).filter(r => r.event === eventId).length;
  return (
    <div className="gg-card">
      <div className="gg-card-head"><b>🎨 Bilder fürs Farbgedächtnis</b>{!!list?.length && <button className="gg-link" onClick={() => setOpen(!open)}>{open ? 'Zuklappen' : `Alle ansehen (${list.length})`}</button>}</div>
      <div className="gg-hint">Lade eigene Bilder hoch und such dir aus, welche Farbe fehlt. In diesem Event kommen sie zuerst dran{mineN ? ` (bisher ${mineN})` : ''}, danach bleiben sie für alle Events im Katalog.</div>
      <label className="jp-upload">
        <Plus size={18} /> Bild hinzufügen
        {/* Explicit types: iOS then hands over HEIC photos as JPEG. */}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f); }} />
      </label>
      {err && <div className="gg-hint"><span className="gg-setup-problem">⚠️ {err}</span></div>}
      {open && !!list?.length && (
        <div className="jp-grid">
          {list.map(r => (
            <div key={r.id} className="jp-cell">
              {thumbs[r.id] ? <img src={thumbs[r.id]} alt="" loading="lazy" /> : <div className="jp-ph" />}
              <div className="jp-cell-name"><i style={{ background: `#${r.hex}` }} />{r.name}</div>
              <small>{r.event === eventId ? 'dieses Event' : (r.expand?.by?.displayName || '')}</small>
              {(r.by === me?.id || me?.role === 'admin') && <button type="button" onClick={() => del(r)} aria-label="Löschen"><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
      )}
      {file && <JeoPicEditor eventId={eventId} file={file} onClose={() => setFile(null)} onDone={() => { setFile(null); setOpen(true); load(); }} />}
    </div>
  );
}

function JeoColorSliders({ value, onChange }) {
  const { h, s, b } = value;
  const full = `#${hsbToHex(h, 100, 100)}`;
  const rows = [
    { k: 'h', label: 'Farbton', max: 360, bg: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' },
    { k: 's', label: 'Sättigung', max: 100, bg: `linear-gradient(90deg,#${hsbToHex(h, 0, b)},#${hsbToHex(h, 100, b)})` },
    { k: 'b', label: 'Helligkeit', max: 100, bg: `linear-gradient(90deg,#000,#${hsbToHex(h, s, 100)})` },
  ];
  return (
    <div className="jc-sliders" style={{ '--jc-full': full }}>
      {rows.map(r => (
        <label key={r.k} className="jc-slider-row">
          <span>{r.label}</span>
          <input type="range" min={0} max={r.max} step={1} value={value[r.k]} className="jc-slider" style={{ background: r.bg }}
            onChange={e => onChange({ ...value, [r.k]: Number(e.target.value) })} />
        </label>
      ))}
    </div>
  );
}

// Result: the original next to every guess, best first; team averages.
function JeoColorResult({ q, teams, usersById, me }) {
  const res = q?.color?.result;
  if (!res) return null;
  const nm = (u) => usersById[u]?.displayName || usersById[u]?.email?.split('@')[0] || '?';
  const em = (u) => usersById[u]?.emoji || '🍺';
  const teamOf = (u) => teams.find(t => (t.members || []).includes(u));
  const winTeams = res.winTeams || [];
  const pts = qPoints(q);
  const winnerLine = teams.length
    ? (winTeams.length ? `🏆 ${winTeams.map(id => teams.find(t => t.id === id)?.name || '?').join(' & ')} +${pts}` : 'Keiner hat abgegeben')
    : ((q.winners || []).length ? `🏆 ${(q.winners || []).map(u => `${em(u)} ${nm(u)}`).join(' & ')} +${pts}` : 'Keiner hat abgegeben');
  return (
    <div className="jc-result">
      <div className="jc-result-art">
        <JeoColorArt color={q.color} fill={q.color.hex} original />
        <div className="jc-target"><i style={{ background: `#${q.color.hex}` }} /> Original</div>
      </div>
      <div className="jc-winner">{winnerLine}</div>
      {teams.length > 0 && res.teamAvg && (
        <div className="jc-teams">
          {teams.filter(t => res.teamAvg[t.id] != null).sort((a, b) => res.teamAvg[b.id] - res.teamAvg[a.id]).map(t => (
            <span key={t.id} className={winTeams.includes(t.id) ? 'win' : ''}>{t.name}: Ø {Number(res.teamAvg[t.id]).toLocaleString('de-DE')} %</span>
          ))}
        </div>
      )}
      <div className="jc-guesses">
        {(res.guesses || []).map(g => (
          <div key={g.u} className={`jc-guess ${g.u === me.id ? 'me' : ''}`}>
            <i style={{ background: `#${g.hex}` }} />
            <span className="jc-guess-name">{em(g.u)} {nm(g.u)}{teams.length && teamOf(g.u) ? <small> · {teamOf(g.u).name}</small> : null}</span>
            <b>{g.score} %</b>
          </div>
        ))}
      </div>
    </div>
  );
}

// Open colour tile: everybody guesses on their own phone.
function JeoColorRound({ q, round, qi, eventId, me, admin, players, teams, usersById, onClose }) {
  const qkey = `${round.id}:${qi}`;
  const done = q.colorDone || [];
  const shown = q.color?.shown || null; // step 2: everybody's colour, no scores yet
  const iPlay = players.some(p => p.id === me.id);
  const iDone = done.includes(me.id);
  const [val, setVal] = useState(() => ({ h: Math.floor(Math.random() * 360), s: 60, b: 80 }));
  const [editing, setEditing] = useState(false);
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!iDone || shown) return;
    let alive = true;
    getMyJeoColorGuess(qkey).then(r => { if (alive && r?.color) { setMine(r.color); setVal({ h: r.color.h, s: r.color.s, b: r.color.b }); } });
    return () => { alive = false; };
  }, [qkey, iDone, shown]);
  const submit = async () => {
    setBusy(true); setErr('');
    try { await jeoColorGuess(eventId, round.id, qi, val); setMine({ ...val, hex: hsbToHex(val.h, val.s, val.b) }); setEditing(false); }
    catch (e) { setErr(e.message || 'Fehler'); }
    finally { setBusy(false); }
  };
  const step = async (which) => {
    if (which === 'show' && done.length < players.length && !await appConfirm(`Erst ${done.length} von ${players.length} haben abgegeben. Trotzdem die Tipps zeigen? Danach kann niemand mehr abgeben.`, { title: 'Tipps zeigen?', okLabel: 'Zeigen' })) return;
    setBusy(true); setErr('');
    try { await jeoColorReveal(eventId, round.id, qi, which); } catch (e) { setErr(e.message || 'Fehler'); } finally { setBusy(false); }
  };
  const guessing = !shown && iPlay && (!iDone || editing);
  const hex = hsbToHex(val.h, val.s, val.b);
  const name = q.color?.name || q.a;
  const nm = (u) => usersById[u]?.displayName || usersById[u]?.email?.split('@')[0] || '?';
  const teamOf = (u) => teams.find(t => (t.members || []).includes(u));
  const shownSorted = shown ? [...shown].sort((a, b) => {
    const ta = teams.indexOf(teamOf(a.u)), tb = teams.indexOf(teamOf(b.u));
    return ta - tb || nm(a.u).localeCompare(nm(b.u));
  }) : [];
  return (
    <ModuleSettingsDrawer title={`🎨 Farbgedächtnis · ${qPoints(q)} Pkt`} onClose={onClose}>
      <div className="jc-head">
        <div className="jc-kind">{JEO_COLOR_KIND[q.color?.kind] || 'Logo'}</div>
        <div className="jc-name">{name}</div>
        <div className="jc-sub">{shown
          ? 'Das haben alle eingestellt. Gleich kommt das Original.'
          : 'Welche Farbe fehlt? Stell sie aus dem Gedächtnis ein. Alle spielen mit, das Team mit dem besten Schnitt bekommt die Punkte.'}</div>
      </div>
      {shown ? (
        shownSorted.length ? (
          <div className="jc-shown">
            {shownSorted.map(g => (
              <div key={g.u} className={`jc-shown-cell ${g.u === me.id ? 'me' : ''}`}>
                <JeoColorArt color={q.color} fill={g.hex} small />
                <div className="jc-shown-name">{usersById[g.u]?.emoji || '🍺'} {nm(g.u)}</div>
                {teams.length > 0 && teamOf(g.u) && <div className="jc-shown-team">{teamOf(g.u).name}</div>}
              </div>
            ))}
          </div>
        ) : <div className="ww-muted" style={{ fontSize: 13, textAlign: 'center', margin: '10px 0' }}>Keiner hat abgegeben.</div>
      ) : (
        <JeoColorArt color={q.color} fill={guessing ? hex : (iDone && mine ? mine.hex : null)} />
      )}
      {shown ? null : guessing ? (
        <>
          <JeoColorSliders value={val} onChange={setVal} />
          <button className="ww-big-cta green" disabled={busy} onClick={submit}>
            <Check size={20} /><span>{iDone ? 'Änderung abgeben' : 'Farbe abgeben'}</span>
          </button>
          <p className="ww-muted jc-note">Night Shift oder True Tone verfälschen die Farben. Am besten kurz ausschalten.</p>
        </>
      ) : iDone ? (
        <div className="jc-done">
          {mine && <i style={{ background: `#${mine.hex}` }} />}
          <span>✓ Abgegeben. Warte auf die anderen …</span>
          <button className="gg-link" onClick={() => setEditing(true)}>Ändern</button>
        </div>
      ) : (
        <div className="ww-muted" style={{ fontSize: 13, textAlign: 'center', margin: '10px 0' }}>Du spielst in dieser Runde nicht mit, schau einfach zu.</div>
      )}
      {err && <div className="gg-setup-problem" style={{ textAlign: 'center', fontSize: 13 }}>⚠️ {err}</div>}
      {!shown && (
        <div className="jc-progress">
          <span>{done.length} von {players.length} abgegeben</span>
          <div>{players.map(p => <span key={p.id} className={done.includes(p.id) ? 'on' : ''} title={p.displayName}>{p.emoji || '🍺'}</span>)}</div>
        </div>
      )}
      {admin && !shown && (
        <button className="ww-big-cta" disabled={busy} onClick={() => step('show')}>
          <Eye size={20} /><span>Tipps zeigen</span>
        </button>
      )}
      {admin && shown && (
        <button className="ww-big-cta green" disabled={busy} onClick={() => step('reveal')}>
          <Sparkles size={20} /><span>Auflösen</span>
        </button>
      )}
      {!admin && <p className="ww-muted jc-note">{shown ? 'Der Host löst gleich auf.' : 'Wenn alle abgegeben haben, sehen alle die Tipps.'}</p>}
    </ModuleSettingsDrawer>
  );
}

function JeopardyView({ me, jeopardy, members, admin, active, onPatch, onOpenSettings, onJeopardyRegenerate, onStartRound }) {
  const [expandedRound, setExpandedRound] = useState(null); // round id whose board is expanded in history
  const [compliment, setCompliment] = useState(null); // spicy-mode popup text
  const [regenBusy, setRegenBusy] = useState(false); // regenerating the open question
  // My last verdict, undoable for a few seconds ("Falsch gewertet · Rückgängig").
  const [undo, setUndo] = useState(null);
  // Host correction sheet for an already judged tile: { ri, qi }.
  const [fixTile, setFixTile] = useState(null);
  // Farbgedächtnis: result sheet of a revealed colour tile { ri, qi }.
  const [colorView, setColorView] = useState(null);
  const colorSeenRef = useRef(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(u => (u === undo ? null : u)), 10000);
    return () => clearTimeout(t);
  }, [undo]);
  // Aufgedeckte Lösungen — NUR lokal auf diesem Gerät, nichts wird gesynct.
  // Jeder entscheidet für sich, ob er aufdeckt; der dran-Spieler nie.
  const [revealedKeys, setRevealedKeys] = useState(() => new Set());
  const celebratedRef = useRef(null); // question keys I've already been complimented for

  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);

  const rounds = jeopardy?.rounds || [];
  const currentRoundIdx = rounds.length === 0 ? -1 : rounds.length - 1;
  const currentRound = currentRoundIdx >= 0 ? rounds[currentRoundIdx] : null;
  const participants = (jeopardy?.participants || []).map(uid => usersById[uid]).filter(Boolean);
  const positionPts = jeopardy?.pointsPerPosition || [];
  const hostPlays = !!jeopardy?.hostPlays;
  // A running round plays with the teams it started with.
  const teams = jeoRoundTeams(currentRound && !currentRound.finishedAt ? currentRound : null, jeopardy);
  const teamMode = teams.length > 0;
  const teamById = useMemo(() => { const m = {}; for (const t of teams) m[t.id] = t; return m; }, [teams]);
  const myTeamId = teamMode ? jeopardyTeamOf(teams, me.id) : null;
  const remote = !!jeopardy?.remoteMode;
  const spicy = !!jeopardy?.spicyMode;
  const answerSeconds = Number(jeopardy?.answerSeconds) || 0; // 0 = kein Limit
  // Antworten-verstecken: solange an, sieht NIEMAND die Lösung von selbst —
  // jeder außer dem dran-Spieler kann sie sich per Knopf NUR FÜR SICH selbst
  // aufdecken (rein lokal, kein Sync). Der dran-Spieler sieht sie nie, auch
  // nicht wenn andere aufdecken.
  const hideAnswers = !!jeopardy?.hideAnswers;

  // Spicy mode: pop a dirty compliment on MY screen when I just won a
  // HIGH-VALUE question (≥400 pts). Detected via realtime; seed the
  // "already celebrated" set on first run so old wins don't replay.
  useEffect(() => {
    const mineHigh = [];
    for (const r of rounds) {
      (r.questions || []).forEach((q, qi) => {
        if (q.winnerUserId === me.id && qPoints(q) >= 400) mineHigh.push(`${r.id || '?'}:${qi}`);
      });
    }
    if (celebratedRef.current === null) { celebratedRef.current = new Set(mineHigh); return; }
    if (!spicy) { celebratedRef.current = new Set(mineHigh); return; }
    const fresh = mineHigh.find(k => !celebratedRef.current.has(k));
    celebratedRef.current = new Set(mineHigh);
    if (fresh) setCompliment(pickCompliment());
  }, [rounds, spicy, me.id]);

  // The "active question" is always data-driven now (both modes are shared,
  // turn-based): any question flagged `opened` and not yet won shows on
  // EVERYONE's screen via realtime.
  const activeOpen = useMemo(() => {
    if (!currentRound) return null;
    for (let qi = 0; qi < currentRound.questions.length; qi++) {
      const q = currentRound.questions[qi];
      if (q.opened && !q.winnerUserId) return { ri: currentRoundIdx, qi };
    }
    return null;
  }, [currentRound, currentRoundIdx]);

  // 2 boards: the round's categories are split at `split`; board 2 counts double.
  const allCats = currentRound?.categories || jeopardy?.categories || [];
  const twoBoards = currentRound?.boards === 2 && Number(currentRound?.split) > 0;
  const board = twoBoards && currentRound.board === 2 ? 2 : 1;
  const categories = twoBoards ? (board === 1 ? allCats.slice(0, currentRound.split) : allCats.slice(currentRound.split)) : allCats;
  const onBoard = (q) => !twoBoards || (q.board === 2 ? 2 : 1) === board;
  const tileDone = (q) => !!q.winnerUserId || !!q.resolved || !!q.revealed || (Array.isArray(q.triedUsers) && q.triedUsers.length > 0);
  const boardDone = !!currentRound && (currentRound.questions || []).filter(onBoard).every(tileDone);

  const scoresByUser = useMemo(() => currentRound ? jeopardyRoundScores(currentRound, jeopardy) : {}, [currentRound, jeopardy]);

  // Colour tiles are played by everybody: participants plus team members.
  const colorPlayers = useMemo(() => {
    const ids = new Set(jeopardy?.participants || []);
    for (const t of teams) for (const u of (t.members || [])) ids.add(u);
    return [...ids].map(id => usersById[id]).filter(Boolean);
  }, [jeopardy?.participants, teams, usersById]);
  // A colour tile was just revealed → show everybody the result once.
  useEffect(() => {
    const keys = [];
    (currentRound?.questions || []).forEach((q, qi) => { if (q.type === 'color' && q.color?.result) keys.push(`${currentRound.id}:${qi}`); });
    if (colorSeenRef.current === null) { colorSeenRef.current = new Set(keys); return; }
    const fresh = keys.find(k => !colorSeenRef.current.has(k));
    colorSeenRef.current = new Set(keys);
    if (fresh) setColorView({ ri: currentRoundIdx, qi: Number(fresh.split(':').pop()) });
  }, [currentRound, currentRoundIdx]);
  const ranking = useMemo(() => Object.entries(scoresByUser).sort((a, b) => b[1] - a[1]), [scoresByUser]);

  const myRoundScore = scoresByUser[me.id] || 0;
  const totalEventPts = computeJeopardyPoints(me.id, jeopardy);

  if (!jeopardy) {
    return (
      <>
        <ModuleHeader title="🎤 Jeopardy" admin={admin} onOpenSettings={onOpenSettings} />
        <div className="ww-empty">Host muss erst eine Runde starten (Zahnrad oben rechts).</div>
      </>
    );
  }

  // Resolved helpers preserve triedUsers so penalties stick after right/close.

  // --- hostPlays helpers ---
  // Patches one question. `advanceTurn=true` also rotates pickerIdx by 1 so
  // the next player gets to pick a tile — except for a tile the host re-opened
  // for a second try: its turn already passed, so judging it again doesn't
  // move the rotation a second time.
  const resolveQuestion = (ri, qi, qPatch, advanceTurn) => {
    const next = rounds.map((r, i) => {
      if (i !== ri) return r;
      const cur = r.questions[qi];
      const advance = advanceTurn && !cur?.reopened;
      const qs = r.questions.map((q, j) => j === qi ? { ...q, ...qPatch, ...(advanceTurn ? { reopened: false } : {}) } : q);
      let pickerIdx = r.pickerIdx || 0;
      const len = (r.pickerOrder || []).length;
      if (advance && len > 0) pickerIdx = (pickerIdx + 1) % len;
      return { ...r, questions: qs, pickerIdx };
    });
    onPatch({ rounds: next });
    return next[ri];
  };

  // Judge a tile and remember the state before, so whoever judged can undo a
  // slip ("Falsch" instead of "Richtig") right away — before the game moves on.
  const judge = (ri, qi, qPatch, label) => {
    const before = rounds[ri]; const prevQ = before?.questions?.[qi]; if (!prevQ) return;
    const after = resolveQuestion(ri, qi, { ...qPatch, answeredBy: prevQ.currentlyAnswering || qPatch.winnerUserId || null }, true);
    setUndo({ ri, qi, roundId: before.id, prevQ, prevPickerIdx: before.pickerIdx || 0, nextPickerIdx: after?.pickerIdx || 0, label });
  };
  // Only while nothing happened since: no other tile opened, turn unchanged.
  // Otherwise the host fixes the tile from the board instead.
  const undoStillPossible = (u) => {
    const r = u && rounds[u.ri];
    if (!r || r.id !== u.roundId || r.finishedAt) return false;
    if ((r.pickerIdx || 0) !== u.nextPickerIdx) return false;
    return !(r.questions || []).some((q, j) => j !== u.qi && q.opened && !q.winnerUserId);
  };
  const undoVerdict = () => {
    const u = undo; setUndo(null);
    if (!undoStillPossible(u)) return;
    const next = rounds.map((x, i) => i !== u.ri ? x : {
      ...x, pickerIdx: u.prevPickerIdx,
      questions: x.questions.map((q, j) => j === u.qi ? u.prevQ : q),
    });
    onPatch({ rounds: next });
  };

  const openTileShared = (ri, qi, dranUserId) => {
    // A running (unfinished) round is itself the "live" state — interaction
    // is NOT gated on the event's global active/live toggle, so a host can
    // play a round (e.g. solo testing) without flipping the event live.
    if (!currentRound || currentRound.finishedAt) return;
    // Defense-in-depth: never re-open a tile that's already resolved
    // (won / closed / tried) or currently open.
    const t = rounds[ri]?.questions?.[qi];
    if (t && (t.opened || t.winnerUserId || t.resolved || t.revealed ||
        (Array.isArray(t.triedUsers) && t.triedUsers.length > 0))) return;
    // The picker (whoever tapped the tile) auto-becomes the first dran. Stamp
    // when answering started so the countdown (if enabled) syncs across devices.
    resolveQuestion(ri, qi, { opened: true, currentlyAnswering: dranUserId || null, triedUsers: [], answerStartedAt: new Date().toISOString() }, false);
  };
  // Reassigning the answerer restarts the countdown for the new dran.
  const setDran = (ri, qi, userId) => resolveQuestion(ri, qi, { currentlyAnswering: userId, answerStartedAt: new Date().toISOString() }, false);
  // Remote mode: the dran player types their answer; it's stored on the
  // question and shown to everyone so the others can judge it.
  const submitTypedAnswer = (ri, qi, text) => resolveQuestion(ri, qi, { typedAnswer: String(text || '').slice(0, 200) }, false);
  // markRight does NOT clear triedUsers — those users tried wrong and keep
  // their −half penalty in the round scoring.
  const markRight = (ri, qi, who) => judge(ri, qi, { winnerUserId: who, revealed: true, resolved: true, opened: false, currentlyAnswering: null }, '✓ Richtig gewertet');
  // Aufdecken passiert nur lokal (kein Patch): niemand deckt für andere auf.
  const revealForMe = (key) => setRevealedKeys(prev => {
    const next = new Set(prev);
    next.add(key);
    return next;
  });
  // FALSCH in hostPlays mode closes the question immediately — by the time
  // someone clicks Richtig/Falsch the non-dran participants already saw the
  // correct answer on their screen, so a second-try "Wer versucht jetzt?"
  // becomes "say what you just read". The dran-person's −half penalty
  // sticks via triedUsers; queue advances.
  const markWrong = (ri, qi) => {
    const q = rounds[ri]?.questions?.[qi]; if (!q) return;
    const tried = Array.from(new Set([...(q.triedUsers || []), q.currentlyAnswering].filter(Boolean)));
    judge(ri, qi, { opened: false, currentlyAnswering: null, triedUsers: tried, revealed: true, resolved: true }, '✗ Falsch gewertet');
  };
  // closeQuestion ("Niemand") also preserves triedUsers so penalties for
  // everyone who tried still apply.
  const closeQuestion = (ri, qi) => judge(ri, qi, { opened: false, currentlyAnswering: null, revealed: true, resolved: true }, 'Frage geschlossen');

  // Host correction of an already judged tile (sheet below). Changing the
  // verdict never touches the turn order — the game simply goes on.
  const answererOf = (q) => q.answeredBy || q.winnerUserId || (q.triedUsers || [])[(q.triedUsers || []).length - 1] || null;
  const fixVerdict = (ri, qi, kind, who) => {
    const q = rounds[ri]?.questions?.[qi]; if (!q) return;
    const base = { opened: false, currentlyAnswering: null, revealed: true, resolved: true };
    if (kind === 'right') {
      resolveQuestion(ri, qi, { ...base, winnerUserId: who, triedUsers: (q.triedUsers || []).filter(u => u !== who) }, false);
    } else if (kind === 'wrong') {
      resolveQuestion(ri, qi, { ...base, winnerUserId: null, triedUsers: Array.from(new Set([...(q.triedUsers || []), who].filter(Boolean))) }, false);
    } else if (kind === 'none') {
      resolveQuestion(ri, qi, { ...base, winnerUserId: null, triedUsers: [] }, false);
    } else if (kind === 'again') {
      // Same player answers again; the turn already moved on when the tile
      // was first judged, so `reopened` keeps it from moving twice.
      resolveQuestion(ri, qi, {
        opened: true, resolved: false, revealed: false, winnerUserId: null, triedUsers: [], typedAnswer: '',
        currentlyAnswering: who || null, answerStartedAt: new Date().toISOString(), reopened: true,
      }, false);
    }
    setFixTile(null);
    setUndo(null);
  };

  // Current picker derivation. In team mode pickerOrder holds TEAM ids (the turn
  // belongs to "Team A", not an individual); in solo mode it holds user ids.
  // We tolerate legacy rounds whose order still holds user ids while teams are
  // set by resolving a user id back to its team.
  const pickerOrder = currentRound?.pickerOrder || [];
  const pickerIdx = currentRound?.pickerIdx || 0;
  const currentPickerKey = pickerOrder.length > 0 ? pickerOrder[pickerIdx % pickerOrder.length] : null;
  let currentPickerTeam = null, currentPicker = null, iAmPicker = false;
  if (currentPickerKey != null) {
    if (teamMode) {
      currentPickerTeam = teamById[currentPickerKey] || teamById[jeopardyTeamOf(teams, currentPickerKey)] || null;
      iAmPicker = !!currentPickerTeam && myTeamId === currentPickerTeam.id;
    } else {
      currentPicker = usersById[currentPickerKey] || null;
      iAmPicker = currentPickerKey === me.id;
    }
  }
  // A truthy picker id for the "host failsafe" gates (open a tile when there's
  // no rotation yet). Works for both modes.
  const currentPickerId = currentPickerKey;

  const finishRound = async (ri) => {
    if (!admin) return;
    if (!await appConfirm('Runde beenden? Punkte werden ans Stand-Leaderboard übergeben.', { title: 'Runde beenden?', destructive: false, okLabel: 'Beenden' })) return;
    const next = rounds.map((r, i) => i === ri ? { ...r, finishedAt: new Date().toISOString() } : r);
    onPatch({ rounds: next });
  };

  // 2 boards: switch to board 2. Like on TV, whoever trails picks first.
  const goToBoard2 = async () => {
    if (!admin || !currentRound || currentRound.finishedAt || !twoBoards || board !== 1) return;
    if (activeOpen) { await appConfirm('Erst die offene Frage werten, dann geht es weiter.', { title: 'Frage noch offen', okLabel: 'OK' }); return; }
    if (!boardDone && !await appConfirm('Auf Board 1 sind noch Felder offen. Sie verfallen, wenn ihr jetzt weitergeht.', { title: 'Weiter zu Board 2?', okLabel: 'Weiter' })) return;
    const order = currentRound.pickerOrder || [];
    const scores = teamMode ? jeopardyRoundTeamScores(currentRound, teams) : jeopardyRawScores(currentRound);
    let pickerIdx = currentRound.pickerIdx || 0, low = Infinity;
    order.forEach((k, i) => { const s = scores[k] || 0; if (s < low) { low = s; pickerIdx = i; } });
    setUndo(null);
    onPatch({ rounds: rounds.map((r, i) => i === currentRoundIdx ? { ...r, board: 2, pickerIdx } : r) });
  };

  // Delete a (finished) round from the history. Admin only.
  const deleteRound = async (roundId) => {
    if (!admin) return;
    if (!await appConfirm('Diese Runde endgültig löschen? Die vergebenen Event-Punkte verschwinden.', { title: 'Runde löschen?', destructive: true, okLabel: 'Löschen' })) return;
    onPatch({ rounds: rounds.filter(r => r.id !== roundId) });
    setExpandedRound(null);
  };

  // Abort the currently running (unfinished) round without awarding points.
  const cancelCurrentRound = async () => {
    if (!admin || !currentRound || currentRound.finishedAt) return;
    if (!await appConfirm('Laufendes Spiel abbrechen? Es werden keine Punkte vergeben und die Runde wird verworfen.', { title: 'Spiel abbrechen?', destructive: true, okLabel: 'Abbrechen' })) return;
    onPatch({ rounds: rounds.filter((_, i) => i !== currentRoundIdx) });
  };

  // Build a 2D grid: category × level (1..5)
  const grid = {};
  for (const c of categories) grid[c] = {};
  for (let qi = 0; qi < (currentRound?.questions?.length || 0); qi++) {
    const q = currentRound.questions[qi];
    if (!onBoard(q)) continue;
    if (!grid[q.category]) grid[q.category] = {};
    grid[q.category][q.level] = { ...q, _qi: qi };
  }
  const levels = [1, 2, 3, 4, 5];

  return (
    <>
      {/* No gear: new rounds (incl. category + generate) run via the
          "Runde starten" button which opens the same settings drawer. */}
      <ModuleHeader title="🎤 Jeopardy" admin={false} onOpenSettings={onOpenSettings} />

      <div className="ww-stats-row">
        <StatPill label="Runde" value={`${rounds.length || 0}`} />
        <StatPill label="Aktuelle Pkt" value={myRoundScore} />
        <StatPill label="Event-Pkt" value={totalEventPts} accent />
      </div>

      {jeopardy.gen && (
        <JeoGenCard gen={jeopardy.gen} admin={admin}
          onCancel={async () => {
            if (jeopardy.gen.status === 'running' && !await appConfirm('Schon fertige Fragen bleiben im Katalog für später.', { title: 'Generierung stoppen?', okLabel: 'Stoppen', destructive: true })) return;
            onPatch({ gen: null });
          }}
          onRetry={() => onStartRound && onStartRound(jeopardy.gen.categories || [], { boards: jeopardy.gen.boards, split: jeopardy.gen.split })} />
      )}

      {/* Start button whenever there's no active (unfinished) round. */}
      {(!currentRound || currentRound.finishedAt) && !(jeopardy.gen?.status === 'running' && Date.now() - (Date.parse(jeopardy.gen.startedAt || '') || 0) < JEO_GEN_STALE_MS) && (
        admin ? (
          <button className="ww-big-cta green" style={{ marginTop: 6 }} onClick={onOpenSettings}>
            <Plus size={20} /><span>{rounds.length ? 'Neue Runde starten' : 'Runde starten'}</span>
          </button>
        ) : (
          <div className="ww-empty">Warte auf den Host — eine neue Runde startet gleich.</div>
        )
      )}

      {/* Live board only while the current round is running. Finished rounds
          live in "Vergangene Runden" (expandable). */}
      {currentRound && !currentRound.finishedAt && categories.length > 0 && (
        <section className="ww-section">
          <div className="ww-section-head">
            <Trophy size={16} />
            <h3>RUNDE {currentRoundIdx + 1}{twoBoards ? ` · BOARD ${board}/2` : ''}</h3>
          </div>

          {twoBoards && board === 2 && (
            <div className="ww-jeo-board2-note">🔥 Board 2: alles zählt doppelt. Wer hinten lag, hat zuerst gewählt.</div>
          )}

          {!currentRound.finishedAt && (currentPickerTeam || currentPicker) && (
            <div className={`ww-jeo-picker ${iAmPicker ? 'mine' : ''}`}>
              🎯 An der Reihe: <b>{currentPickerTeam
                ? `👥 ${currentPickerTeam.name}`
                : `${currentPicker.emoji || '🍺'} ${currentPicker.displayName || currentPicker.email}`}</b>
              {iAmPicker && <span style={{ marginLeft: 8 }}>— {currentPickerTeam ? 'ihr seid' : 'du bist'} dran, wählt ein Tile</span>}
            </div>
          )}

          {hideAnswers && !currentRound.finishedAt && (
            <p className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 6 }}>
              🙈 Antworten versteckt — jeder deckt nur für sich auf, wer dran ist nie.
            </p>
          )}

          <div className="ww-jeo-board" style={{ gridTemplateColumns: `repeat(${categories.length}, minmax(60px, 1fr))` }}>
            {categories.map(c => (
              <div key={`h-${c}`} className="ww-jeo-cat-header" title={c}>{c}</div>
            ))}
            {levels.map(lvl => categories.map(c => {
              const q = grid[c]?.[lvl];
              if (!q) return <div key={`${c}-${lvl}`} className="ww-jeo-cell empty">—</div>;
              const winner = q.winnerUserId ? usersById[q.winnerUserId] : null;
              const triedWithoutWinner = !winner && Array.isArray(q.triedUsers) && q.triedUsers.length > 0 && !q.opened;
              // A tile is "done" once it has been resolved in any way — won,
              // marked wrong/closed (resolved/revealed flags), or tried by at
              // least one player. Done tiles must NOT be re-openable; clicking
              // one used to reset it and break the picker rotation.
              const done = !!q.winnerUserId || !!q.resolved || !!q.revealed ||
                (Array.isArray(q.triedUsers) && q.triedUsers.length > 0);
              const pts = qPoints(q);
              const isColor = q.type === 'color';
              const cls = q.winnerUserId
                ? 'won'
                : triedWithoutWinner
                  ? 'failed'
                  : (q.revealed ? 'revealed' : '');
              return (
                <button
                  key={`${c}-${lvl}`}
                  className={`ww-jeo-cell ${cls} ${q.opened ? 'opened' : ''}`}
                  onClick={() => {
                    if (currentRound.finishedAt || q.opened) return;
                    // A resolved tile: admins may tap it to correct a wrong
                    // judgement (resets it); everyone else can't re-open it.
                    if (done && isColor) { setColorView({ ri: currentRoundIdx, qi: q._qi }); return; }
                    if (done) { if (admin) setFixTile({ ri: currentRoundIdx, qi: q._qi }); return; }
                    // Turn-based (both modes): only the current picker (or the
                    // host as failsafe when there's no rotation yet) opens a
                    // tile; the picker auto-becomes the answerer ("dran").
                    const allowed = iAmPicker || (admin && !currentPickerId);
                    if (!allowed) return;
                    const dran = iAmPicker ? me.id : currentPickerId;
                    openTileShared(currentRoundIdx, q._qi, dran);
                  }}
                  disabled={
                    !!currentRound.finishedAt || q.opened ||
                    (done && !admin && !isColor) ||
                    (!done && !(iAmPicker || (admin && !currentPickerId)))
                  }
                  title={done && isColor ? 'Auflösung ansehen' : done && admin ? 'Tippen zum Korrigieren' : `${c} · Level ${lvl}`}
                >
                  {winner ? (
                    <span className="ww-jeo-winner">{isColor ? (q.winners || [q.winnerUserId]).map(u => usersById[u]?.emoji || '🍺').join('') : (winner.emoji || '🍺')} · {pts}</span>
                  ) : isColor && done ? (
                    <span className="ww-jeo-failed">🎨 —</span>
                  ) : isColor ? (
                    <span className="ww-jeo-level">🎨 {pts}</span>
                  ) : triedWithoutWinner ? (
                    <span className="ww-jeo-failed">💀 −{Math.floor(pts / 2)}</span>
                  ) : (
                    <span className="ww-jeo-level">{pts}</span>
                  )}
                </button>
              );
            }))}
          </div>

          {admin && (
            <p className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 8 }}>
              ✎ Als Host: gewertetes Feld antippen, um die Wertung zu ändern.
            </p>
          )}

          {participants.length > 0 && (
            <div className="ww-section" style={{ marginTop: 12 }}>
              <div className="ww-section-head"><h3>Stand der Runde</h3></div>
              <div className="ww-board">
                {teamMode
                  ? Object.entries(jeopardyRoundTeamScores(currentRound, teams))
                      .map(([tid, pts]) => ({ team: teamById[tid], pts }))
                      .filter(x => x.team)
                      .sort((a, b) => b.pts - a.pts)
                      .map(({ team, pts }, i) => (
                        <div key={team.id} className={`ww-board-row ${team.id === myTeamId ? 'me' : ''}`}>
                          <div className="ww-board-rank">{rankBadge(i)}</div>
                          <div className="ww-board-name">{team.name}<span className="ww-muted" style={{ fontSize: 11 }}> · {(team.members || []).map(uid => usersById[uid]?.displayName || usersById[uid]?.email?.split('@')[0] || '?').join(' & ')}</span></div>
                          <div className="ww-board-pts">{pts}<span>pkt</span></div>
                        </div>
                      ))
                  : participants
                      .map(u => ({ u, pts: scoresByUser[u.id] || 0 }))
                      .sort((a, b) => b.pts - a.pts)
                      .map(({ u, pts }, i) => (
                        <div key={u.id} className={`ww-board-row ${u.id === me.id ? 'me' : ''}`}>
                          <div className="ww-board-rank">{rankBadge(i)}</div>
                          <div className="ww-board-emoji">{u.emoji || '🍺'}</div>
                          <div className="ww-board-name">{u.displayName || u.email}</div>
                          <div className="ww-board-pts">{pts}<span>pkt</span></div>
                        </div>
                      ))}
              </div>
              <div className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 8 }}>
                Event-Punkte bei Rundenende: {positionPts.map((p, i) => `${i + 1}. → ${p}`).join(' · ')}
              </div>
            </div>
          )}

          {!admin && twoBoards && board === 1 && boardDone && (
            <div className="ww-empty" style={{ marginTop: 10 }}>Board 1 ist durch. Gleich geht's weiter mit Board 2, doppelte Punkte 🔥</div>
          )}

          {admin && !currentRound.finishedAt && (
            <>
              {twoBoards && board === 1 ? (
                <button className={`ww-big-cta ${boardDone ? 'green' : ''}`} onClick={goToBoard2} style={{ marginTop: 10 }}>
                  <span>🔥 Weiter zu Board 2 · doppelte Punkte</span>
                </button>
              ) : (
                <button className="ww-big-cta green" onClick={() => finishRound(currentRoundIdx)} style={{ marginTop: 10 }}>
                  <Flag size={20} /><span>Runde beenden & Punkte verteilen</span>
                </button>
              )}
              <button className="ww-danger-btn red" onClick={cancelCurrentRound} style={{ marginTop: 10 }}>
                <X size={16} /> Laufendes Spiel abbrechen
              </button>
            </>
          )}
        </section>
      )}

      {rounds.filter(r => r.finishedAt).length > 0 && (
        <section className="ww-section">
          <div className="ww-section-head"><h3>Vergangene Runden</h3></div>
          <div className="ww-board">
            {rounds.map((r, ri) => {
              if (!r.finishedAt) return null;
              const sc = jeopardyRoundScores(r, jeopardy);
              const rk = Object.entries(sc).sort((a, b) => b[1] - a[1]);
              const myPlace = rk.findIndex(([uid]) => uid === me.id);
              const myEventPts = myPlace >= 0 && myPlace < positionPts.length ? (positionPts[myPlace] || 0) : 0;
              const isExp = expandedRound === r.id;
              return (
                <div key={r.id}>
                  <div className="ww-jeo-past-row">
                    <button
                      className="ww-board-row"
                      style={{ flex: 1, background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
                      onClick={() => setExpandedRound(isExp ? null : r.id)}
                    >
                      <div className="ww-board-rank">R{ri + 1}</div>
                      <div className="ww-board-name">
                        {rk.slice(0, 3).map(([uid, p]) => {
                          const u = usersById[uid]; if (!u) return null;
                          return <span key={uid} style={{ marginRight: 8 }}>{u.emoji || '🍺'} {p}</span>;
                        })}
                      </div>
                      <div className="ww-board-pts">+{myEventPts}<span>pkt</span></div>
                      <ChevronRight size={15} style={{ marginLeft: 6, transform: isExp ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
                    </button>
                    {admin && (
                      <button className="ww-mini-btn red" onClick={() => deleteRound(r.id)} title="Runde löschen">
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  {isExp && <JeoBoardReadonly round={r} usersById={usersById} />}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeOpen && (() => {
        const r = rounds[activeOpen.ri];
        const q = r?.questions?.[activeOpen.qi];
        if (!q) return null;
        if (q.type === 'color') {
          return (
            <JeoColorRound key={`${r.id}:${activeOpen.qi}`} q={q} round={r} qi={activeOpen.qi} eventId={jeopardy.event} me={me} admin={admin}
              players={colorPlayers} teams={jeoRoundTeams(r, jeopardy)} usersById={usersById}
              onClose={admin ? async () => {
                if (await appConfirm('Feld ohne Wertung schließen? Niemand bekommt Punkte.', { title: 'Feld schließen?', okLabel: 'Schließen', destructive: true })) closeQuestion(activeOpen.ri, activeOpen.qi);
              } : (() => {})} />
          );
        }
        const winner = q.winnerUserId ? usersById[q.winnerUserId] : null;
        const dran = q.currentlyAnswering ? usersById[q.currentlyAnswering] : null;
        const iAmDran = !!q.currentlyAnswering && q.currentlyAnswering === me.id;
        // In team mode the WHOLE answering team is "dran": they discuss together
        // and none of them may see the answer or judge their own tile.
        const dranTeamId = teamMode && q.currentlyAnswering ? jeopardyTeamOf(teams, q.currentlyAnswering) : null;
        const dranTeam = dranTeamId ? teamById[dranTeamId] : null;
        const iAmInDranTeam = teamMode && dranTeamId ? (myTeamId === dranTeamId) : iAmDran;
        const iAmParticipant = participants.some(p => p.id === me.id);
        // Solo: when the dran person is the only participant there's nobody
        // else to judge, so they self-judge (answer shown + Richtig/Falsch).
        const soloMode = participants.length <= 1;

        const close = () => { if (admin) closeQuestion(activeOpen.ri, activeOpen.qi); };

        // Answer visibility + judging depend on the mode:
        //  hostPlays ON  → answer shown to everyone EXCEPT the dran player;
        //                  any other participant judges Richtig/Falsch.
        //  hostPlays OFF → quizmaster: ONLY the host sees the answer and
        //                  judges; players (incl. dran) just answer aloud.
        //  soloMode      → the dran player self-judges (no one else there).
        //  remote        → the dran player TYPES their answer; once submitted
        //                  everyone sees it + the solution and the others judge.
        //  hideAnswers   → überschreibt alles: von selbst sieht NIEMAND die
        //                  Lösung. Jeder außer dem dran-Team kann sie sich
        //                  einzeln für SICH aufdecken — das bleibt lokal auf
        //                  dem Gerät, andere (und vor allem der dran-Spieler)
        //                  sehen davon nichts.
        // Der Reveal-Key trägt answerStartedAt, damit ein neu geöffnetes /
        // zurückgesetztes Feld wieder verdeckt startet.
        const revealKey = `${activeOpen.ri}:${activeOpen.qi}:${q.answerStartedAt || ''}`;
        const revealedForMe = revealedKeys.has(revealKey);
        // Das dran-Team darf die Lösung nie sehen (außer solo — da ist niemand
        // sonst da, der werten könnte).
        const mayEverSeeAnswer = !iAmInDranTeam || soloMode;
        const baseSeesAnswer = remote ? !!q.typedAnswer : (hostPlays ? (!iAmInDranTeam || soloMode) : admin);
        const seesAnswer = hideAnswers ? (revealedForMe && mayEverSeeAnswer) : baseSeesAnswer;
        // Interaction is gated by the round being live (activeOpen only exists
        // within an unfinished round), NOT by the event's global active flag —
        // otherwise a host playing solo without flipping the event live can
        // open a tile but never judge it.
        const baseCanJudge = remote
          ? (!!q.typedAnswer && (admin || soloMode || (iAmParticipant && !iAmInDranTeam)))
          : (hostPlays ? (iAmParticipant && (!iAmInDranTeam || soloMode)) : admin);
        // Ohne sichtbare Lösung kann niemand sinnvoll werten → erst für sich
        // aufdecken, dann werten.
        const canJudge = hideAnswers ? (baseCanJudge && seesAnswer) : baseCanJudge;
        // Für sich aufdecken darf jeder AUSSER dem dran-Team — auch wenn es
        // selbst Host ist. Im Remote-Modus erst nach dem Abschicken.
        const canReveal = hideAnswers && !revealedForMe && !q.winnerUserId
          && mayEverSeeAnswer
          && (!remote || !!q.typedAnswer);

        // Step 1: no one assigned yet (rare — e.g. host re-opened). Host picks.
        if (!q.currentlyAnswering) {
          const tried = q.triedUsers || [];
          const remaining = participants.filter(p => !tried.includes(p.id));
          return (
            <ModuleSettingsDrawer title={`${q.category} · ${qPoints(q)} Pkt`} onClose={admin ? close : (() => {})}>
              <JeoPrompt q={q} />
              {admin ? (
                <>
                  <label className="ww-label" style={{ marginTop: 12 }}>WER ANTWORTET?</label>
                  {remaining.length === 0 ? (
                    <div className="ww-muted" style={{ fontSize: 13, padding: 8, textAlign: 'center' }}>Alle haben falsch geantwortet.</div>
                  ) : (
                    <div className="ww-flunky-assign">
                      {remaining.map(u => (
                        <button key={u.id} className="ww-flunky-assign-row"
                          onClick={() => setDran(activeOpen.ri, activeOpen.qi, u.id)}
                          style={{ border: 'none', textAlign: 'left', cursor: 'pointer' }}>
                          <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
                          <span className="ww-user-mgmt-name">{u.displayName || u.email}</span>
                          <ChevronRight size={14} />
                        </button>
                      ))}
                    </div>
                  )}
                  <button className="ww-mini-btn red" style={{ marginTop: 10 }}
                    onClick={() => closeQuestion(activeOpen.ri, activeOpen.qi)}>Frage zu · keine Punkte</button>
                </>
              ) : (
                <div className="ww-muted" style={{ fontSize: 12, margin: '8px 0' }}>Warte auf den Host…</div>
              )}
            </ModuleSettingsDrawer>
          );
        }

        // Step 2: someone is dran. Everyone sees the question.
        return (
          <ModuleSettingsDrawer title={`${q.category} · ${qPoints(q)} Pkt`} onClose={admin ? close : (() => {})}>
            <div className="ww-jeo-dran">
              🎯 dran: <b>{teamMode && dranTeam
                ? `👥 ${dranTeam.name}`
                : dran ? `${dran.emoji || '🍺'} ${dran.displayName || dran.email}` : '?'}</b>
            </div>
            {answerSeconds > 0 && !winner && (
              <JeoCountdown startedAt={q.answerStartedAt} seconds={answerSeconds} />
            )}
            <JeoPrompt q={q} />
            {remote ? (
              q.typedAnswer ? (
                <>
                  <div className="ww-jeo-typed">✍️ {dran?.displayName || 'Antwort'}: <b>{q.typedAnswer}</b></div>
                  {seesAnswer ? (
                    <div className="ww-jeo-answer">💡 Richtig: {q.a}</div>
                  ) : (
                    <div className="ww-jeo-answer-hidden">
                      {iAmInDranTeam
                        ? '🙈 Die Lösung bleibt für dich verborgen — du warst dran.'
                        : '🙈 Lösung verborgen — deck sie nur für dich auf, wenn du willst.'}
                    </div>
                  )}
                </>
              ) : iAmDran ? (
                <JeoTypeAnswer onSubmit={(txt) => submitTypedAnswer(activeOpen.ri, activeOpen.qi, txt)} />
              ) : (
                <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                  ✍️ {dran ? (dran.displayName || dran.email) : 'Der Spieler'} tippt gerade die Antwort…
                </div>
              )
            ) : seesAnswer ? (
              <div className="ww-jeo-answer">💡 {q.a}</div>
            ) : hideAnswers ? (
              <>
                <div className="ww-jeo-answer-hidden">
                  {iAmInDranTeam
                    ? (teamMode
                        ? '🙈 Die Lösung bleibt für euch verborgen — ihr seid dran.'
                        : '🙈 Die Lösung bleibt für dich verborgen — du bist dran.')
                    : '🙈 Lösung verborgen — deck sie nur für dich auf, wenn du willst.'}
                </div>
                <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                  {iAmInDranTeam
                    ? (teamMode
                        ? `🎯 Ihr seid dran${myTeamId && teamById[myTeamId]?.name ? ` (${teamById[myTeamId].name})` : ''} — besprecht euch und sagt eure Antwort laut.`
                        : '🎯 Du bist dran — sag deine Antwort laut.')
                    : (dran ? `${dran.displayName || dran.email} ist dran.` : '')}
                  {iAmInDranTeam && <><br />Auch wenn andere aufdecken, siehst du die Lösung nicht.</>}
                </div>
              </>
            ) : iAmInDranTeam ? (
              <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                {teamMode
                  ? `🤫 Ihr seid dran${myTeamId && teamById[myTeamId]?.name ? ` (${teamById[myTeamId].name})` : ''} — besprecht euch und sagt eure Antwort laut.`
                  : '🤫 Du bist dran — sag deine Antwort laut.'}<br />
                {hostPlays ? 'Die anderen sehen die Lösung und werten.' : 'Der Host sieht die Lösung und entscheidet.'}
              </div>
            ) : (
              <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                {dran ? `${dran.displayName || dran.email} ist dran.` : ''} Der Host entscheidet, ob richtig.
              </div>
            )}
            {canReveal && (
              <button className="ww-big-cta" style={{ marginTop: 12, background: 'var(--amber)', boxShadow: 'none' }}
                onClick={() => revealForMe(revealKey)}>
                <Eye size={20} /><span>Nur für mich aufdecken</span>
              </button>
            )}
            {/* Nur für NICHT-dran: das dran-Team hat oben schon seinen eigenen
                Hinweis ("Auch wenn andere aufdecken…") — hier stand er doppelt. */}
            {hideAnswers && !revealedForMe && !canReveal && !q.winnerUserId && !iAmInDranTeam && (
              <p className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 10 }}>
                {remote && !q.typedAnswer
                  ? `Sobald ${dran?.displayName || 'der Spieler'} abgeschickt hat, kannst du für dich aufdecken.`
                  : 'Die anderen decken jeweils nur für sich auf.'}
              </p>
            )}
            {hideAnswers && revealedForMe && (
              <p className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 10 }}>
                👀 Nur du siehst die Lösung — die anderen müssen selbst aufdecken.
              </p>
            )}
            {canJudge && (
              <div className="ww-grid2" style={{ marginTop: 14 }}>
                <button className="ww-big-cta green" style={{ marginTop: 0 }}
                  onClick={() => markRight(activeOpen.ri, activeOpen.qi, q.currentlyAnswering)}>
                  <Check size={20} /><span>Richtig</span>
                </button>
                <button className="ww-big-cta" style={{ marginTop: 0, background: 'var(--red)', boxShadow: 'none' }}
                  onClick={() => markWrong(activeOpen.ri, activeOpen.qi)}>
                  <X size={20} /><span>Falsch</span>
                </button>
              </div>
            )}
            {/* Only the host/judge may regenerate (the API is host-gated) —
                never the player who's currently answering. */}
            {admin && !iAmDran && onJeopardyRegenerate && (() => {
              const left = 2 - (q.regenCount || 0);
              if (left <= 0) return (
                <div className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 10 }}>
                  🔄 Schon 2× neu generiert — diese Frage muss jetzt reichen 😄
                </div>
              );
              return (
                <button className="ww-jeo-regen" disabled={regenBusy}
                  onClick={async () => {
                    setRegenBusy(true);
                    try { await onJeopardyRegenerate(activeOpen.ri, activeOpen.qi); } catch (_) {}
                    finally { setRegenBusy(false); }
                  }}>
                  {regenBusy ? <span className="ww-spinner" /> : <RotateCcw size={16} />} {regenBusy ? 'Neue Frage wird gesucht…' : `Frage taugt nicht — andere Frage (noch ${left}×)`}
                </button>
              );
            })()}
            {admin && (
              <button className="ww-mini-btn red" style={{ marginTop: 10 }}
                onClick={() => closeQuestion(activeOpen.ri, activeOpen.qi)}>
                Niemand wusste es · Punkte annullieren
              </button>
            )}
          </ModuleSettingsDrawer>
        );
      })()}

      {undo && !fixTile && undoStillPossible(undo) && createPortal(
        <div className="jq-undo" role="status">
          <span>{undo.label}</span>
          <button onClick={undoVerdict}><RotateCcw size={14} /> Rückgängig</button>
        </div>,
        document.body
      )}

      {fixTile && (() => {
        const r = rounds[fixTile.ri]; const q = r?.questions?.[fixTile.qi];
        if (!q || r.finishedAt || q.opened) return null;
        const pts = qPoints(q); const half = Math.floor(pts / 2);
        const nm = (u) => u ? `${u.emoji || '🍺'} ${u.displayName || u.email}` : '?';
        const ans = answererOf(q); const ansU = ans ? usersById[ans] : null;
        const tried = (q.triedUsers || []).filter(u => u !== q.winnerUserId);
        const verdict = q.winnerUserId
          ? `✓ Richtig — ${nm(usersById[q.winnerUserId])} (+${pts})`
          : tried.length ? `✗ Falsch — ${tried.map(u => nm(usersById[u])).join(', ')} (−${half})` : 'keine Wertung';
        const order = ansU ? [ansU, ...participants.filter(p => p.id !== ans)] : participants;
        const otherOpen = !!activeOpen;
        return (
          <ModuleSettingsDrawer title={`Wertung ändern · ${q.category} · ${pts}`} onClose={() => setFixTile(null)}>
            <JeoPrompt q={q} />
            <div className="ww-jeo-answer">💡 {q.a}</div>
            <div className="jf-now">Bisher: <b>{verdict}</b></div>
            <label className="ww-label" style={{ marginTop: 14 }}>RICHTIG BEANTWORTET VON</label>
            <div className="jf-people">
              {order.map(u => (
                <button key={u.id} className={`jf-person ${q.winnerUserId === u.id ? 'on' : ''}`}
                  onClick={() => fixVerdict(fixTile.ri, fixTile.qi, 'right', u.id)}>
                  <span>{u.emoji || '🍺'}</span>
                  <span className="jf-name">{u.displayName || u.email}{u.id === ans ? <em> · hat geantwortet</em> : null}</span>
                  {q.winnerUserId === u.id ? <Check size={14} /> : <span className="jf-pts">+{pts}</span>}
                </button>
              ))}
            </div>
            {ans && (
              <button className="ww-big-cta" style={{ marginTop: 12, background: 'var(--red)', boxShadow: 'none' }}
                disabled={!q.winnerUserId && (q.triedUsers || []).includes(ans)}
                onClick={() => fixVerdict(fixTile.ri, fixTile.qi, 'wrong', ans)}>
                <X size={18} /><span>Falsch für {ansU?.displayName || 'Antwortenden'} (−{half})</span>
              </button>
            )}
            <button className="ww-big-cta" style={{ marginTop: 10 }} disabled={otherOpen}
              onClick={() => fixVerdict(fixTile.ri, fixTile.qi, 'again', ans || currentPickerId)}>
              <RotateCcw size={18} /><span>{ansU ? `${ansU.displayName || 'Nochmal'} nochmal antworten lassen` : 'Nochmal beantworten lassen'}</span>
            </button>
            {otherOpen && <p className="ww-muted" style={{ fontSize: 11, marginTop: 6 }}>Geht erst, wenn die gerade offene Frage gewertet ist.</p>}
            <button className="ww-mini-btn" style={{ marginTop: 12 }} onClick={() => fixVerdict(fixTile.ri, fixTile.qi, 'none')}>
              Keine Wertung · niemand bekommt Punkte
            </button>
            <p className="ww-muted" style={{ fontSize: 11, marginTop: 10 }}>
              Die Reihenfolge, wer dran ist, bleibt dabei unverändert.
            </p>
          </ModuleSettingsDrawer>
        );
      })()}

      {colorView && (() => {
        const r = rounds[colorView.ri]; const q = r?.questions?.[colorView.qi];
        if (!q?.color?.result) return null;
        return (
          <ModuleSettingsDrawer title={`🎨 ${q.color.name} · Auflösung`} onClose={() => setColorView(null)}>
            <JeoColorResult q={q} teams={jeoRoundTeams(r, jeopardy)} usersById={usersById} me={me} />
            <button className="ww-big-cta" style={{ marginTop: 12 }} onClick={() => setColorView(null)}><span>Weiter</span></button>
          </ModuleSettingsDrawer>
        );
      })()}

      {compliment && <ComplimentOverlay text={compliment} onClose={() => setCompliment(null)} />}
    </>
  );
}

// Spicy-mode: full-screen compliment you SWIPE away to keep playing.
function ComplimentOverlay({ text, onClose }) {
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const startX = useRef(null);
  const THRESHOLD = 110;

  const down = (e) => { startX.current = (e.touches ? e.touches[0].clientX : e.clientX); };
  const move = (e) => {
    if (startX.current == null) return;
    const x = (e.touches ? e.touches[0].clientX : e.clientX);
    setDx(x - startX.current);
  };
  const up = () => {
    if (startX.current == null) return;
    const d = dx;
    startX.current = null;
    if (Math.abs(d) > THRESHOLD) {
      // fling off in the swipe direction, then close
      setLeaving(true);
      setDx((d < 0 ? -1 : 1) * 600);
      setTimeout(onClose, 180);
    } else {
      setDx(0); // snap back
    }
  };

  const rot = Math.max(-12, Math.min(12, dx / 12));
  const opacity = leaving ? 0 : Math.max(0.25, 1 - Math.abs(dx) / 320);

  return createPortal(
    <div className="ww-compliment" role="alertdialog" aria-modal="true">
      <div
        className="ww-compliment-card"
        style={{
          transform: `translateX(${dx}px) rotate(${rot}deg)`,
          opacity,
          transition: startX.current == null ? 'transform .18s ease, opacity .18s ease' : 'none',
          touchAction: 'pan-y',
        }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onTouchStart={down} onTouchMove={move} onTouchEnd={up}
      >
        <div className="ww-compliment-spark">🌶️🔥</div>
        <div className="ww-compliment-text">{text}</div>
        <div className="ww-compliment-swipe">
          <span>👈 wegwischen 👉</span>
        </div>
      </div>
      <div className="ww-compliment-hint">Wisch das Kompliment weg, um weiterzuspielen 😏</div>
    </div>,
    document.body
  );
}

const DEFAULT_JEO_CATS = [
  'Geographie',
  'Zurück in die Schule',
  'Flaggen',
  'Twitch & Youtube Deutschland',
  'Songtexte 2000er',
];

// Category catalog for the 🎲 buttons. It lives on the server (one list,
// shared with "Überraschung"); fetched once and cached for the session.
let jeoCatalogCache = null;
function useJeoCategoryPool() {
  const [pool, setPool] = useState(jeoCatalogCache || []);
  useEffect(() => {
    if (jeoCatalogCache) return;
    let alive = true;
    getJeopardyCategories().then(groups => {
      jeoCatalogCache = groups.flatMap(g => (g.cats || []).map(c => c.name)).filter(Boolean);
      if (alive) setPool(jeoCatalogCache);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return pool;
}

function JeopardyLiveSettings({ jeopardy, members, onPatch, onGenerate }) {
  const [cats, setCats] = useState(jeopardy?.categories?.length ? jeopardy.categories : DEFAULT_JEO_CATS);
  const [pts, setPts] = useState((jeopardy?.pointsPerPosition || [5, 3, 2, 1]).join(','));
  const [busy, setBusy] = useState(false);
  const pool = useJeoCategoryPool();

  useEffect(() => {
    if (jeopardy?.categories?.length) setCats(jeopardy.categories);
  }, [jeopardy?.id]);

  const memberIds = members.map(m => m.expand?.user?.id).filter(Boolean);
  const usersById = useMemo(() => { const m = {}; for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user; return m; }, [members]);
  const playersProblem = jeoPlayersProblem(jeopardy, memberIds);

  // Mode: on site (answer said aloud) or via phone (answer typed). Who sees
  // the solution: the host as quizmaster, everyone but the one answering, or
  // nobody until they reveal it for themselves.
  const remote = !!jeopardy?.remoteMode;
  const judge = jeopardy?.hideAnswers ? 'self' : (jeopardy?.hostPlays || remote) ? 'all' : 'host';
  const setJudge = (v) => onPatch(v === 'host' ? { hostPlays: false, hideAnswers: false }
    : v === 'all' ? { hostPlays: true, hideAnswers: false } : { hostPlays: true, hideAnswers: true });
  const answerSeconds = Number(jeopardy?.answerSeconds) || 0;

  // 1 or 2 boards. With 2, slots 1–5 are board 1 and slots 6–10 board 2;
  // categories are saved by slot (empty slots stay "") so board 2 stays put.
  const boards = jeopardy?.boards === 2 ? 2 : 1;
  const nCats = 5 * boards;
  const slotsOf = (arr) => { const a = arr.slice(0, nCats).map(c => (c || '').trim()); while (a.length && !a[a.length - 1]) a.pop(); return a; };
  const setBoards = (n) => {
    if (n === boards) return;
    if (n === 1) { onPatch({ boards: 1 }); return; }
    // Fill empty board-2 slots with pool categories that aren't used yet.
    const next = [...cats]; while (next.length < 10) next.push('');
    const used = next.map(c => (c || '').trim().toLowerCase()).filter(Boolean);
    const avail = pool.filter(c => !used.includes(c.toLowerCase()));
    for (let i = 5; i < 10; i++) {
      if ((next[i] || '').trim() || !avail.length) continue;
      next[i] = avail.splice(Math.floor(Math.random() * avail.length), 1)[0];
    }
    setCats(next);
    onPatch({ boards: 2, categories: next.map(c => (c || '').trim()) });
  };

  const updateCat = (i, v) => {
    const next = [...cats]; while (next.length < nCats) next.push('');
    next[i] = v;
    setCats(next);
  };

  const saveCats = () => onPatch({ categories: slotsOf(cats) });

  const savePts = () => {
    const arr = pts.split(/[,\s]+/).map(x => Number(x)).filter(n => Number.isFinite(n) && n >= 0);
    onPatch({ pointsPerPosition: arr });
  };

  const startRound = async () => {
    const slot = (i) => (cats[i] || '').trim();
    const b1 = [0, 1, 2, 3, 4].map(slot).filter(Boolean);
    const b2 = boards === 2 ? [5, 6, 7, 8, 9].map(slot).filter(Boolean) : [];
    const all = b1.concat(b2);
    if (all.length < 1) { alert('Mindestens eine Kategorie'); return; }
    if (boards === 2 && (!b1.length || !b2.length)) { alert('Jedes Board braucht mindestens eine Kategorie'); return; }
    const lower = all.map(c => c.toLowerCase());
    const dup = all.find((c, i) => lower.indexOf(c.toLowerCase()) !== i);
    if (dup) { alert(`„${dup}" steht doppelt drin`); return; }
    setBusy(true);
    try { await onGenerate(all, boards === 2 ? { boards: 2, split: b1.length } : {}); } finally { setBusy(false); }
  };

  // Pre-fill 5 random categories from the pool (re-rollable). Does NOT start
  // the round — the host can tweak them and then hit "Runde starten".
  const rollCategories = () => {
    const avail = [...pool];
    if (!avail.length) return;
    const picked = [];
    while (picked.length < nCats && avail.length) {
      picked.push(avail.splice(Math.floor(Math.random() * avail.length), 1)[0]);
    }
    setCats(picked);
    onPatch({ categories: picked });
  };

  // Re-roll a single slot — pick a fresh category from the pool that isn't
  // already used in the other slots (and differs from the current one).
  const rollOne = (i) => {
    const used = cats.map((c, j) => j === i ? null : (c || '').trim().toLowerCase()).filter(Boolean);
    const curLower = (cats[i] || '').trim().toLowerCase();
    let avail = pool.filter(c => !used.includes(c.toLowerCase()) && c.toLowerCase() !== curLower);
    if (avail.length === 0) avail = pool.filter(c => !used.includes(c.toLowerCase()));
    if (avail.length === 0) return;
    const pick = avail[Math.floor(Math.random() * avail.length)];
    const next = [...cats]; while (next.length < nCats) next.push('');
    next[i] = pick;
    setCats(next);
    onPatch({ categories: slotsOf(next) });
  };

  return (
    <div className="jeo-settings">
      <div className="gg-card">
        <div className="gg-card-head"><b>Kategorien</b><button className="gg-link" onClick={rollCategories} disabled={busy}>🎲 Alle neu würfeln</button></div>
        <div className="gg-seg">
          <button type="button" className={boards === 1 ? 'on' : ''} onClick={() => setBoards(1)}>1 Board</button>
          <button type="button" className={boards === 2 ? 'on' : ''} onClick={() => setBoards(2)}>2 Boards</button>
        </div>
        <div className="gg-hint">
          {boards === 2
            ? 'Nach Board 1 (100–500) kommt Board 2 mit neuen Kategorien und doppelten Punkten (200–1000). Wer hinten liegt, wählt dort zuerst.'
            : 'Ein Board mit 5 Kategorien, 100–500 Punkte.'}
        </div>
        {Array.from({ length: nCats }).map((_, i) => (
          <div key={i}>
            {boards === 2 && (i === 0 || i === 5) && (
              <label className="ww-label" style={{ marginTop: i ? 8 : 0 }}>{i === 0 ? 'BOARD 1 · 100–500' : 'BOARD 2 · 200–1000'}</label>
            )}
            <div className="ww-jeo-cat-row">
              <input
                className="ww-input"
                placeholder={`Kategorie ${i % 5 + 1}`}
                value={cats[i] || ''}
                onChange={(e) => updateCat(i, e.target.value)}
                onBlur={saveCats}
                maxLength={40}
              />
              <button type="button" className="ww-jeo-cat-roll" onClick={() => rollOne(i)} title="Diese Kategorie neu würfeln" aria-label="Neu würfeln">
                <Dice5 size={16} />
              </button>
            </div>
          </div>
        ))}
        <div className="gg-hint">💡 „Flaggen" als Kategorie zeigt Flaggen-Bilder zum Erraten, ohne KI und immer korrekt. „Farbgedächtnis": Logos, Flaggen und Bilder, denen eine Farbe fehlt. Alle stellen sie aus dem Gedächtnis ein, jedes Feld bringt {qPoints({ type: 'color' })} Punkte fürs beste Team.</div>
      </div>

      {jeopardy?.event && <JeoPicturesCard eventId={jeopardy.event} />}

      <JeoPlayersCard jeopardy={jeopardy} memberIds={memberIds} usersById={usersById} onPatch={onPatch} />

      <div className="gg-card">
        <div className="gg-card-head"><b>Wie spielt ihr?</b></div>
        <div className="sw-mode">
          <button className={!remote ? 'on' : ''} onClick={() => onPatch({ remoteMode: false })}>
            <b>🗣️ Vor Ort</b><span>Alle in einem Raum. Wer dran ist, sagt die Antwort laut.</span>
          </button>
          <button className={remote ? 'on' : ''} onClick={() => onPatch(judge === 'host' ? { remoteMode: true, hostPlays: true } : { remoteMode: true })}>
            <b>📱 Übers Handy</b><span>Wer dran ist, tippt die Antwort ein, die anderen werten. Klappt auch verteilt.</span>
          </button>
        </div>
        <div className="gg-card-head" style={{ marginTop: 4 }}><b>Wer sieht die Lösung?</b></div>
        <div className="sw-mode col">
          {!remote && (
            <button className={judge === 'host' ? 'on' : ''} onClick={() => setJudge('host')}>
              <b>🎩 Der Host als Quizmaster</b><span>Nur der Host sieht die Lösung und wertet. Der Host spielt nicht mit.</span>
            </button>
          )}
          <button className={judge === 'all' ? 'on' : ''} onClick={() => setJudge('all')}>
            <b>👀 Alle außer dem, der dran ist</b><span>{remote ? 'Sobald die Antwort abgeschickt ist, sehen alle die Lösung und werten.' : 'Die anderen sehen die Lösung und werten. Der Host spielt mit.'}</span>
          </button>
          <button className={judge === 'self' ? 'on' : ''} onClick={() => setJudge('self')}>
            <b>🙈 Jeder deckt für sich auf</b><span>Die Lösung bleibt verdeckt, bis man sie auf dem eigenen Handy aufdeckt. Wer dran ist, sieht sie nie.</span>
          </button>
        </div>
      </div>

      <div className="gg-card">
        <div className="gg-card-head"><b>Extras</b></div>
        <label className="ww-label" style={{ margin: 0 }}>⏱ ZEIT ZUM ANTWORTEN</label>
        <div className="gg-seg">
          {[0, 10, 15, 30, 45, 60].map(sec => (
            <button key={sec} type="button" className={answerSeconds === sec ? 'on' : ''} onClick={() => onPatch({ answerSeconds: sec })}>
              {sec === 0 ? 'Aus' : `${sec}s`}
            </button>
          ))}
        </div>
        <button className={`wz-switch ${jeopardy?.spicyMode ? 'on' : ''}`} onClick={() => onPatch({ spicyMode: !jeopardy?.spicyMode })}>
          <i />
          <span><b>🌶️ Spicy Komplimente</b><small>Wer eine 400er oder mehr richtig hat, bekommt ein freches Kompliment.</small></span>
        </button>
        <label className="ww-label" style={{ margin: 0 }}>LEADERBOARD-PUNKTE FÜR PLATZ 1, 2, 3 …</label>
        <input className="ww-input" value={pts} onChange={e => setPts(e.target.value)} onBlur={savePts} placeholder="5, 3, 2, 1" inputMode="numeric" />
      </div>

      {playersProblem && <div className="gg-hint" style={{ textAlign: 'center' }}><span className="gg-setup-problem">⚠️ {playersProblem}</span></div>}
      <button className="ww-big-cta green" onClick={startRound} disabled={busy || !!playersProblem} style={{ marginTop: 4 }}>
        <Play size={20} /><span>{busy ? 'Starte…' : 'Runde starten'}</span>
      </button>
      <p className="ww-muted" style={{ fontSize: 11, marginTop: 6 }}>
        Kategorien mit Fragen, die noch keiner von euch hatte, starten sofort.
        Neue werden im Hintergrund generiert (meist unter einer Minute), die
        Runde erscheint dann von selbst.
      </p>
    </div>
  );
}

// Jeopardy players: who plays, alone or in teams. Same tap-to-move setup as
// the team games, but saved straight on the jeopardy row (participants +
// teams), so every phone shows the same split.
function jeoPlayersProblem(jeopardy, memberIds) {
  const teams = (jeopardy?.teams || []).map(t => ({ ...t, members: (t.members || []).filter(u => memberIds.includes(u)) }));
  if (teams.length) {
    const empty = teams.find(t => !t.members.length);
    if (empty) return `${empty.name} ist leer.`;
    return '';
  }
  return (jeopardy?.participants || []).some(u => memberIds.includes(u)) ? '' : 'Es spielt noch niemand mit.';
}

function JeoPlayersCard({ jeopardy, memberIds, usersById, onPatch }) {
  const [picked, setPicked] = useState(null);
  const couples = useContext(CouplesContext);
  const [mode, setMode] = useState('mix');
  const label = (i) => `Team ${String.fromCharCode(65 + i)}`;
  const teams = (jeopardy?.teams || []).map(t => ({ ...t, members: (t.members || []).filter(u => memberIds.includes(u)) }));
  const teamMode = teams.length > 0;
  const participants = (jeopardy?.participants || []).filter(u => memberIds.includes(u));
  const groups = teamMode ? teams : [{ id: 'all', name: 'Spielen mit', members: participants }];
  const groupOf = (uid) => groups.findIndex(g => g.members.includes(uid));
  const out = memberIds.filter(u => groupOf(u) < 0);
  const players = groups.flatMap(g => g.members);
  const maxTeams = Math.min(4, Math.floor(memberIds.length / 2));

  // A fresh Jeopardy has nobody selected: start with everyone playing.
  useEffect(() => {
    if (!teamMode && !(jeopardy?.participants || []).length && memberIds.length) onPatch({ participants: memberIds });
  }, [jeopardy?.id, memberIds.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next) => (teamMode
    ? onPatch({ teams: next, participants: next.flatMap(g => g.members) })
    : onPatch({ participants: next[0].members }));
  const moveTo = (gi) => {
    if (!picked) return;
    save(groups.map((g, i) => ({ ...g, members: g.members.filter(x => x !== picked).concat(i === gi ? [picked] : []) })));
    setPicked(null);
  };
  // Team count: keeps who sits out unless there are too few players left.
  const setCount = (n, m = mode) => {
    setPicked(null);
    if (n === 0) { onPatch({ teams: [], participants: players.length ? players : memberIds }); return; }
    const ids = players.length >= n * 2 ? players : memberIds;
    onPatch({ teams: dealTeams(ids, n, couples, m).map((list, i) => ({ id: `t${i + 1}`, name: label(i), members: list })), participants: ids });
  };
  const byCouple = coupleTeams(players.length >= 4 ? players : memberIds, couples);
  const canCouple = couples.length > 0 && byCouple.length >= 2 && byCouple.length <= 6;
  const isCouple = canCouple && teams.length === byCouple.length && couples.every(c => teams.some(t => t.members.length <= 3 && c.every(u => t.members.includes(u))));
  const setCouples = () => {
    setPicked(null);
    onPatch({
      teams: byCouple.map((list, i) => ({ id: `t${i + 1}`, name: list.map(u => usersById[u]?.displayName || '?').join(' & ').slice(0, 30), members: list })),
      participants: byCouple.flat(),
    });
  };

  const person = (uid, color) => (
    <button key={uid} className={`gg-setup-person ${picked === uid ? 'picked' : ''}`} style={{ borderColor: color }}
      onClick={(e) => { e.stopPropagation(); setPicked(p => (p === uid ? null : uid)); }}>
      {usersById[uid]?.emoji || '🍺'} {usersById[uid]?.displayName || '?'}
    </button>
  );
  const problem = jeoPlayersProblem(jeopardy, memberIds);

  return (
    <div className="gg-card">
      <div className="gg-card-head"><b>Wer spielt mit?</b>{teamMode && !isCouple && <button className="gg-link" onClick={() => setCount(teams.length)}>🎲 Neu mischen</button>}</div>
      {maxTeams >= 2 && (
        <div className="gg-seg">
          <button className={!teamMode ? 'on' : ''} onClick={() => !teamMode || setCount(0)}>👤 Einzeln</button>
          {Array.from({ length: maxTeams - 1 }, (_, i) => i + 2).map(n => (
            <button key={n} className={teams.length === n && !isCouple ? 'on' : ''} onClick={() => setCount(n)}>{maxTeams + canCouple > 3 ? n : `${n} Teams`}</button>
          ))}
          {canCouple && <button className={isCouple ? 'on' : ''} onClick={setCouples}>💞 Pärchen</button>}
        </div>
      )}
      {couples.length > 0 && teamMode && !isCouple && <CoupleModeSeg mode={mode} onChange={(m) => { setMode(m); setCount(teams.length, m); }} />}
      {groups.map((g, i) => {
        const color = teamMode ? ENTRANT_PALETTE[i % ENTRANT_PALETTE.length] : 'var(--amber)';
        const target = !!picked && groupOf(picked) !== i;
        return (
          <div key={g.id} className={`gg-setup-team-box ${target ? 'target' : ''}`} style={{ borderColor: color }} onClick={() => target && moveTo(i)}>
            <div className="gg-setup-team-head" style={{ color }}>
              <span>{g.name}</span>
              <small>{target ? '↓ hierher' : `${g.members.length} ${g.members.length === 1 ? 'Person' : 'Leute'}`}</small>
            </div>
            <div className="gg-setup-people">
              {g.members.map(uid => person(uid, color))}
              {!g.members.length && <span className="gg-setup-empty">noch niemand</span>}
            </div>
          </div>
        );
      })}
      {(out.length > 0 || (picked && groupOf(picked) >= 0)) && (
        <div className={`gg-setup-team-box out ${picked && groupOf(picked) >= 0 ? 'target' : ''}`} onClick={() => picked && groupOf(picked) >= 0 && moveTo(-1)}>
          <div className="gg-setup-team-head"><span>Setzt aus</span>{picked && groupOf(picked) >= 0 && <small>↓ hierher</small>}</div>
          <div className="gg-setup-people">
            {out.map(uid => person(uid, 'var(--border)'))}
            {!out.length && <span className="gg-setup-empty">niemand</span>}
          </div>
        </div>
      )}
      <div className="gg-hint">
        {picked ? `${usersById[picked]?.displayName || '?'} ausgewählt: tipp auf ${teamMode ? 'das Team' : '„Spielen mit" oder „Setzt aus"'}.`
          : problem ? <span className="gg-setup-problem">⚠️ {problem}</span>
          : teamMode ? 'Im Team beraten sich alle, die Punkte gehören dem Team. Zum Umsetzen: Person antippen, dann das Team.'
          : 'Zum Aussetzen: Person antippen, dann „Setzt aus".'}
      </div>
    </div>
  );
}

// Background generation of the next round (jeopardy.gen, via realtime) —
// shown to everyone, so nobody wonders whether something is happening. The
// app stays usable; the round appears by itself.
const JEO_GEN_STALE_MS = 6 * 60 * 1000;
function JeoGenCard({ gen, admin, onCancel, onRetry }) {
  const [now, setNow] = useState(Date.now());
  const running = gen?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  if (!gen) return null;
  const started = Date.parse(gen.startedAt || '') || now;
  const secs = Math.max(0, Math.round((now - started) / 1000));
  const stale = running && now - started > JEO_GEN_STALE_MS;
  const cats = gen.categories || [];
  const ready = (c) => !!(gen.parts || {})[c];
  const done = cats.filter(ready).length;

  if (gen.status === 'error' || stale) {
    return (
      <div className="jg-card error">
        <div className="jg-head">
          <span className="jg-icon">⚠️</span>
          <div className="jg-titles">
            <b>{stale ? 'Die Generierung hängt' : 'Generierung fehlgeschlagen'}</b>
            <span>{stale ? 'Seit über 6 Minuten keine Antwort — vermutlich wurde der Server neu gestartet.' : 'Die Fragen konnten nicht erstellt werden.'}</span>
          </div>
        </div>
        {gen.error && <div className="jg-error">{String(gen.error).slice(0, 160)}</div>}
        {admin ? (
          <div className="jg-actions">
            <button className="ww-big-cta green" style={{ marginTop: 0 }} onClick={onRetry}><RotateCcw size={18} /><span>Nochmal versuchen</span></button>
            <button className="ww-mini-btn" onClick={onCancel}>Verwerfen</button>
          </div>
        ) : <div className="ww-muted" style={{ fontSize: 12 }}>Der Host kann es nochmal versuchen.</div>}
      </div>
    );
  }

  return (
    <div className="jg-card">
      <div className="jg-head">
        <span className="ww-spinner jg-spin" />
        <div className="jg-titles">
          <b>Neue Runde wird vorbereitet…</b>
          <span>{done}/{cats.length} Kategorien fertig · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
        </div>
      </div>
      <div className="jg-cats">
        {cats.map(c => (
          <span key={c} className={`jg-cat ${ready(c) ? 'ok' : ''}`}>
            {ready(c) ? <Check size={12} /> : <span className="ww-spinner" style={{ width: 10, height: 10, borderWidth: 1.5 }} />} {c}
          </span>
        ))}
      </div>
      <div className="jg-note">Läuft auf dem Server weiter — ihr könnt die App normal benutzen oder das Handy weglegen. Die Runde erscheint von selbst{admin ? ', du bekommst eine Push' : ''}.</div>
      {admin && <button className="ww-mini-btn" style={{ alignSelf: 'flex-start' }} onClick={onCancel}>Abbrechen</button>}
    </div>
  );
}

// ============================================================
// Kitty Split (Kassensturz)
// ============================================================

// What each participant owes for ONE expense.
//
// `exp.shares[partyId]` may pin a person to a fixed € amount or a percentage
// of the expense; everyone else splits whatever is left, equally. With no
// `shares` at all this is exactly the old "split evenly" behaviour, so older
// expenses keep their numbers.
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
    // Never hand out negative shares if the fixed/percent parts already
    // exceed the total — the payer simply eats the difference.
    const each = Math.max(0, amount - allocated) / evenly.length;
    for (const pid of evenly) out[pid] = each;
  }
  return out;
}

function kittySettlement(expenses, parties) {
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

function KittyView({ me, kitty, members, admin, onPatch }) {
  const users = members.map(m => m.expand?.user).filter(Boolean);
  const expenses = kitty?.expenses || [];
  const externals = Array.isArray(kitty?.externals) ? kitty.externals : [];
  const done = Array.isArray(kitty?.done) ? kitty.done : [];

  // Unified "party" list: app members + external (non-app) people.
  const parties = [
    ...users.map(u => ({ id: u.id, name: u.displayName || u.email?.split('@')[0] || '?', emoji: u.emoji || '🍺', external: false })),
    ...externals.map(x => ({ id: x.id, name: x.name, emoji: '👤', external: true })),
  ];
  const partyById = (id) => parties.find(p => p.id === id);

  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState(null); // set → the drawer edits instead of creating
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(me.id);
  const [participants, setParticipants] = useState(() => parties.map(p => p.id));
  const [extName, setExtName] = useState('');
  // Per-person overrides: { [id]: { type: 'fixed'|'percent', value: '…' } }.
  // Anyone not in here splits the remainder equally.
  const [shares, setShares] = useState({});

  const openAdd = () => {
    setEditId(null);
    setDesc(''); setAmount(''); setPaidBy(me.id);
    setParticipants(parties.map(p => p.id));
    setExtName(''); setShares({});
    setShowAdd(true);
  };

  // Editing reuses the whole add form — same fields, same validation, same
  // live preview. Stored share values are numbers; the inputs want strings.
  const openEdit = (exp) => {
    setEditId(exp.id);
    setDesc(exp.desc || '');
    setAmount(String(exp.amount ?? '').replace('.', ','));
    setPaidBy(exp.paidBy);
    setParticipants([...(exp.participants || [])]);
    const s = {};
    for (const [id, v] of Object.entries(exp.shares || {})) {
      s[id] = { type: v.type, value: String(v.value).replace('.', ',') };
    }
    setShares(s);
    setExtName('');
    setShowAdd(true);
  };

  const toggleParticipant = (uid) => {
    setParticipants(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
    // Dropping someone drops their override too, so it can't linger invisibly.
    setShares(prev => { const n = { ...prev }; delete n[uid]; return n; });
  };
  const cycleShareType = (uid) => setShares(prev => {
    const cur = prev[uid]?.type;
    const next = cur === undefined ? 'fixed' : cur === 'fixed' ? 'percent' : undefined;
    const n = { ...prev };
    if (next === undefined) delete n[uid];
    else n[uid] = { type: next, value: prev[uid]?.value ?? '' };
    return n;
  });
  const setShareValue = (uid, value) => setShares(prev =>
    prev[uid] ? { ...prev, [uid]: { ...prev[uid], value } } : prev);

  // Live preview of who owes what, using the same math as the settlement.
  const parsedAmount = parseFloat(String(amount).replace(',', '.'));
  const cleanShares = useMemo(() => {
    const out = {};
    for (const [id, s] of Object.entries(shares)) {
      const v = parseFloat(String(s.value).replace(',', '.'));
      if (participants.includes(id) && v > 0) out[id] = { type: s.type, value: v };
    }
    return out;
  }, [shares, participants]);
  const preview = useMemo(() => {
    if (!(parsedAmount > 0) || participants.length === 0) return null;
    return expenseShares(
      { amount: parsedAmount, participants, shares: cleanShares },
      parties.map(p => p.id)
    );
  }, [parsedAmount, participants, cleanShares, parties.length]);
  const allocated = Object.entries(cleanShares).reduce(
    (s, [, v]) => s + (v.type === 'fixed' ? v.value : (parsedAmount || 0) * v.value / 100), 0);
  const overAllocated = parsedAmount > 0 && allocated > parsedAmount + 0.005;

  // Any change to the expense set means confirmations are stale — clear `done`.
  const saveExpense = () => {
    const amt = parseFloat(amount.replace(',', '.'));
    if (!desc.trim() || isNaN(amt) || amt <= 0 || participants.length === 0) return;
    const hasShares = Object.keys(cleanShares).length > 0;
    const fields = {
      desc: desc.trim(),
      amount: Math.round(amt * 100) / 100,
      paidBy,
      participants: [...participants],
      // Only carry the key when overrides exist, so an expense edited back to
      // an even split looks exactly like a plain one again.
      ...(hasShares ? { shares: cleanShares } : {}),
    };
    const next = editId
      ? expenses.map(e => {
          if (e.id !== editId) return e;
          const { shares: _dropped, ...rest } = e; // stale overrides must not survive
          return { ...rest, ...fields, editedBy: me.id, editedAt: new Date().toISOString() };
        })
      : [...expenses, { id: String(Date.now()), ...fields, createdBy: me.id, createdAt: new Date().toISOString() }];

    onPatch({ expenses: next, done: [] });
    setShowAdd(false); setEditId(null);
  };

  const deleteExpense = async (id) => {
    if (!await appConfirm('Ausgabe löschen?', { title: 'Ausgabe löschen?' })) return;
    onPatch({ expenses: expenses.filter(e => e.id !== id), done: [] });
  };

  const addExternal = () => {
    const name = extName.trim();
    if (name.length < 1) return;
    const id = `ext-${Date.now()}`;
    onPatch({ externals: [...externals, { id, name }] });
    setParticipants(prev => [...prev, id]); // auto-include the new person
    setExtName('');
  };
  const removeExternal = (id) => {
    onPatch({ externals: externals.filter(x => x.id !== id) });
    setParticipants(prev => prev.filter(p => p !== id));
    if (paidBy === id) setPaidBy(me.id);
  };

  const toggleDone = () => {
    const next = done.includes(me.id) ? done.filter(d => d !== me.id) : [...done, me.id];
    onPatch({ done: next });
  };

  const totalAmount = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const settlement = kittySettlement(expenses, parties);
  const iAmDone = done.includes(me.id);
  const doneCount = users.filter(u => done.includes(u.id)).length;
  const allDone = users.length > 0 && doneCount === users.length;

  const fmt = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="ww-mod-panel">
      <div className="ww-kitty-header">
        <div className="ww-kitty-total">
          <span className="ww-kitty-total-label">GESAMT</span>
          <span className="ww-kitty-total-val">{fmt(totalAmount)} €</span>
        </div>
        <button className="ww-icon-btn" onClick={openAdd} aria-label="Ausgabe hinzufügen">
          <Plus size={18} />
        </button>
      </div>

      {expenses.length === 0 && (
        <div className="ww-kitty-empty">
          <div style={{ fontSize: 32 }}>💰</div>
          <div>Noch keine Ausgaben — tippe + um eine einzutragen.</div>
        </div>
      )}

      <div className="ww-kitty-list">
        {[...expenses].reverse().map(exp => {
          const payer = partyById(exp.paidBy);
          const canDelete = admin || exp.createdBy === me.id || exp.paidBy === me.id;
          const parts = (exp.participants || []).map(pid => partyById(pid)).filter(Boolean);
          // Must go through expenseShares — a custom split makes the naive
          // amount/participants division wrong.
          const owedByParty = expenseShares(exp, parties.map(p => p.id));
          const myShare = owedByParty[me.id] || 0;
          const customSplit = !!(exp.shares && Object.keys(exp.shares).length);
          return (
            // The buttons get their own column instead of floating over the
            // card — absolutely positioned they collided with the amount.
            <div key={exp.id} className="ww-kitty-expense">
              <div className="ww-kitty-exp-main">
                <div className="ww-kitty-exp-top">
                  <span className="ww-kitty-exp-desc">{exp.desc}</span>
                  <span className="ww-kitty-exp-amount">{fmt(exp.amount)} €</span>
                </div>
                <div className="ww-kitty-exp-meta">
                  <span>{payer?.emoji || '🍺'} {payer?.name || '?'} hat bezahlt</span>
                  <span className="ww-kitty-exp-parts">
                    {parts.map(u => u.emoji || '🍺').join('')} {customSplit ? '⚖️ individuell' : `÷${parts.length}`}
                    {myShare > 0.005 && <span className="ww-kitty-myshare"> · mein Anteil: {fmt(myShare)} €</span>}
                  </span>
                </div>
              </div>
              {canDelete && (
                <div className="ww-kitty-exp-actions">
                  <button onClick={() => openEdit(exp)} aria-label="Bearbeiten" title="Bearbeiten">
                    <Pencil size={15} />
                  </button>
                  <button onClick={() => deleteExpense(exp.id)} aria-label="Löschen" title="Löschen">
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {expenses.length > 0 && (
        <div className="ww-kitty-settlement">
          <div className="ww-section-head"><h3>Abrechnung</h3></div>
          {settlement.length === 0 ? (
            <div className="ww-muted" style={{ textAlign: 'center', padding: '12px 0' }}>Alles ausgeglichen ✓</div>
          ) : (
            settlement.map((tx, i) => {
              const from = partyById(tx.from);
              const to = partyById(tx.to);
              return (
                <div key={i} className="ww-kitty-tx">
                  <span className="ww-kitty-tx-from">{from?.emoji || '🍺'} {from?.name || '?'}</span>
                  <span className="ww-kitty-tx-arrow">→</span>
                  <span className="ww-kitty-tx-to">{to?.emoji || '🍺'} {to?.name || '?'}</span>
                  <span className="ww-kitty-tx-amt">{fmt(tx.amount)} €</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Final-status: everyone confirms when they've submitted all expenses */}
      <div className="ww-kitty-done">
        <div className="ww-section-head"><h3>FERTIG-STATUS</h3></div>
        {allDone ? (
          <div className="ww-kitty-alldone">✅ Alle fertig — ihr könnt jetzt ausgleichen! 💸</div>
        ) : (
          <div className="ww-muted" style={{ fontSize: 12, marginBottom: 8 }}>
            {doneCount} von {users.length} haben alles eingereicht. Erst ausgleichen, wenn alle fertig sind.
          </div>
        )}
        <div className="ww-kitty-done-chips">
          {users.map(u => (
            <span key={u.id} className={`ww-kitty-done-chip ${done.includes(u.id) ? 'on' : ''}`}>
              {done.includes(u.id) ? '✓' : '…'} {u.emoji || '🍺'} {u.displayName || u.email?.split('@')[0]}
            </span>
          ))}
        </div>
        <button className={`ww-big-cta ${iAmDone ? '' : 'green'}`} style={{ marginTop: 10 }} onClick={toggleDone}>
          {iAmDone ? <><RotateCcw size={18} /><span>Doch noch nicht fertig</span></> : <><Check size={20} /><span>Fertig, alles eingereicht</span></>}
        </button>
      </div>

      {showAdd && (
        <ModuleSettingsDrawer
          title={editId ? '✏️ Ausgabe bearbeiten' : '💰 Ausgabe eintragen'}
          onClose={() => { setShowAdd(false); setEditId(null); }}
        >
          <label className="ww-label">BESCHREIBUNG</label>
          <input
            className="ww-input"
            placeholder="z.B. Pizza, Getränke, Eintritt…"
            value={desc}
            onChange={e => setDesc(e.target.value)}
          />
          <label className="ww-label">BETRAG (€)</label>
          <input
            className="ww-input"
            type="text"
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={e => setAmount(e.target.value)}
          />
          <label className="ww-label">BEZAHLT VON</label>
          <div className="ww-kitty-pickers">
            {parties.map(p => (
              <button
                key={p.id}
                className={`ww-kitty-picker ${paidBy === p.id ? 'sel' : ''}`}
                onClick={() => setPaidBy(p.id)}
              >
                <span>{p.emoji}</span>
                <span className="ww-kitty-picker-name">{p.name}</span>
              </button>
            ))}
          </div>
          <label className="ww-label">BETEILIGT</label>
          <div className="ww-kitty-pickers">
            {parties.map(p => (
              <button
                key={p.id}
                className={`ww-kitty-picker ${participants.includes(p.id) ? 'sel' : ''}`}
                onClick={() => toggleParticipant(p.id)}
              >
                <span>{p.emoji}</span>
                <span className="ww-kitty-picker-name">{p.name}</span>
              </button>
            ))}
          </div>

          <label className="ww-label">AUFTEILUNG</label>
          <p className="ww-muted" style={{ fontSize: 11, marginTop: -4 }}>
            Standard: alle teilen gleich. Tippe auf <b>=</b>, um jemandem einen festen
            Betrag (<b>€</b>) oder Prozentsatz (<b>%</b>) zu geben — der Rest wird
            gleichmäßig auf die anderen verteilt.
          </p>
          <div className="ww-kitty-splits">
            {parties.filter(p => participants.includes(p.id)).map(p => {
              const s = shares[p.id];
              const owed = preview?.[p.id];
              return (
                <div key={p.id} className="ww-kitty-split-row">
                  <span className="ww-kitty-split-name">{p.emoji} {p.name}</span>
                  <button type="button" className={`ww-kitty-split-mode ${s ? 'on' : ''}`}
                    onClick={() => cycleShareType(p.id)}
                    title="Gleich / fester Betrag / Prozent">
                    {s?.type === 'fixed' ? '€' : s?.type === 'percent' ? '%' : '='}
                  </button>
                  {s ? (
                    <input className="ww-input ww-kitty-split-val" type="text" inputMode="decimal"
                      placeholder={s.type === 'fixed' ? '20' : '50'}
                      value={s.value} onChange={e => setShareValue(p.id, e.target.value)} />
                  ) : (
                    <span className="ww-kitty-split-hint">gleich</span>
                  )}
                  <span className="ww-kitty-split-owed">
                    {owed !== undefined ? `${(Math.round(owed * 100) / 100).toFixed(2)} €` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
          {overAllocated && (
            <div className="ww-err" style={{ marginTop: 8 }}>
              ⚠️ Die festen Anteile ergeben {allocated.toFixed(2)} € — mehr als die
              Ausgabe ({parsedAmount.toFixed(2)} €). Die anderen zahlen dann nichts.
            </div>
          )}

          <label className="ww-label">EXTERNE PERSON (nicht in der App)</label>
          {externals.length > 0 && (
            <div className="ww-kitty-ext-list">
              {externals.map(x => (
                <span key={x.id} className="ww-kitty-ext-chip">
                  👤 {x.name}
                  <button onClick={() => removeExternal(x.id)} aria-label="Entfernen"><X size={11} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="ww-kitty-ext-add">
            <input
              className="ww-input" placeholder="Name z.B. Tom (extern)"
              value={extName} maxLength={30}
              onChange={e => setExtName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addExternal()}
            />
            <button className="ww-mini-btn" onClick={addExternal} disabled={!extName.trim()}><Plus size={13} /> Add</button>
          </div>

          {/* The per-person amounts live in the AUFTEILUNG table above — a
              flat "÷ headcount" line here would contradict custom splits. */}
          <button
            className={`ww-big-cta ${desc.trim() && amount && participants.length > 0 ? '' : 'disabled'}`}
            onClick={saveExpense}
            disabled={!desc.trim() || !amount || participants.length === 0}
          >
            {editId ? <><Check size={20} /><span>Änderungen speichern</span></> : <><Plus size={20} /><span>Eintragen</span></>}
          </button>
        </ModuleSettingsDrawer>
      )}
    </div>
  );
}

// ============================================================
// 5 Schnelle Fragen (Gemischtes Hack — Tool, non-competitive)
// Every event member can navigate. Backend keeps `qIds` (shuffled
// indices into the static SCHNELLE_FRAGEN bank) + `currentIdx` so all
// participants see the exact same question simultaneously.
// ============================================================

// Mulberry32 — small deterministic PRNG used to seed-shuffle the
// question bank so a fresh deck order is stable for everyone.
function seededShuffle(arr, seed) {
  const a = [...arr];
  let s = seed >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(r * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The question bank is ~260 KB — loaded on first use of the game instead of
// with the app, so opening the app stays fast.
let schnelleBank = null;
let schnelleBankPromise = null;
function useSchnelleBank() {
  const [bank, setBank] = useState(schnelleBank);
  useEffect(() => {
    if (bank) return;
    if (!schnelleBankPromise) {
      schnelleBankPromise = import('./schnelleFragenBank.js')
        .then(m => { schnelleBank = m.SCHNELLE_FRAGEN; return schnelleBank; })
        .catch(err => { schnelleBankPromise = null; throw err; });
    }
    let alive = true;
    schnelleBankPromise.then(b => { if (alive) setBank(b); }).catch(() => {});
    return () => { alive = false; };
  }, [bank]);
  return bank;
}

// Pick N distinct random question indices from the full bank.
function pickFive(SCHNELLE_FRAGEN, n = 5) {
  const ids = SCHNELLE_FRAGEN.map((_, i) => i);
  const shuffled = seededShuffle(ids, (Date.now() ^ 0x9e3779b9) & 0xffffffff);
  return shuffled.slice(0, Math.min(n, shuffled.length));
}

function SchnelleFragenView(props) {
  const bank = useSchnelleBank();
  if (!bank) return <div className="ww-empty" style={{ padding: 40 }}><span className="ww-spinner" /></div>;
  return <SchnelleFragenGame {...props} SCHNELLE_FRAGEN={bank} />;
}

function SchnelleFragenGame({ state, onPatch, SCHNELLE_FRAGEN }) {
  // A round is exactly 5 questions. qIds holds those 5 bank indices.
  const qIds = Array.isArray(state?.qIds) && state.qIds.length ? state.qIds : null;
  const currentIdx = Math.max(0, Number(state?.currentIdx) || 0);

  const ensureDeck = () => {
    if (qIds) return qIds;
    const five = pickFive(SCHNELLE_FRAGEN);
    onPatch({ qIds: five, currentIdx: 0 });
    return five;
  };

  const deck = qIds || pickFive(SCHNELLE_FRAGEN);
  const safeIdx = Math.min(currentIdx, deck.length - 1);
  const currentQ = SCHNELLE_FRAGEN[deck[safeIdx]] || SCHNELLE_FRAGEN[0];
  const total = deck.length;
  const isLast = safeIdx >= total - 1;
  // Backwards-compat: bank entries used to be plain strings; now objects.
  const q = typeof currentQ === 'string' ? { q: currentQ } : (currentQ || {});

  const goPrev = () => {
    const d = ensureDeck();
    const next = Math.max(0, safeIdx - 1);
    onPatch({ qIds: d, currentIdx: next });
  };
  const goNext = () => {
    const d = ensureDeck();
    if (safeIdx >= d.length - 1) return; // stop at the 5th — use "neu" to restart
    onPatch({ qIds: d, currentIdx: safeIdx + 1 });
  };
  const reshuffle = async () => {
    if (!await appConfirm('5 neue Fragen ziehen?', { title: 'Neue Runde?', destructive: false, okLabel: 'NEUE 5' })) return;
    onPatch({ qIds: pickFive(SCHNELLE_FRAGEN), currentIdx: 0 });
  };

  return (
    <div className="ww-schnelle">
      <p className="ww-muted" style={{ fontSize: 12, marginTop: 0 }}>
        5 Fragen pro Runde. Diskutiert sie — alle sehen das Gleiche. Danach „Neue 5" für die nächste Runde.
      </p>

      <div className="ww-schnelle-card">
        <div className="ww-schnelle-counter">
          <span className="ww-schnelle-counter-num">{safeIdx + 1}</span>
          <span className="ww-schnelle-counter-total">/ {total}</span>
        </div>
        <div className="ww-schnelle-question">{q.q}</div>
        {(q.ep || q.year || q.author || q.link) && (
          <div className="ww-schnelle-meta">
            {q.author && <span className="ww-schnelle-chip">{q.author}</span>}
            {q.ep && <span className="ww-schnelle-chip">Folge {q.ep}</span>}
            {q.year && <span className="ww-schnelle-chip">{q.year}</span>}
            {q.link && (
              <a
                className="ww-schnelle-spotify"
                href={q.link}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="ww-schnelle-spotify-dot" /> Spotify{q.ts ? ` · ${q.ts}` : ''}
              </a>
            )}
          </div>
        )}
      </div>

      <div className="ww-schnelle-nav">
        <button className="ww-schnelle-nav-btn" onClick={goPrev} disabled={safeIdx === 0} aria-label="Vorherige Frage">
          <ArrowLeft size={20} />
        </button>
        {isLast ? (
          <button className="ww-schnelle-nav-btn primary" onClick={reshuffle} aria-label="Neue 5 Fragen">
            <RotateCcw size={18} />
            <span>Neue 5</span>
          </button>
        ) : (
          <button className="ww-schnelle-nav-btn primary" onClick={goNext} aria-label="Nächste Frage">
            <span>Nächste</span>
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {!isLast && (
        <button className="ww-text-btn" onClick={reshuffle} style={{ marginTop: 16 }}>
          <RotateCcw size={14} /> Neue 5 ziehen
        </button>
      )}
    </div>
  );
}

// ============================================================
// Programm / Zeitplan
// ============================================================

// Cross-platform maps link: opens the maps app on mobile, web map on desktop.
function mapsUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function formatScheduleDay(day) {
  if (!day) return 'Ohne Datum';
  try {
    const d = new Date(day + 'T00:00:00');
    if (isNaN(d.getTime())) return day;
    return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' });
  } catch { return day; }
}

// Format a Date as a local ISO day (YYYY-MM-DD). Avoids toISOString(), which
// converts to UTC and can shift the date by ±1 in non-UTC timezones.
function localISODay(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Enumerate ISO days (YYYY-MM-DD) from start to end inclusive. Open-ended
// (no start) → []. End missing → just the single start day.
function enumerateDays(start, end) {
  if (!start) return [];
  const out = [];
  const s = new Date(start + 'T00:00:00');
  if (isNaN(s.getTime())) return [];
  const e = end ? new Date(end + 'T00:00:00') : s;
  if (isNaN(e.getTime()) || e < s) return [start];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    out.push(localISODay(d));
    if (out.length > 60) break; // safety
  }
  return out;
}

function ScheduleView({ schedule, admin, onPatch, eventStart, eventEnd }) {
  const [editing, setEditing] = useState(null); // entry being edited, or {} for new
  const eventDays = useMemo(() => enumerateDays(eventStart, eventEnd), [eventStart, eventEnd]);
  const openEnded = !eventStart && !eventEnd;

  const entries = useMemo(() => {
    const list = Array.isArray(schedule?.entries) ? [...schedule.entries] : [];
    list.sort((a, b) => (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || ''));
    return list;
  }, [schedule]);

  // group by day; for fixed-range events pre-seed every event day so the plan
  // mirrors the event's timeframe (empty days show a hint).
  const groups = useMemo(() => {
    const m = new Map();
    for (const d of eventDays) m.set(d, []);
    for (const e of entries) {
      const k = e.day || '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(e);
    }
    return [...m.entries()].sort((a, b) => (a[0] || '').localeCompare(b[0] || ''));
  }, [entries, eventDays]);

  const saveEntry = (entry) => {
    const list = Array.isArray(schedule?.entries) ? [...schedule.entries] : [];
    if (entry.id) {
      const idx = list.findIndex(x => x.id === entry.id);
      if (idx >= 0) list[idx] = entry; else list.push(entry);
    } else {
      list.push({ ...entry, id: String(Date.now()) });
    }
    onPatch({ entries: list });
    setEditing(null);
  };
  const deleteEntry = async (id) => {
    if (!await appConfirm('Programmpunkt löschen?')) return;
    const list = (schedule?.entries || []).filter(x => x.id !== id);
    onPatch({ entries: list });
  };

  return (
    <div className="ww-sched">
      {admin && (
        <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setEditing({ day: eventDays[0] || '' })}>
          <Plus size={18} /><span>Programmpunkt</span>
        </button>
      )}

      {entries.length === 0 && eventDays.length === 0 && (
        <div className="ww-empty" style={{ marginTop: 14 }}>
          {admin ? 'Noch nichts geplant — füge den ersten Programmpunkt hinzu.' : 'Der Host hat noch kein Programm eingetragen.'}
        </div>
      )}

      {groups.map(([day, items]) => (
        <div key={day || 'none'} className="ww-sched-day">
          <div className="ww-sched-day-head">{formatScheduleDay(day)}</div>
          {items.length === 0 && (
            <div className="ww-sched-empty">{admin ? 'Noch nichts geplant für diesen Tag.' : 'Nichts geplant.'}</div>
          )}
          <div className="ww-sched-list">
            {items.map(e => (
              <div key={e.id} className="ww-sched-item">
                <div className="ww-sched-time">{e.time || '—'}</div>
                <div className="ww-sched-body">
                  <div className="ww-sched-title">{e.title}</div>
                  {e.location && <div className="ww-sched-loc">📍 {e.location}</div>}
                  {e.address && (
                    <a className="ww-sched-addr" href={mapsUrl(e.address)} target="_blank" rel="noopener noreferrer">
                      🗺️ {e.address}
                    </a>
                  )}
                  {e.note && <div className="ww-sched-note">{e.note}</div>}
                </div>
                {admin && (
                  <div className="ww-sched-actions">
                    <button className="ww-mini-btn" onClick={() => setEditing(e)}>✎</button>
                    <button className="ww-mini-btn red" onClick={() => deleteEntry(e.id)}><X size={12} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      {editing && admin && (
        <ScheduleEntryDrawer entry={editing} onSave={saveEntry} onClose={() => setEditing(null)} eventDays={eventDays} openEnded={openEnded} />
      )}
    </div>
  );
}

function ScheduleEntryDrawer({ entry, onSave, onClose, eventDays = [], openEnded = false }) {
  const [day, setDay] = useState(entry.day || eventDays[0] || '');
  const [time, setTime] = useState(entry.time || '');
  const [title, setTitle] = useState(entry.title || '');
  const [location, setLocation] = useState(entry.location || '');
  const [address, setAddress] = useState(entry.address || '');
  const [note, setNote] = useState(entry.note || '');
  const valid = title.trim().length >= 2;
  // Fixed-range events: pick from the event's days. Open-ended: free date input.
  const useDropdown = eventDays.length > 0;
  // Ensure the currently-edited day is selectable even if it's outside the range.
  const dayOptions = useDropdown && day && !eventDays.includes(day) ? [day, ...eventDays] : eventDays;
  return (
    <ModuleSettingsDrawer title={entry.id ? '🗓️ Programmpunkt bearbeiten' : '🗓️ Neuer Programmpunkt'} onClose={onClose}>
      <label className="ww-label">TITEL</label>
      <input className="ww-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="z.B. Abendessen im Restaurant" />
      <div className="ww-grid2">
        <div>
          <label className="ww-label">TAG</label>
          {useDropdown ? (
            <select className="ww-input" value={day} onChange={e => setDay(e.target.value)}>
              {dayOptions.map(d => <option key={d} value={d}>{formatScheduleDay(d)}</option>)}
            </select>
          ) : (
            <input className="ww-input" type="date" value={day} onChange={e => setDay(e.target.value)} />
          )}
        </div>
        <div>
          <label className="ww-label">UHRZEIT</label>
          <input className="ww-input" type="time" value={time} onChange={e => setTime(e.target.value)} />
        </div>
      </div>
      <label className="ww-label">ORT (NAME)</label>
      <input className="ww-input" value={location} onChange={e => setLocation(e.target.value)} maxLength={80} placeholder="z.B. Trattoria Bella" />
      <label className="ww-label">ADRESSE (FÜR KARTEN-APP)</label>
      <input className="ww-input" value={address} onChange={e => setAddress(e.target.value)} maxLength={160} placeholder="z.B. Hauptstr. 1, 79100 Freiburg" />
      <label className="ww-label">NOTIZ (OPTIONAL)</label>
      <textarea className="ww-textarea" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="z.B. Tisch auf Disco reserviert, Dresscode leger" />
      <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid}
        onClick={() => onSave({ ...entry, day, time, title: title.trim(), location: location.trim(), address: address.trim(), note: note.trim() })}>
        <Check size={18} /><span>Speichern</span>
      </button>
    </ModuleSettingsDrawer>
  );
}

// ============================================================
// Challenges — peer dares, decided by the group
// ============================================================
// Flow (non-secret 1:1): Punkte (group taps a fair value, majority → median)
// → Machen (the challenged player reports "geschafft", with photo if needed)
// → Urteil (group votes zählt / zählt nicht, majority decides). The automatic
// steps run server-side (backend/pb_hooks/challenge_flow.js). Secret dares are
// decided by their creator; group dares by their creator per participant.

const CH_POINTS = [1, 2, 3, 5, 8, 10];
const chMedian = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b); const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

function ChallengesView({ me, admin, members, challenges, votes = [], entries = [], onCreate, onResolve, onDelete, onVote, onPhoto, onEntryResolve, onEntryPhoto, onSetCouple, jump, onJumpDone }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const others = members.map(m => m.expand?.user).filter(u => u && u.id !== me.id);
  const nm = (id) => (id === me.id ? 'Du' : usersById[id]?.displayName || '?');
  const emo = (id) => usersById[id]?.emoji || '🍺';

  const [composeOpen, setComposeOpen] = useState(false);
  const [tab, setTab] = useState('active');
  const [highlightId, setHighlightId] = useState(null);
  const [manageId, setManageId] = useState(null);

  const entriesFor = (cid) => entries.filter(en => en.challenge === cid);
  const isMyEntry = (en) => en.user === me.id || en.partner === me.id;
  const groupResolved = (c) => { const es = entriesFor(c.id); return es.length > 0 && es.every(en => en.status === 'done' || en.status === 'failed'); };
  const isResolved = (c) => (c.group ? groupResolved(c) : (c.status === 'done' || c.status === 'failed'));
  const votesFor = (cid, phase) => votes.filter(v => v.challenge === cid && v.phase === phase);
  const myVote = (cid, phase) => votesFor(cid, phase).find(v => v.voter === me.id);
  const eligibleCount = Math.max(0, members.length - 1);
  const majority = Math.floor(eligibleCount / 2) + 1;
  const canManage = (c) => c.fromUser === me.id || admin;
  const canSee = (c) => !c.secret || c.fromUser === me.id || c.toUser === me.id || admin;
  const proposed = (c) => chMedian(votesFor(c.id, 'points').map(v => Number(v.points) || 0).filter(Boolean)) || Number(c.reward) || 0;

  // Deep link (push / bell / start card) → scroll to the card and flash it.
  useEffect(() => {
    if (!jump) return;
    const target = challenges.find(c => c.id === jump);
    if (target && isResolved(target)) setTab('done');
    const t = setTimeout(() => {
      document.getElementById(`chal-${jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightId(jump);
      setTimeout(() => setHighlightId(null), 2400);
    }, 150);
    onJumpDone?.();
    return () => clearTimeout(t);
  }, [jump]);

  const active = challenges.filter(c => !isResolved(c));
  const resolved = challenges.filter(isResolved);
  const needsMyVote = (c) => !c.group && !c.secret && c.toUser !== me.id
    && ((c.status === 'voting' && !myVote(c.id, 'points')) || (c.status === 'judging' && !myVote(c.id, 'done')));
  const isMine = (c) => (c.group
    ? entriesFor(c.id).some(en => isMyEntry(en) && (en.status || 'pending') !== 'done' && en.status !== 'failed')
    : c.toUser === me.id);
  const groupNeedsMe = (c) => c.group && canManage(c) && entriesFor(c.id).some(en => en.status === 'claimed');
  const secretNeedsMe = (c) => !c.group && c.secret && c.fromUser === me.id;
  const mine = active.filter(isMine);
  const toDo = active.filter(c => !isMine(c) && (needsMyVote(c) || groupNeedsMe(c) || secretNeedsMe(c)));
  const rest = active.filter(c => !mine.includes(c) && !toDo.includes(c));

  const pickPhoto = (handler) => (e) => { const f = e.target.files && e.target.files[0]; if (f) handler(f); e.target.value = ''; };
  const PhotoButtons = ({ onFile, label = 'Fotobeweis' }) => (
    <div className="ch-photo-btns">
      <label className="ch-btn secondary">📷 {label}
        <input type="file" accept="image/*" capture="environment" hidden onChange={pickPhoto(onFile)} />
      </label>
      <label className="ch-btn secondary">🖼️ Galerie
        <input type="file" accept="image/*" hidden onChange={pickPhoto(onFile)} />
      </label>
    </div>
  );
  const Photo = ({ url, thumb }) => (
    <a className="ch-photo" href={url} target="_blank" rel="noopener noreferrer"><img src={thumb} alt="Fotobeweis" loading="lazy" /></a>
  );

  const steps = (c) => {
    const order = ['voting', 'open', 'judging'];
    const idx = order.indexOf(c.status);
    return (
      <div className="ch-steps" aria-hidden="true">
        {['Punkte', 'Machen', 'Urteil'].map((l, i) => (
          <span key={l} className={`ch-step ${i < idx ? 'past' : ''} ${i === idx ? 'now' : ''}`}>{l}</span>
        ))}
      </div>
    );
  };

  const manageRow = (c) => (
    <div className="ch-manage">
      {!c.group && !isResolved(c) && <>
        <button onClick={() => { onResolve(c.id, { status: 'done' }); setManageId(null); }}>✓ Als geschafft werten</button>
        <button onClick={() => { onResolve(c.id, { status: 'failed' }); setManageId(null); }}>✗ Als gescheitert werten</button>
        {!c.secret && c.status !== 'voting' && <button onClick={() => { onResolve(c.id, { status: 'voting' }); setManageId(null); }}>↺ Zurück zur Punkte-Abstimmung</button>}
      </>}
      {!c.group && isResolved(c) && <button onClick={() => { onResolve(c.id, { status: c.secret ? 'open' : 'judging' }); setManageId(null); }}>↺ Wieder öffnen</button>}
      <button className="danger" onClick={() => { setManageId(null); onDelete(c.id); }}>Löschen</button>
    </div>
  );

  const renderSingle = (c) => {
    const pts = c.status === 'voting' ? proposed(c) : Number(c.reward) || 0;
    const visible = canSee(c);
    const amTarget = c.toUser === me.id;
    const ptsVotes = votesFor(c.id, 'points');
    const verdicts = votesFor(c.id, 'done');
    const yes = verdicts.filter(v => v.verdict === 'done').length;
    const no = verdicts.filter(v => v.verdict === 'failed').length;
    const needsPhoto = c.isPhoto && !c.photo;
    let body = null;

    if (c.status === 'done' || c.status === 'failed') {
      body = (
        <div className={`ch-result ${c.status}`}>
          {c.status === 'done' ? `✓ Geschafft · +${pts}` : `✗ Nicht geschafft${Number(c.penalty) ? ` · −${c.penalty}` : ''}`}
        </div>
      );
    } else if (c.secret) {
      body = c.fromUser === me.id || admin ? (
        <div className="ch-actions two">
          <button className="ch-btn good" onClick={() => onResolve(c.id, { status: 'done' })}><Check size={18} /> Geschafft</button>
          <button className="ch-btn bad" onClick={() => onResolve(c.id, { status: 'failed' })}><X size={18} /> Nicht geschafft</button>
        </div>
      ) : amTarget ? (
        <>
          {needsPhoto && <PhotoButtons onFile={(f) => onPhoto(c.id, f)} />}
          <div className="ch-wait">{nm(c.fromUser)} entscheidet, ob es zählt.</div>
        </>
      ) : <div className="ch-wait">Geheim zwischen {nm(c.fromUser)} und {nm(c.toUser)}.</div>;
    } else if (c.status === 'voting') {
      body = amTarget ? (
        <div className="ch-wait">Die anderen legen gerade fest, wie viele Punkte das wert ist · {ptsVotes.length}/{majority}</div>
      ) : (
        <>
          <div className="ch-ask">Wie viele Punkte ist das wert?</div>
          <div className="ch-chips">
            {CH_POINTS.map(p => (
              <button key={p} className={`ch-chip ${Number(myVote(c.id, 'points')?.points) === p ? 'on' : ''}`} onClick={() => onVote(c.id, 'points', p)}>{p}</button>
            ))}
          </div>
          <div className="ch-progress">{ptsVotes.length} von {majority} Stimmen · danach geht's los</div>
        </>
      );
    } else if (c.status === 'open') {
      body = amTarget ? (
        <>
          {needsPhoto && <PhotoButtons onFile={(f) => onPhoto(c.id, f)} label="Foto machen" />}
          <button className={`ch-btn good wide ${needsPhoto ? 'disabled' : ''}`} disabled={needsPhoto}
            onClick={() => onResolve(c.id, { status: 'judging' })}>
            <Check size={18} /> {needsPhoto ? 'Erst Foto, dann melden' : 'Geschafft melden'}
          </button>
          <button className="ch-link" onClick={async () => {
            if (await appConfirm('Aufgeben? Die Challenge zählt dann als nicht geschafft.', { title: 'Aufgeben?', okLabel: 'Aufgeben' })) onResolve(c.id, { status: 'failed' });
          }}>Aufgeben</button>
        </>
      ) : <div className="ch-wait">⏳ {nm(c.toUser)} ist dran.</div>;
    } else if (c.status === 'judging') {
      body = amTarget ? (
        <div className="ch-wait">Die Gruppe stimmt ab, ob es zählt · {yes} ja / {no} nein</div>
      ) : (
        <>
          <div className="ch-ask">Zählt das?</div>
          <div className="ch-actions two">
            <button className={`ch-btn good ${myVote(c.id, 'done')?.verdict === 'done' ? 'on' : ''}`} onClick={() => onVote(c.id, 'done', 'done')}><Check size={18} /> Zählt</button>
            <button className={`ch-btn bad ${myVote(c.id, 'done')?.verdict === 'failed' ? 'on' : ''}`} onClick={() => onVote(c.id, 'done', 'failed')}><X size={18} /> Zählt nicht</button>
          </div>
          <div className="ch-progress">{yes} ja · {no} nein · {majority} entscheiden</div>
        </>
      );
    }

    return (
      <div key={c.id} id={`chal-${c.id}`} className={`ch-card ${c.status} ${highlightId === c.id ? 'flash' : ''}`}>
        <div className="ch-head">
          <span className="ch-av">{emo(c.toUser)}</span>
          <span className="ch-who">
            <b>{nm(c.toUser)}</b>
            <small>von {nm(c.fromUser)} · {fmtRelTime(c.created)}</small>
          </span>
          <span className="ch-pts">{pts}<small>Pkt</small></span>
        </div>
        <div className="ch-text">{visible ? c.text : '🤫 Geheime Challenge'}</div>
        {(c.isPhoto || c.secret) && (
          <div className="ch-tags">
            {c.secret && <span>🤫 Geheim</span>}
            {c.isPhoto && <span>📸 Fotobeweis</span>}
          </div>
        )}
        {c.photo && visible && <Photo url={challengePhotoUrl(c)} thumb={challengePhotoUrl(c, '0x480')} />}
        {!c.secret && !isResolved(c) && steps(c)}
        {body}
        {canManage(c) && (
          <button className="ch-more" onClick={() => setManageId(manageId === c.id ? null : c.id)} aria-label="Optionen">
            <Ellipsis size={18} />
          </button>
        )}
        {manageId === c.id && manageRow(c)}
      </div>
    );
  };

  const renderGroup = (c) => {
    const es = entriesFor(c.id).sort((a, b) => isMyEntry(b) - isMyEntry(a)); // mine first
    const reward = Number(c.reward) || 0;
    const done = es.filter(en => en.status === 'done').length;
    return (
      <div key={c.id} id={`chal-${c.id}`} className={`ch-card group ${highlightId === c.id ? 'flash' : ''}`}>
        <div className="ch-head">
          <span className="ch-av">{c.couples ? '💞' : '👥'}</span>
          <span className="ch-who">
            <b>{c.couples ? `${es.length} Pärchen` : `${es.length} Leute`}</b>
            <small>von {nm(c.fromUser)} · {fmtRelTime(c.created)}</small>
          </span>
          <span className="ch-pts">{reward}<small>Pkt</small></span>
        </div>
        <div className="ch-text">{c.text}</div>
        {c.isPhoto && <div className="ch-tags"><span>📸 Fotobeweis</span></div>}
        <div className="ch-entries">
          {es.map(en => {
            const st = en.status || 'pending';
            const mineE = isMyEntry(en);
            return (
              <div key={en.id} className={`ch-entry ${st}`}>
                <div className="ch-entry-row">
                  <span className="ch-entry-av">{emo(en.user)}{en.partner ? emo(en.partner) : ''}</span>
                  <span className="ch-entry-name">{en.partner ? (mineE ? `Du & ${nm(en.user === me.id ? en.partner : en.user)}` : `${nm(en.user)} & ${nm(en.partner)}`) : nm(en.user)}</span>
                  <span className={`ch-entry-st ${st}`}>{st === 'done' ? '✓' : st === 'failed' ? '✗' : st === 'claimed' ? '🙋 gemeldet' : '⏳'}</span>
                </div>
                {en.photo && <Photo url={challengeEntryPhotoUrl(en)} thumb={challengeEntryPhotoUrl(en, '0x320')} />}
                {mineE && st === 'pending' && (c.isPhoto && !en.photo ? (
                  <>
                    <PhotoButtons onFile={(f) => onEntryPhoto(en.id, f)} label="Foto machen" />
                    <div className="ch-progress">Mit dem Foto ist die Challenge gemeldet{en.partner ? ', eins für euch beide reicht' : ''}.</div>
                  </>
                ) : (
                  <button className="ch-btn good wide" onClick={() => onEntryResolve(en.id, { status: 'claimed' })}><Check size={16} /> Geschafft melden</button>
                ))}
                {mineE && st === 'claimed' && !canManage(c) && (
                  <button className="ch-link" onClick={() => onEntryResolve(en.id, { status: 'pending' })}>Meldung zurückziehen</button>
                )}
                {canManage(c) && (st === 'pending' || st === 'claimed') && (
                  <div className="ch-actions two small">
                    <button className="ch-btn good" onClick={() => onEntryResolve(en.id, { status: 'done' })}>✓ +{reward}</button>
                    <button className="ch-btn bad" onClick={() => onEntryResolve(en.id, { status: 'failed' })}>✗</button>
                  </div>
                )}
                {canManage(c) && (st === 'done' || st === 'failed') && (
                  <button className="ch-link" onClick={() => onEntryResolve(en.id, { status: 'pending' })}>Zurücksetzen</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="ch-progress">{done} von {es.length} geschafft{canManage(c) ? ` · du entscheidest ${c.couples ? 'pro Pärchen' : 'pro Person'}` : ''}</div>
        {canManage(c) && (
          <button className="ch-more" onClick={() => setManageId(manageId === c.id ? null : c.id)} aria-label="Optionen"><Ellipsis size={18} /></button>
        )}
        {manageId === c.id && manageRow(c)}
      </div>
    );
  };
  const card = (c) => (c.group ? renderGroup(c) : renderSingle(c));
  const section = (title, list) => list.length > 0 && (
    <section className="ab-section">
      <div className="ab-section-title">{title}</div>
      <div className="ch-list">{list.map(card)}</div>
    </section>
  );

  return (
    <div className="ch">
      <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setComposeOpen(true)} disabled={others.length === 0}>
        <Plus size={20} /><span>Challenge stellen</span>
      </button>

      <div className="ch-seg" role="tablist">
        <button role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Aktiv{active.length ? ` · ${active.length}` : ''}</button>
        <button role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Erledigt{resolved.length ? ` · ${resolved.length}` : ''}</button>
      </div>

      {tab === 'active' && (active.length === 0 ? (
        <div className="ab-empty">
          <div className="ab-empty-emoji">🎯</div>
          <h3>Gerade keine offenen Challenges</h3>
          <p>Fordere jemanden heraus. Die Gruppe legt die Punkte fest und entscheidet am Ende, ob es zählt.</p>
        </div>
      ) : (
        <>
          {section('Du bist dran', mine)}
          {section('Wartet auf dich', toDo)}
          {section('Läuft gerade', rest)}
        </>
      ))}
      {tab === 'done' && (resolved.length === 0
        ? <div className="ab-empty"><div className="ab-empty-emoji">🏁</div><h3>Noch nichts entschieden</h3><p>Abgeschlossene Challenges landen hier.</p></div>
        : <div className="ch-list">{resolved.map(card)}</div>)}

      {composeOpen && (
        <ChallengeComposer me={me} others={others} members={members} admin={admin} onSetCouple={onSetCouple}
          onClose={() => setComposeOpen(false)}
          onSubmit={async (data) => { await onCreate(data); setComposeOpen(false); setTab('active'); }} />
      )}
    </div>
  );
}

const COUPLE_IDEAS = [
  { text: 'Schickt ein Foto von euch auf dem Hinweg', reward: 3, photo: true },
  { text: 'Stellt euer allererstes gemeinsames Foto nach', reward: 5, photo: true },
  { text: 'Zeigt uns eure beste Hebefigur aus Dirty Dancing', reward: 5, photo: true },
  { text: 'Tauscht ein Kleidungsstück und behaltet es eine Stunde an', reward: 4, photo: true },
  { text: 'Legt zusammen einen Discofox aufs Parkett', reward: 4 },
];

// Three short steps instead of one long form: Wen → Was → Feinschliff.
function ChallengeComposer({ me, others, members, admin, onSetCouple, onSubmit, onClose }) {
  const [step, setStep] = useState(0);
  const couples = useContext(CouplesContext);
  const [forCouples, setForCouples] = useState(false);
  const [pairIds, setPairIds] = useState([]); // picked couples by key
  const [editCouples, setEditCouples] = useState(false);
  const pairKey = (c) => c.join('|');
  const pairs = couples.filter(c => pairIds.includes(pairKey(c)));
  const nameOf = (id) => (id === me.id ? 'Du' : members.find(m => m.expand?.user?.id === id)?.expand.user.displayName || '?');
  const emojiOf = (id) => members.find(m => m.expand?.user?.id === id)?.expand.user.emoji || '🍺';
  const pairName = (c) => (c[1] === me.id ? [c[1], c[0]] : c).map(nameOf).join(' & ');
  const [targets, setTargets] = useState([]);
  const [random, setRandom] = useState(false);
  const [includeMe, setIncludeMe] = useState(false);
  const [text, setText] = useState('');
  const [reward, setReward] = useState(3);
  const [isPhoto, setIsPhoto] = useState(false);
  const [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const freshIdeas = () => {
    const out = [];
    for (let i = 0; i < 12 && out.length < 3; i++) {
      const c = randomChallenge(out.map(x => x.text).join('|'));
      if (c && !out.some(x => x.text === c.text)) out.push(c);
    }
    return out;
  };
  const [ideas, setIdeas] = useState(freshIdeas);

  const group = forCouples || (!random && targets.length > 1);
  const single = !forCouples && (random || targets.length === 1);
  const toggle = (id) => { setRandom(false); setTargets(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]); };
  const who = forCouples ? (pairs.length === couples.length && pairs.length > 1 ? 'Alle Pärchen' : pairs.map(pairName).join(', ')) : random ? 'Zufall' : targets.length === others.length && others.length > 1 ? 'Alle' :
    targets.map(id => others.find(u => u.id === id)?.displayName || '?').join(', ');
  const canNext = step === 0 ? (forCouples ? pairs.length > 0 && !editCouples : random || targets.length > 0) : step === 1 ? text.trim().length >= 2 : true;
  useEffect(() => { if (!single) setSecret(false); }, [single]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (forCouples) {
        await onSubmit({ couples: pairs, text: text.trim(), reward, isPhoto });
      } else if (group) {
        await onSubmit({ group: true, participants: [...targets, ...(includeMe ? [me.id] : [])], text: text.trim(), reward, isPhoto });
      } else {
        const toUsers = random ? [others[Math.floor(Math.random() * others.length)].id] : targets;
        await onSubmit({ toUsers, text: text.trim(), reward, secret, isPhoto });
      }
    } finally { setBusy(false); }
  };

  const titles = ['Wen forderst du heraus?', 'Was soll passieren?', 'Feinschliff'];
  return (
    <ModuleSettingsDrawer title={`${titles[step]}`} onClose={onClose}>
      <div className="chc">
        <div className="chc-dots" aria-label={`Schritt ${step + 1} von 3`}>
          {[0, 1, 2].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}
        </div>

        {step === 0 && members.length > 2 && (
          <div className="ch-seg" role="tablist" style={{ margin: 0 }}>
            <button role="tab" aria-selected={!forCouples} className={!forCouples ? 'on' : ''} onClick={() => setForCouples(false)}>Einzelne</button>
            <button role="tab" aria-selected={forCouples} className={forCouples ? 'on' : ''} onClick={() => {
              setForCouples(true);
              if (!pairIds.length) setPairIds(couples.map(pairKey));
            }}>💞 Pärchen</button>
          </div>
        )}

        {step === 0 && forCouples && (couples.length === 0 || editCouples ? (
          <>
            <CouplesEditor members={members} me={me} admin={admin} onSet={onSetCouple} />
            {couples.length > 0 && (
              <button className="ch-btn secondary" onClick={() => { setEditCouples(false); setPairIds(couples.map(pairKey)); }}>Fertig</button>
            )}
          </>
        ) : (
          <>
            <div className="cpl-pick">
              {couples.map(c => {
                const k = pairKey(c); const on = pairIds.includes(k);
                return (
                  <button key={k} className={`cp-pick-btn ${on ? 'on' : ''}`} aria-pressed={on}
                    onClick={() => setPairIds(prev => (on ? prev.filter(x => x !== k) : [...prev, k]))}>
                    {on && <span className="cp-pick-badge">✓</span>}
                    <span className="cp-pick-emoji">{emojiOf(c[0])}{emojiOf(c[1])}</span>
                    <span className="cp-pick-name">{pairName(c)}</span>
                  </button>
                );
              })}
            </div>
            <p className="chc-hint">Jedes Pärchen hat eine gemeinsame Aufgabe: Ein Foto oder eine Meldung reicht, die Punkte bekommen beide.</p>
            <button className="ch-link" onClick={() => setEditCouples(true)}>Pärchen ändern</button>
          </>
        ))}

        {step === 0 && !forCouples && (
          <>
            <div className="chc-quick">
              <button className={`ch-chip wide ${random ? 'on' : ''}`} onClick={() => { setRandom(r => !r); setTargets([]); }}>🎲 Zufall</button>
              {others.length > 1 && (
                <button className={`ch-chip wide ${!random && targets.length === others.length ? 'on' : ''}`}
                  onClick={() => { setRandom(false); setTargets(targets.length === others.length ? [] : others.map(u => u.id)); }}>👥 Alle</button>
              )}
            </div>
            <div className="cp-pick">
              {others.map(u => (
                <button key={u.id} className={`cp-pick-btn ${targets.includes(u.id) ? 'on' : ''}`} onClick={() => toggle(u.id)}>
                  {targets.includes(u.id) && <span className="cp-pick-badge">✓</span>}
                  <span className="cp-pick-emoji">{u.emoji || '🍺'}</span>
                  <span className="cp-pick-name">{u.displayName}</span>
                </button>
              ))}
            </div>
            <p className="chc-hint">
              {random ? 'Beim Abschicken wird ein Opfer ausgelost.' :
                group ? 'Mehrere ausgewählt: wird eine Gruppen-Challenge, jede:r meldet für sich.' :
                  'Tipp mehrere an für eine Gruppen-Challenge.'}
            </p>
            {group && (
              <button className="ab-row chc-row" onClick={() => setIncludeMe(v => !v)} role="switch" aria-checked={includeMe}>
                <span className="ab-row-main"><span className="ab-row-title">Ich mache selbst mit</span></span>
                <span className={`ab-switch-ctl ${includeMe ? 'on' : ''}`}><span /></span>
              </button>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <textarea className="ww-textarea chc-text" rows={3} maxLength={280} value={text} autoFocus
              onChange={e => setText(e.target.value)} placeholder={forCouples ? 'z.B. Schickt ein Foto von euch auf dem Hinweg' : 'z.B. Bestell die nächste Runde auf Französisch'} />
            <div className="chc-ideas-head">
              <span>Ideen</span>
              {!forCouples && <button className="ch-link" onClick={() => setIdeas(freshIdeas())}><Dice5 size={15} /> Neue Ideen</button>}
            </div>
            <div className="chc-ideas">
              {(forCouples ? COUPLE_IDEAS : ideas).map(c => (
                <button key={c.text} className="chc-idea" onClick={() => { setText(c.text); setReward(c.reward || 3); setIsPhoto(!!c.photo); }}>
                  {c.text}{c.photo ? ' 📸' : ''}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="chc-summary">
              <div><span>An</span><b>{who}</b></div>
              <div><span>Aufgabe</span><b>{text}</b></div>
            </div>
            <div className="chc-points">
              <div>
                <div className="chc-points-label">Punkte</div>
                <div className="chc-points-sub">
                  {forCouples ? 'für beide, wenn sie es schaffen' : group ? 'pro Person, die es schafft' : secret ? 'zahlst du aus deinen Punkten' : 'Vorschlag, die Gruppe stimmt ab'}
                </div>
              </div>
              <div className="chc-stepper">
                <button onClick={() => setReward(r => Math.max(1, r - 1))} aria-label="Weniger">−</button>
                <b>{reward}</b>
                <button onClick={() => setReward(r => Math.min(50, r + 1))} aria-label="Mehr">+</button>
              </div>
            </div>
            <div className="ab-group" style={{ marginTop: 12 }}>
              <button className="ab-row" onClick={() => setIsPhoto(v => !v)} role="switch" aria-checked={isPhoto}>
                <span className="ab-row-icon">📸</span>
                <span className="ab-row-main"><span className="ab-row-title">Fotobeweis nötig</span></span>
                <span className={`ab-switch-ctl ${isPhoto ? 'on' : ''}`}><span /></span>
              </button>
              {single && (
                <button className="ab-row" onClick={() => setSecret(v => !v)} role="switch" aria-checked={secret}>
                  <span className="ab-row-icon">🤫</span>
                  <span className="ab-row-main">
                    <span className="ab-row-title">Geheim</span>
                    <span className="ab-row-sub">Nur ihr beide seht den Text, du entscheidest allein</span>
                  </span>
                  <span className={`ab-switch-ctl ${secret ? 'on' : ''}`}><span /></span>
                </button>
              )}
            </div>
          </>
        )}

        <div className="chc-nav">
          {step > 0 && <button className="ch-btn secondary" onClick={() => setStep(s => s - 1)}>Zurück</button>}
          {step < 2
            ? <button className={`ch-btn primary ${canNext ? '' : 'disabled'}`} disabled={!canNext} onClick={() => setStep(s => s + 1)}>Weiter</button>
            : <button className="ch-btn primary" disabled={busy} onClick={submit}>{busy ? <span className="ww-spinner" /> : <Target size={18} />} Challenge stellen</button>}
        </div>
      </div>
    </ModuleSettingsDrawer>
  );
}

// ============================================================
// Shared palette (team split etc.)
// ============================================================

const ENTRANT_PALETTE = ['#8b7bff', '#22c55e', '#4cc9f0', '#ef4444', '#f59e0b', '#a855f7', '#eab308', '#ec4899'];

// ============================================================
// Wettkämpfe — one generic module for every sport / bar game
// ============================================================

// One-tap starters. Picking one creates the competition right away; everything
// stays editable afterwards.
const COMPETITION_PRESETS = [
  { name: 'Beer Pong', emoji: '🍺', format: 'duel', pointsWin: 3 },
  { name: 'Padel', emoji: '🎾', format: 'duel', pointsWin: 3 },
  { name: 'Kicker', emoji: '⚽', format: 'duel', pointsWin: 2 },
  { name: 'Flunkyball', emoji: '🎳', format: 'duel', pointsWin: 3 },
  { name: 'Darts', emoji: '🎯', format: 'ranking', placePoints: [5, 3, 1] },
  { name: 'Go-Kart', emoji: '🏎️', format: 'ranking', placePoints: [5, 3, 1] },
];

const fmtRelTime = (iso) => {
  if (!iso) return '';
  const d = new Date(String(iso).replace(' ', 'T'));
  if (isNaN(d)) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'gerade eben';
  if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std.`;
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' · ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
};

function CompetitionsView({ me, admin, members, competitions, matches, onCreate, onPatch, onDelete, onMatchSave, onMatchDelete }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const [openId, setOpenId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const open = competitions.find(c => c.id === openId) || null;

  // A competition that was deleted elsewhere must not leave us on a dead page.
  useEffect(() => { if (openId && !open) setOpenId(null); }, [openId, open]);

  const createPreset = async (p) => {
    const rec = await onCreate(p);
    if (rec) setOpenId(rec.id);
  };

  if (open) {
    return (
      <CompetitionDetail
        me={me} admin={admin} comp={open} usersById={usersById} members={members}
        matches={matches.filter(m => m.competition === open.id)}
        onBack={() => setOpenId(null)}
        onPatch={(patch) => onPatch(open.id, patch)}
        onDelete={async () => { if (await onDelete(open.id)) setOpenId(null); }}
        onMatchSave={(data, editId) => onMatchSave(open.id, data, editId)}
        onMatchDelete={onMatchDelete}
      />
    );
  }

  const existing = new Set(competitions.map(c => (c.name || '').toLowerCase()));
  const presets = COMPETITION_PRESETS.filter(p => !existing.has(p.name.toLowerCase()));

  return (
    <div className="cp">
      {competitions.length === 0 ? (
        <div className="cp-empty">
          <div className="cp-empty-emoji">🏆</div>
          <h3>Noch kein Wettkampf</h3>
          <p>Beer Pong, Padel, Darts oder was ihr sonst spielt: anlegen, Ergebnisse eintragen, Punkte landen automatisch in der Rangliste.</p>
        </div>
      ) : (
        <div className="cp-list">
          {competitions.map(c => {
            const ms = matches.filter(m => m.competition === c.id);
            const totals = {};
            for (const m of ms) for (const uid of matchPlayers(m)) totals[uid] = (totals[uid] || 0) + matchPointsFor(uid, c, m);
            const lead = Object.entries(totals).sort((a, b) => b[1] - a[1])[0];
            const leader = lead && lead[1] > 0 ? usersById[lead[0]] : null;
            return (
              <button key={c.id} className="cp-card" onClick={() => setOpenId(c.id)}>
                <span className="cp-card-emoji">{c.emoji || '🏆'}</span>
                <span className="cp-card-main">
                  <span className="cp-card-name">{c.name}</span>
                  <span className="cp-card-sub">
                    {c.format === 'ranking' ? 'Rangliste' : 'Duell'} · {ms.length} {ms.length === 1 ? 'Spiel' : 'Spiele'}
                    {leader && <> · {leader.emoji || '🍺'} {leader.displayName} vorn</>}
                  </span>
                </span>
                <ChevronRight size={18} className="cp-chev" />
              </button>
            );
          })}
        </div>
      )}

      {presets.length > 0 && (
        <>
          <div className="cp-label">{competitions.length ? 'Weitere anlegen' : 'Schnell anlegen'}</div>
          <div className="cp-presets">
            {presets.map(p => (
              <button key={p.name} className="cp-preset" onClick={() => createPreset(p)}>
                <span>{p.emoji}</span>{p.name}
              </button>
            ))}
          </div>
        </>
      )}
      <button className="ww-big-cta" onClick={() => setCreateOpen(true)}>
        <Plus size={20} /><span>Neuer Wettkampf</span>
      </button>

      {createOpen && (
        <ModuleSettingsDrawer title="Neuer Wettkampf" onClose={() => setCreateOpen(false)}>
          <CompetitionForm
            submitLabel="Anlegen"
            onSubmit={async (data) => { const rec = await onCreate(data); if (rec) { setCreateOpen(false); setOpenId(rec.id); } }}
          />
        </ModuleSettingsDrawer>
      )}
    </div>
  );
}

function CompetitionForm({ initial = {}, submitLabel, onSubmit, onDelete }) {
  const [name, setName] = useState(initial.name || '');
  const [emoji, setEmoji] = useState(initial.emoji || '🏆');
  const [format, setFormat] = useState(initial.format || 'duel');
  const [pointsWin, setPointsWin] = useState(initial.pointsWin ?? 3);
  const [places, setPlaces] = useState(placePointsOf(initial).join(', '));
  const [busy, setBusy] = useState(false);
  const valid = name.trim().length >= 2;
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const placePoints = places.split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 8);
    try {
      await onSubmit({
        name: name.trim(), emoji, format,
        pointsWin: Math.max(0, Number(pointsWin) || 0),
        placePoints: placePoints.length ? placePoints : DEFAULT_PLACE_POINTS,
      });
    } finally { setBusy(false); }
  };
  return (
    <div>
      <label className="ww-label" htmlFor="cp-name">Name</label>
      <input id="cp-name" className="ww-input" value={name} maxLength={40} placeholder="z.B. Tischtennis" onChange={e => setName(e.target.value)} />
      <label className="ww-label">Symbol</label>
      <div className="ww-emoji-grid">
        {['🏆', ...MODULE_ICONS.filter(e => e !== '🏆')].slice(0, 24).map(e => (
          <button key={e} type="button" className={`ww-emoji-btn ${emoji === e ? 'sel' : ''}`} onClick={() => setEmoji(e)}>{e}</button>
        ))}
      </div>
      <label className="ww-label">Format</label>
      <div className="ww-auth-tabs" style={{ marginBottom: 6 }}>
        <button className={`ww-auth-tab ${format === 'duel' ? 'active' : ''}`} onClick={() => setFormat('duel')}>Duell</button>
        <button className={`ww-auth-tab ${format === 'ranking' ? 'active' : ''}`} onClick={() => setFormat('ranking')}>Rangliste</button>
      </div>
      <p className="ww-muted" style={{ fontSize: 13, marginTop: 0 }}>
        {format === 'duel'
          ? 'Seite gegen Seite, 1 gegen 1 oder Team gegen Team. Die Gewinner bekommen die Punkte.'
          : 'Alle treten an und werden platziert. Punkte nach Platzierung.'}
      </p>
      {format === 'duel' ? (
        <>
          <label className="ww-label" htmlFor="cp-pts">Punkte pro Sieg</label>
          <input id="cp-pts" className="ww-input" type="number" inputMode="numeric" min={0} max={100} value={pointsWin} onChange={e => setPointsWin(e.target.value)} />
        </>
      ) : (
        <>
          <label className="ww-label" htmlFor="cp-places">Punkte für Platz 1, 2, 3 …</label>
          <input id="cp-places" className="ww-input" inputMode="numeric" value={places} onChange={e => setPlaces(e.target.value)} placeholder="5, 3, 1" />
        </>
      )}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} disabled={!valid || busy} onClick={submit}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{submitLabel}</span>
      </button>
      {onDelete && (
        <button className="ww-danger-btn red" style={{ marginTop: 14 }} onClick={onDelete}>
          <Trash2 size={14} /> Wettkampf löschen
        </button>
      )}
    </div>
  );
}

function CompetitionDetail({ me, admin, comp, usersById, members, matches, onBack, onPatch, onDelete, onMatchSave, onMatchDelete }) {
  const [recordOpen, setRecordOpen] = useState(false);
  const [editMatch, setEditMatch] = useState(null);
  const [prefill, setPrefill] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const canManage = admin || comp.createdBy === me.id;
  const name = (uid) => usersById[uid]?.displayName || '?';
  const emo = (uid) => usersById[uid]?.emoji || '🍺';

  const table = useMemo(() => {
    const t = {};
    for (const m of matches) {
      for (const uid of matchPlayers(m)) {
        const row = t[uid] || (t[uid] = { uid, played: 0, wins: 0, pts: 0 });
        row.played += 1;
        const p = matchPointsFor(uid, comp, m);
        row.pts += p;
        if (comp.format === 'ranking' ? (m.places || [])[0] === uid : p > 0) row.wins += 1;
      }
    }
    return Object.values(t).sort((a, b) => b.pts - a.pts || b.wins - a.wins);
  }, [matches, comp]);

  const last = matches[0];
  const startRecord = (pre = null) => { setEditMatch(null); setPrefill(pre); setRecordOpen(true); };

  return (
    <div className="cp">
      <button className="cp-back" onClick={onBack}><ArrowLeft size={16} /> Wettkämpfe</button>
      <div className="cp-hero">
        <span className="cp-hero-emoji">{comp.emoji || '🏆'}</span>
        <div className="cp-hero-main">
          <h2>{comp.name}</h2>
          <div className="cp-card-sub">
            {comp.format === 'ranking'
              ? `Rangliste · Punkte ${placePointsOf(comp).join(' / ')}`
              : `Duell · ${Number(comp.pointsWin) || 0} Punkte pro Sieg`}
          </div>
        </div>
        {canManage && (
          <button className="ww-icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Einstellungen"><Settings size={18} /></button>
        )}
      </div>

      <button className="ww-big-cta" onClick={() => startRecord()}>
        <Plus size={20} /><span>Ergebnis eintragen</span>
      </button>
      {last && (
        <button className="cp-rematch" onClick={() => startRecord(last)}>
          <RotateCcw size={14} /> Revanche mit denselben {comp.format === 'ranking' ? 'Spielern' : 'Seiten'}
        </button>
      )}

      <div className="cp-label">Rangliste</div>
      {table.length === 0 ? (
        <div className="ww-empty">Noch kein Ergebnis eingetragen.</div>
      ) : (
        <div className="cp-table">
          {table.map((r, i) => (
            <div key={r.uid} className={`cp-row ${r.uid === me.id ? 'me' : ''}`}>
              <span className="cp-rank">{i + 1}</span>
              <span className="cp-av">{emo(r.uid)}</span>
              <span className="cp-row-name">{name(r.uid)}</span>
              <span className="cp-row-meta">{r.wins}/{r.played}</span>
              <span className="cp-row-pts">{r.pts}</span>
            </div>
          ))}
          <div className="cp-legend">{comp.format === 'ranking' ? 'Siege / Teilnahmen' : 'Siege / Spiele'} · Punkte</div>
        </div>
      )}

      {matches.length > 0 && <div className="cp-label">Letzte Spiele</div>}
      <div className="cp-matches">
        {matches.map(m => {
          const mine = admin || comp.createdBy === me.id || m.createdBy === me.id;
          const pending = String(m.id).startsWith('tmp-');
          return (
            <div key={m.id} className={`cp-match ${pending ? 'pending' : ''}`}>
              {comp.format === 'ranking' ? (
                <div className="cp-places">
                  {(m.places || []).map((uid, i) => (
                    <span key={uid} className={`cp-place ${i === 0 ? 'win' : ''}`}><b>{i + 1}.</b> {emo(uid)} {name(uid)}</span>
                  ))}
                </div>
              ) : (
                <div className="cp-duel">
                  {(m.sides || []).map((side, si) => (
                    <Fragment key={si}>
                      {si > 0 && <span className="cp-vs">{Array.isArray(m.score) && m.score.length === (m.sides || []).length ? `${m.score[si - 1]}:${m.score[si]}` : 'vs'}</span>}
                      <span className={`cp-side ${Number(m.winner) === si ? 'win' : ''} ${Number(m.winner) === -1 ? 'draw' : ''}`}>
                        {side.map(uid => <span key={uid}>{emo(uid)} {name(uid)}</span>)}
                      </span>
                    </Fragment>
                  ))}
                </div>
              )}
              <div className="cp-match-foot">
                <span>{pending ? 'Wird gespeichert…' : `${fmtRelTime(m.created)}${usersById[m.createdBy] ? ` · von ${name(m.createdBy)}` : ''}`}</span>
                {mine && !pending && (
                  <span className="cp-match-actions">
                    <button onClick={() => { setEditMatch(m); setPrefill(m); setRecordOpen(true); }} aria-label="Bearbeiten"><Pencil size={14} /></button>
                    <button onClick={() => onMatchDelete(m.id)} aria-label="Löschen"><Trash2 size={14} /></button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {recordOpen && (
        <ModuleSettingsDrawer title={editMatch ? 'Ergebnis ändern' : `${comp.emoji || '🏆'} Ergebnis eintragen`} onClose={() => setRecordOpen(false)}>
          <MatchRecorder
            comp={comp} members={members} prefill={prefill} me={me}
            onSave={async (data) => { setRecordOpen(false); await onMatchSave(data, editMatch?.id || null); }}
          />
        </ModuleSettingsDrawer>
      )}
      {settingsOpen && (
        <ModuleSettingsDrawer title="Wettkampf bearbeiten" onClose={() => setSettingsOpen(false)}>
          <CompetitionForm
            initial={comp} submitLabel="Speichern"
            onSubmit={async (data) => { await onPatch(data); setSettingsOpen(false); }}
            onDelete={async () => { setSettingsOpen(false); await onDelete(); }}
          />
        </ModuleSettingsDrawer>
      )}
    </div>
  );
}

// Result entry. Duel: tap a player to cycle them through Seite A → Seite B →
// out, then tap the winning side. Ranking: tap players in finishing order.
function MatchRecorder({ comp, members, prefill, me, onSave }) {
  const users = members.map(m => m.expand?.user).filter(Boolean);
  const isRanking = comp.format === 'ranking';
  const [sideOf, setSideOf] = useState(() => {
    const map = {};
    if (!isRanking && Array.isArray(prefill?.sides)) prefill.sides.forEach((side, i) => side.forEach(uid => { map[uid] = i; }));
    return map;
  });
  const [order, setOrder] = useState(() => (isRanking && Array.isArray(prefill?.places) ? [...prefill.places] : []));
  const [winner, setWinner] = useState(() => (prefill && prefill.winner != null && prefill.id ? Number(prefill.winner) : null));
  const [scoreA, setScoreA] = useState(prefill?.id && Array.isArray(prefill.score) ? String(prefill.score[0] ?? '') : '');
  const [scoreB, setScoreB] = useState(prefill?.id && Array.isArray(prefill.score) ? String(prefill.score[1] ?? '') : '');

  const sideA = users.filter(u => sideOf[u.id] === 0).map(u => u.id);
  const sideB = users.filter(u => sideOf[u.id] === 1).map(u => u.id);
  const cycle = (uid) => setSideOf(prev => {
    const cur = prev[uid];
    const next = { ...prev };
    if (cur === undefined) next[uid] = 0;
    else if (cur === 0) next[uid] = 1;
    else delete next[uid];
    return next;
  });
  const couples = useContext(CouplesContext);
  // Tapping a couple moves both through the sides together.
  const cyclePair = (c) => setSideOf(prev => {
    const next = { ...prev };
    const cur = prev[c[0]] === prev[c[1]] ? prev[c[0]] : undefined;
    const to = cur === undefined ? (sideA.length && !sideB.length ? 1 : 0) : cur === 0 ? 1 : undefined;
    for (const u of c) { if (to === undefined) delete next[u]; else next[u] = to; }
    return next;
  });
  const togglePlace = (uid) => setOrder(prev => prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid]);

  const validDuel = sideA.length > 0 && sideB.length > 0 && winner !== null;
  const validRank = order.length >= 2;
  const save = () => {
    if (isRanking) { if (validRank) onSave({ places: order, sides: [], winner: null, score: [] }); return; }
    if (!validDuel) return;
    const sa = scoreA === '' ? null : Number(scoreA);
    const sb = scoreB === '' ? null : Number(scoreB);
    onSave({ sides: [sideA, sideB], winner, score: sa != null && sb != null ? [sa, sb] : [], places: [] });
  };
  // Typing a score picks the winner, so the common path is two numbers + save.
  useEffect(() => {
    if (isRanking || scoreA === '' || scoreB === '') return;
    const a = Number(scoreA), b = Number(scoreB);
    if (Number.isFinite(a) && Number.isFinite(b)) setWinner(a > b ? 0 : b > a ? 1 : -1);
  }, [scoreA, scoreB, isRanking]);

  if (isRanking) {
    return (
      <div>
        <p className="ww-muted" style={{ fontSize: 13, marginTop: 0 }}>Tippe die Spieler in der Reihenfolge ihrer Platzierung, Platz 1 zuerst. Nochmal tippen nimmt sie raus.</p>
        <div className="cp-pick">
          {users.map(u => {
            const idx = order.indexOf(u.id);
            return (
              <button key={u.id} className={`cp-pick-btn ${idx >= 0 ? 'on' : ''}`} onClick={() => togglePlace(u.id)}>
                {idx >= 0 && <span className="cp-pick-badge">{idx + 1}</span>}
                <span className="cp-pick-emoji">{u.emoji || '🍺'}</span>
                <span className="cp-pick-name">{u.displayName}</span>
              </button>
            );
          })}
        </div>
        {order.length > 0 && <button className="cp-rematch" onClick={() => setOrder([])}><RotateCcw size={14} /> Reihenfolge leeren</button>}
        <button className={`ww-big-cta ${validRank ? '' : 'disabled'}`} disabled={!validRank} onClick={save}>
          <Check size={20} /><span>Speichern</span>
        </button>
      </div>
    );
  }

  const names = (ids) => ids.map(id => users.find(u => u.id === id)?.displayName || '?').join(' & ');
  return (
    <div>
      <p className="ww-muted" style={{ fontSize: 13, marginTop: 0 }}>Einmal tippen: Seite A. Nochmal: Seite B. Ein drittes Mal nimmt die Person wieder raus.</p>
      {couples.length > 0 && (
        <div className="cpl-free" style={{ marginBottom: 10 }}>
          {couples.map(c => {
            const sd = sideOf[c[0]] === sideOf[c[1]] ? sideOf[c[0]] : undefined;
            return (
              <button key={c.join('|')} className={`gg-setup-person ${sd !== undefined ? 'picked' : ''}`} onClick={() => cyclePair(c)}>
                💞 {c.map(id => users.find(u => u.id === id)?.displayName).join(' & ')}{sd !== undefined ? ` · ${sd === 0 ? 'A' : 'B'}` : ''}
              </button>
            );
          })}
        </div>
      )}
      <div className="cp-pick">
        {users.map(u => {
          const sd = sideOf[u.id];
          return (
            <button key={u.id} className={`cp-pick-btn ${sd === 0 ? 'a' : sd === 1 ? 'b' : ''}`} onClick={() => cycle(u.id)}>
              {sd !== undefined && <span className="cp-pick-badge">{sd === 0 ? 'A' : 'B'}</span>}
              <span className="cp-pick-emoji">{u.emoji || '🍺'}</span>
              <span className="cp-pick-name">{u.displayName}</span>
            </button>
          );
        })}
      </div>

      <label className="ww-label">Wer hat gewonnen?</label>
      <div className="cp-win">
        <button className={`cp-win-btn a ${winner === 0 ? 'on' : ''}`} disabled={!sideA.length} onClick={() => setWinner(0)}>
          <span className="cp-win-tag">Seite A</span>{sideA.length ? names(sideA) : 'noch leer'}
        </button>
        <button className={`cp-win-btn b ${winner === 1 ? 'on' : ''}`} disabled={!sideB.length} onClick={() => setWinner(1)}>
          <span className="cp-win-tag">Seite B</span>{sideB.length ? names(sideB) : 'noch leer'}
        </button>
      </div>
      <button className={`cp-draw ${winner === -1 ? 'on' : ''}`} onClick={() => setWinner(-1)}>Unentschieden</button>

      <label className="ww-label">Spielstand (optional)</label>
      <div className="cp-score">
        <input className="ww-input" inputMode="numeric" placeholder="A" value={scoreA} onChange={e => setScoreA(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Punkte Seite A" />
        <span>:</span>
        <input className="ww-input" inputMode="numeric" placeholder="B" value={scoreB} onChange={e => setScoreB(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Punkte Seite B" />
      </div>

      <button className={`ww-big-cta ${validDuel ? '' : 'disabled'}`} disabled={!validDuel} onClick={save}>
        <Check size={20} /><span>Speichern</span>
      </button>
    </div>
  );
}

// ============================================================
// Live settings drawer
// ============================================================

function ModuleSettingsDrawer({ title, onClose, children }) {
  // `position: fixed` is relative to the LAYOUT viewport, which iOS does not
  // shrink for the keyboard — so a bottom-anchored drawer keeps extending
  // behind it. Earlier attempts guessed a keyboard height and forced
  // window.scrollTo(0,0) to undo iOS's page-translate; that fought the browser
  // (and broke badly when stepping through fields with the keyboard's ‹ › bar).
  //
  // Instead: anchor the drawer to the VISUAL viewport. offsetTop/height
  // describe exactly the area the user can actually see, translation and
  // keyboard included, so the drawer simply follows it. Nothing is guessed and
  // iOS is never fought.
  const [vp, setVp] = useState(null); // { top, height, kb }
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp({
        top: Math.round(vv.offsetTop),
        height: Math.round(vv.height),
        kb: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)),
      }));
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);
  // >20px filters out the address-bar shuffle; only a real keyboard counts.
  const kbOpen = !!vp && vp.kb > 20;

  // Lifting the drawer above the keyboard isn't enough on its own: a field far
  // down the form is then simply below the (now much shorter) drawer, so you
  // type blind. Remember whatever has focus and scroll it into the visible part
  // of the body — once on focus, and again when the keyboard height actually
  // arrives (visualViewport reports it *after* the focus event).
  const bodyRef = useRef(null);
  const focusedRef = useRef(null);
  // Deterministic instead of scrollIntoView: park the field a third of the way
  // down the *currently visible* body. scrollIntoView('center') kept leaving it
  // flush against the bottom edge, where iOS's autofill bar covers it.
  const revealFocused = () => {
    const body = bodyRef.current;
    const el = focusedRef.current;
    if (!body || !el || !document.contains(el)) return;
    const bodyRect = body.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const wanted = bodyRect.top + Math.min(bodyRect.height * 0.33, 160);
    const delta = elRect.top - wanted;
    if (Math.abs(delta) > 4) body.scrollTo({ top: body.scrollTop + delta, behavior: 'smooth' });
  };
  // iOS animates the keyboard in and reports the size in steps, so nudge the
  // field into place a few times rather than betting on a single moment.
  const revealSoon = () => [60, 250, 500].forEach(ms => setTimeout(revealFocused, ms));
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const onFocusIn = (e) => {
      if (!e.target?.matches?.('input, textarea, select, [contenteditable]')) return;
      focusedRef.current = e.target;
      revealSoon();
    };
    const onFocusOut = () => { focusedRef.current = null; };
    body.addEventListener('focusin', onFocusIn);
    body.addEventListener('focusout', onFocusOut);
    return () => {
      body.removeEventListener('focusin', onFocusIn);
      body.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  useEffect(() => { if (kbOpen) revealSoon(); }, [kbOpen, vp?.height]);

  // Portal to <body> so the drawer escapes any ancestor positioning
  // context (.ww-app's flex/overflow:hidden was clipping fixed children
  // on iOS Safari). With the portal it's a direct child of <body>,
  // position: fixed works as expected, and we can fill the viewport
  // safely.
  return createPortal(
    <>
      <div className="ww-drawer-backdrop" onClick={onClose} />
      <div
        className="ww-drawer"
        role="dialog"
        aria-modal="true"
        // While the keyboard is up the drawer stops being bottom-anchored and
        // instead covers exactly the visible viewport rectangle. top/height
        // come straight from visualViewport, so page-translate and keyboard are
        // both already accounted for — no guessed offsets. min-height/height
        // from the stylesheet must be cleared, since min-height beats
        // max-height in CSS and would stop it from shrinking.
        style={kbOpen ? {
          top: vp.top + 8,
          height: vp.height - 8,
          bottom: 'auto',
          minHeight: 0,
          maxHeight: 'none',
        } : undefined}
      >
        <div className="ww-drawer-head">
          <h3>{title}</h3>
          <button className="ww-icon-btn" onClick={onClose} aria-label="Schließen"><X size={16} /></button>
        </div>
        {/* Room to scroll the LAST field up into the reading position, plus
            slack for the keyboard's accessory bar if it overlaps us. */}
        <div
          className="ww-drawer-body"
          ref={bodyRef}
          style={kbOpen ? { paddingBottom: Math.round(vp.height * 0.7) } : undefined}
        >
          {children}
        </div>
      </div>
    </>,
    document.body
  );
}

// ============================================================
// Crew
// ============================================================

function CrewView({ members, statsMap, event, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, myId, onShowUserDetail, onSaveMyWishes, admin, onSetCouple }) {
  const couples = useContext(CouplesContext);
  const nameOf = (uid) => members.find(m => m.expand?.user?.id === uid)?.expand.user.displayName || '?';
  // Couples stand next to each other in the list.
  const sorted = [];
  for (const m of members) {
    if (sorted.includes(m)) continue;
    sorted.push(m);
    const p = partnerIn(couples, m.expand?.user?.id);
    const pm = p && members.find(x => x.expand?.user?.id === p);
    if (pm && !sorted.includes(pm)) sorted.push(pm);
  }
  const myMembership = members.find(m => (m.expand?.user?.id || m.user) === myId);
  return (
    <div className="ww-crew">
      {myMembership && (
        <MyEventWishes membership={myMembership} onSave={onSaveMyWishes} eventName={event.name} />
      )}
      {members.length > 1 && (
        <>
          <div className="ab-section-title">Pärchen</div>
          <CouplesEditor members={members} me={{ id: myId }} admin={admin} onSet={onSetCouple} />
        </>
      )}
      <div className="ab-section-title">Alle ({members.length})</div>
      <div className="ww-crew-list">
        {sorted.map(m => {
          const u = m.expand?.user; if (!u) return null;
          const s = statsMap[u.id] || {};
          const points = computeTotalPoints(u.id, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party);
          // Event-specific wishes live on the membership row.
          const food = m.foodWishes || '';
          const drink = m.drinkWishes || '';
          return (
            <div key={u.id} className={`ww-crew-card ${u.id === myId ? 'me' : ''}`}>
              <button className="ww-crew-head clickable" onClick={() => onShowUserDetail?.(u.id)}>
                <div className="ww-crew-emoji">{u.emoji || '🍺'}</div>
                <div className="ww-crew-name">{u.displayName || u.email}{u.id === myId && <span className="ww-you">Du</span>}
                  {partnerIn(couples, u.id) && <span className="cpl-with">💞 {nameOf(partnerIn(couples, u.id))}</span>}
                </div>
                <div className="ww-crew-pts">{points} pkt</div>
              </button>
              {food && <div className="ww-crew-line"><b>Essen:</b> {food}</div>}
              {drink && <div className="ww-crew-line"><b>Trinken:</b> {drink}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Couples: who belongs together at this event (events.couples). Used for
// couple challenges, team splits and the couple standings.
// ============================================================

const CouplesContext = createContext([]);

// Only pairs whose two people are both (still) in the event.
function couplesOf(event, members) {
  const ids = new Set((members || []).map(m => m.expand?.user?.id));
  return (Array.isArray(event?.couples) ? event.couples : [])
    .filter(c => Array.isArray(c) && c.length === 2 && ids.has(c[0]) && ids.has(c[1]));
}
const partnerIn = (couples, uid) => { const c = couples.find(x => x.includes(uid)); return c ? (c[0] === uid ? c[1] : c[0]) : null; };

// Hosts pair anybody (tap one, tap the other); everybody else picks their own
// partner.
function CouplesEditor({ members, me, admin, onSet }) {
  const couples = useContext(CouplesContext);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const users = members.map(m => m.expand?.user).filter(Boolean);
  const byId = Object.fromEntries(users.map(u => [u.id, u]));
  const myPartner = partnerIn(couples, me.id);
  const free = users.filter(u => !partnerIn(couples, u.id));
  const canPick = admin || !myPartner;
  const first = admin ? picked : (myPartner ? null : me.id);
  const run = async (a, b) => { setBusy(true); await onSet(a, b); setPicked(null); setBusy(false); };
  const tap = (uid) => {
    if (admin && !picked) { setPicked(uid); return; }
    if (uid === first) { setPicked(null); return; }
    run(first, uid);
  };
  const split = async (c) => {
    if (await appConfirm(`${byId[c[0]].displayName} und ${byId[c[1]].displayName} sind dann hier kein Pärchen mehr.`, { title: 'Pärchen auflösen?', okLabel: 'Auflösen' })) run(c[0], '');
  };
  const choices = admin ? free : free.filter(u => u.id !== me.id);
  return (
    <div className="cpl">
      {couples.map(c => (
        <div key={c.join('|')} className="cpl-row">
          <span className="cpl-emo">{byId[c[0]].emoji || '🍺'}{byId[c[1]].emoji || '🍺'}</span>
          <span className="cpl-names">{byId[c[0]].displayName} & {byId[c[1]].displayName}</span>
          {(admin || c.includes(me.id)) && (
            <button className="cpl-x" disabled={busy} onClick={() => split(c)} aria-label="Pärchen auflösen"><X size={16} /></button>
          )}
        </div>
      ))}
      {canPick && choices.length > (admin ? 1 : 0) && (
        <>
          <div className="cpl-hint">
            {admin
              ? (picked ? `Und wer gehört zu ${byId[picked]?.displayName}?` : 'Tipp zwei Leute nacheinander an, die zusammengehören.')
              : 'Bist du mit jemandem hier? Tipp die Person an.'}
          </div>
          <div className="cpl-free">
            {choices.map(u => (
              <button key={u.id} className={`gg-setup-person ${picked === u.id ? 'picked' : ''}`} disabled={busy} onClick={() => tap(u.id)}>
                {u.emoji || '🍺'} {u.displayName}
              </button>
            ))}
          </div>
        </>
      )}
      {!couples.length && !(canPick && choices.length > (admin ? 1 : 0)) && <div className="cpl-hint">Noch keine Pärchen.</div>}
    </div>
  );
}

// ---- Team dealing, shared by all team games and "Teams auslosen" ----
// mode: 'mix' (ignore couples) | 'together' | 'apart' (couples split up)
const shuffled = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
function dealTeams(ids, n, couples = [], mode = 'mix') {
  const teams = Array.from({ length: n }, () => []);
  const mine = mode === 'mix' ? [] : couples.filter(c => c.every(u => ids.includes(u)));
  const singles = shuffled(ids.filter(u => !mine.some(c => c.includes(u))));
  const smallest = (not) => shuffled(teams).filter(t => t !== not).sort((a, b) => a.length - b.length)[0];
  for (const c of shuffled(mine)) {
    const [a, b] = shuffled(c);
    const t = smallest();
    t.push(a);
    (mode === 'together' || n < 2 ? t : smallest(t)).push(b);
  }
  for (const u of singles) smallest().push(u);
  return teams;
}
// Every couple is a team; the others play in twos (a leftover person joins
// the last team).
function coupleTeams(ids, couples) {
  const teams = couples.filter(c => c.every(u => ids.includes(u))).map(c => [...c]);
  const singles = shuffled(ids.filter(u => !teams.some(t => t.includes(u))));
  while (singles.length > 1) teams.push(singles.splice(0, 2));
  if (singles.length && teams.length) teams[teams.length - 1].push(singles[0]);
  return teams;
}
function CoupleModeSeg({ mode, onChange }) {
  return (
    <div className="cpl-mode">
      <span>Pärchen</span>
      <div className="gg-seg">
        {[['mix', 'Egal'], ['together', 'Zusammen'], ['apart', 'Getrennt']].map(([k, l]) => (
          <button key={k} className={mode === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

// Editable card for the current user's event-specific food/drink wishes.
function MyEventWishes({ membership, onSave, eventName }) {
  const [food, setFood] = useState(membership.foodWishes || '');
  const [drink, setDrink] = useState(membership.drinkWishes || '');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setFood(membership.foodWishes || '');
    setDrink(membership.drinkWishes || '');
  }, [membership.id, membership.foodWishes, membership.drinkWishes]);
  const dirty = food !== (membership.foodWishes || '') || drink !== (membership.drinkWishes || '');
  const hasWishes = (membership.foodWishes || '').trim() || (membership.drinkWishes || '').trim();

  return (
    <div className="ww-mywishes">
      <button className="ww-mywishes-head" onClick={() => setOpen(o => !o)}>
        <Utensils size={15} />
        <span className="ww-mywishes-title">Meine Wünsche für dieses Event</span>
        <ChevronRight size={16} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {!open && !hasWishes && (
        <p className="ww-muted" style={{ fontSize: 12, margin: '4px 2px 0' }}>
          Noch keine Wünsche — tippe zum Hinzufügen, was du auf {eventName} essen/trinken willst.
        </p>
      )}
      {!open && hasWishes && (
        <div className="ww-mywishes-summary">
          {membership.foodWishes && <div className="ww-crew-line"><b>Essen:</b> {membership.foodWishes}</div>}
          {membership.drinkWishes && <div className="ww-crew-line"><b>Trinken:</b> {membership.drinkWishes}</div>}
        </div>
      )}
      {open && (
        <div className="ww-mywishes-form">
          <label className="ww-label"><Utensils size={12} /> ESSENSWÜNSCHE (DIESES EVENT)</label>
          <textarea className="ww-textarea" rows={2} value={food} onChange={e => setFood(e.target.value)}
            placeholder="z.B. Spareribs, Grillkäse, viel Fleisch..." />
          <label className="ww-label"><Beer size={12} /> GETRÄNKEWÜNSCHE (DIESES EVENT)</label>
          <textarea className="ww-textarea" rows={2} value={drink} onChange={e => setDrink(e.target.value)}
            placeholder="z.B. Tannenzäpfle, Bourbon, Mate..." />
          <button className={`ww-big-cta ${dirty ? '' : 'disabled'}`} disabled={!dirty}
            onClick={() => onSave({ foodWishes: food.trim(), drinkWishes: drink.trim() })}>
            <Check size={18} /><span>Wünsche speichern</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Gleich gedacht — team word association. Everybody writes one word for a
// category; a team scores the size of its biggest group of identical answers
// (2 of 3 wrote "Apfel" → 2). All writes go through /api/gg/action (hooks);
// answers stay private (gg_answers) until the host reveals.
// ============================================================

const GG_CATEGORIES = [
  'Obst', 'Gemüse', 'Haustier', 'Automarke', 'Biersorte', 'Cocktail', 'Schnaps', 'Pizzabelag', 'Eissorte',
  'Käsesorte', 'Süßigkeit', 'Frühstück', 'Gewürz', 'Fast-Food-Kette', 'Supermarkt', 'Getränk auf einer Party',
  'Sportart', 'Olympische Sportart', 'Fußballverein', 'Fußballer', 'Formel-1-Fahrer', 'Musikinstrument', 'Band',
  'Rapper', 'Schlagerstar', 'Superheld', 'Disney-Film', 'Zeichentrickfigur', 'Schauspieler', 'Serie', 'Videospiel',
  'Brettspiel', 'Kartenspiel', 'Saufspiel', 'Märchen', 'Hauptstadt in Europa', 'Deutsche Stadt', 'Bundesland',
  'Urlaubsland', 'Insel', 'Fluss', 'Baum', 'Blume', 'Vogel', 'Fisch', 'Insekt', 'Zootier', 'Dinosaurier', 'Planet',
  'Körperteil', 'Beruf', 'Möbelstück', 'Küchengerät', 'Werkzeug', 'Kleidungsstück', 'Schuhmarke', 'Smartphone-App',
  'Etwas Rotes', 'Etwas Gelbes', 'Etwas, das stinkt', 'Etwas im Kühlschrank', 'Etwas im Badezimmer',
  'Etwas, das man am Strand braucht', 'Etwas, das man beim Camping dabei hat', 'Name für einen Hund',
  'Ausrede fürs Zuspätkommen', 'Typisch deutsch', 'Etwas, das nachts Geräusche macht', 'Weihnachten',
  'Silvester', 'Etwas mit Rädern', 'Etwas Rundes', 'Etwas, das man im Baumarkt kauft', 'Hunderasse',
  'Getreide', 'Nudelsorte', 'Brotsorte', 'Wurstsorte', 'Weinsorte', 'Farbe', 'Wetter', 'Emoji',
];

const ggNorm = (s) => String(s || '').normalize('NFC').trim().toLowerCase()
  .replace(/^(der|die|das|den|dem|ein|eine|einen|the|a|an)\s+/, '')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '');

// Answers of `uids` in a revealed round, grouped by (merged) key, biggest first.
function ggGroups(round, uids) {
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
const ggTeamRoundScore = (round, team) => {
  if (!round?.revealedAt) return 0;
  const best = ggGroups(round, team.members || [])[0];
  return best && best.uids.length >= 2 ? best.uids.length : 0;
};
const ggGameTotals = (game) => {
  const out = {};
  for (const t of (game?.teams || [])) out[t.id] = (game.rounds || []).reduce((n, r) => n + ggTeamRoundScore(r, t), 0);
  return out;
};
// Place with ties sharing the better place (5, 5, 3 → 1., 1., 3.).
const ggPlaceOf = (totals, teamId) => 1 + Object.values(totals).filter(v => v > (totals[teamId] || 0)).length;

// Leaderboard points per finished Partie: the team's place → pointsPerPosition.
function ggPointsBreakdown(userId, gg) {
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

function GleichGedachtView({ me, gg, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';

  const games = Array.isArray(gg?.games) ? gg.games : [];
  const lastGame = games[games.length - 1];
  const game = lastGame && !lastGame.finishedAt ? lastGame : null;
  const rounds = game?.rounds || [];
  const round = rounds[rounds.length - 1] || null;
  const open = !!(round && !round.revealedAt);
  const iPlay = !!game && (game.teams || []).some(t => (t.members || []).includes(me.id));
  const finished = games.filter(g => g.finishedAt);

  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      await ggAction(event.id, action, args);
      if (okMsg) toast(okMsg);
      onRefresh?.();
      return true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      return false;
    } finally { setBusy(false); }
  };

  // --- my answer for the open round ---
  const [mine, setMine] = useState(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setMine(null); setDraft(''); setEditing(false);
    if (!open || !iPlay) return;
    let alive = true;
    getMyGgAnswer(round.id).then(r => { if (alive) setMine(r); });
    return () => { alive = false; };
  }, [round?.id, open, iPlay]);
  const submit = async () => {
    const t = draft.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      const rec = await saveGgAnswer(event.id, round.id, t, mine?.id);
      setMine(rec); setEditing(false);
    } catch (e) {
      toast(`⚠️ ${e?.response?.message || e.message || 'Konnte nicht speichern'}`);
    } finally { setSending(false); }
  };

  // --- host: next category ---
  const [cat, setCat] = useState('');
  const usedCats = useMemo(() => new Set(games.flatMap(g => (g.rounds || []).map(r => ggNorm(r.category)))), [games]);
  const rollCat = () => {
    const pool = GG_CATEGORIES.filter(c => !usedCats.has(ggNorm(c)) && c !== cat);
    const from = pool.length ? pool : GG_CATEGORIES;
    setCat(from[Math.floor(Math.random() * from.length)]);
  };
  const startRound = async () => {
    const c = cat.trim();
    if (!c) { rollCat(); return; }
    if (await act('newRound', { category: c })) setCat('');
  };

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showRound, setShowRound] = useState(null); // older round id to expand

  const teamColor = (i) => ENTRANT_PALETTE[i % ENTRANT_PALETTE.length];

  // ---------- no running Partie: setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        <div className="gg-rules">
          <b>So geht's</b>
          <span>Alle bekommen dieselbe Kategorie und schreiben geheim einen Begriff auf. Jedes Team bekommt so viele Punkte, wie Leute aus dem Team <i>dasselbe</i> geschrieben haben. Bei „Obst" mit Apfel, Apfel, Banane gibt's 2 Punkte, ganz allein zählt nichts.</span>
        </div>
        {admin ? (
          <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy}
            onStart={(teams) => act('startGame', { teams }, 'Partie gestartet 🧠')} />
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🧠</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {finished.length > 0 && (
          <>
            <div className="gg-section">Gespielte Partien</div>
            {finished.slice().reverse().map(g => {
              const gi = games.indexOf(g);
              const totals = ggGameTotals(g);
              const ranked = (g.teams || []).slice().sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0));
              return (
                <div key={g.id} className="gg-card">
                  <div className="gg-card-head">
                    <b>Partie {gi + 1}</b>
                    <span>{(g.rounds || []).length} Runden</span>
                    {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${gi + 1} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
                  </div>
                  {ranked.length === 1 && (
                    <div className="gg-hint">Zusammen gespielt: {totals[ranked[0].id] || 0} Punkte aus {(g.rounds || []).length} Runden, {(g.rounds || []).filter(r => ggTeamRoundScore(r, ranked[0]) > 0).length}× gleich gedacht</div>
                  )}
                  {ranked.map(t => (
                    <div key={t.id} className="gg-score-row">
                      <span className="gg-place">{ggPlaceOf(totals, t.id)}.</span>
                      <span className="gg-team-name">{t.name}</span>
                      <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
                      <b>{totals[t.id] || 0}</b>
                    </div>
                  ))}
                </div>
              );
            })}
          </>
        )}
        {admin && (
          <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte fürs Leaderboard einstellen</button>
        )}
        {settingsOpen && <GgPointsSettings gg={gg} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
      </div>
    );
  }

  // ---------- running Partie ----------
  const totals = ggGameTotals(game);
  const teamsSorted = (game.teams || []).map((t, i) => ({ ...t, color: teamColor(i) }));
  const submitted = new Set(round?.submitted || []);
  const allIn = open && teamsSorted.every(t => (t.members || []).every(u => submitted.has(u)));

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {teamsSorted.map(t => (
          <div key={t.id} className="gg-sb-team" style={{ borderColor: t.color }}>
            <span className="gg-sb-name" style={{ color: t.color }}>{t.name}</span>
            <span className="gg-sb-pts">{totals[t.id] || 0}</span>
            <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
          </div>
        ))}
      </div>

      {open ? (
        <div className="gg-card gg-live">
          <div className="gg-round-no">Runde {rounds.length}</div>
          <div className="gg-category">{round.category}</div>
          {iPlay && (mine && !editing ? (
            <div className="gg-mine">
              <span>Dein Begriff</span>
              <b>{mine.text}</b>
              <button className="gg-link" onClick={() => { setDraft(mine.text); setEditing(true); }}>Ändern</button>
            </div>
          ) : (
            <form className="gg-answer" onSubmit={e => { e.preventDefault(); submit(); }}>
              <input className="ww-input" value={draft} onChange={e => setDraft(e.target.value)} maxLength={60}
                placeholder="Dein Begriff …" autoCapitalize="sentences" autoComplete="off" enterKeyHint="send" />
              <button className="ww-big-cta" type="submit" disabled={!draft.trim() || sending}>
                {sending ? <span className="ww-spinner" /> : <Check size={18} />}<span>{mine ? 'Ändern' : 'Abgeben'}</span>
              </button>
            </form>
          ))}
          {!iPlay && <p className="ww-muted" style={{ margin: 0, fontSize: 13 }}>Du spielst in dieser Partie nicht mit, schau einfach zu.</p>}
          <div className="gg-progress">
            {teamsSorted.map(t => (
              <div key={t.id} className="gg-progress-team">
                <span style={{ color: t.color }}>{t.name}</span>
                {(t.members || []).map(u => (
                  <span key={u} className={`gg-person ${submitted.has(u) ? 'done' : ''}`}>{em(u)} {nm(u)}{submitted.has(u) ? ' ✓' : ''}</span>
                ))}
              </div>
            ))}
          </div>
          {admin && (
            <div className="gg-host-row">
              <button className="ww-big-cta" disabled={busy}
                onClick={() => { if (allIn || confirm('Noch nicht alle haben abgegeben. Trotzdem auflösen?')) act('reveal'); }}>
                <span>{allIn ? 'Auflösen' : `Auflösen (${submitted.size}/${teamsSorted.reduce((n, t) => n + (t.members || []).length, 0)})`}</span>
              </button>
              <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm('Runde abbrechen? Die Antworten werden verworfen.')) act('cancelRound', {}, 'Runde abgebrochen'); }}>Runde abbrechen</button>
            </div>
          )}
        </div>
      ) : (
        <>
          {round && <GgRoundResult round={round} no={rounds.length} teams={teamsSorted} admin={admin} nm={nm} em={em} busy={busy} act={act} />}
          {admin ? (
            <div className="gg-card">
              <div className="gg-card-head"><b>{rounds.length ? 'Nächste Kategorie' : 'Erste Kategorie'}</b></div>
              <div className="gg-cat-row">
                <input className="ww-input" value={cat} onChange={e => setCat(e.target.value)} maxLength={60} placeholder="z. B. Obst" />
                <button className="ww-mini-btn" onClick={rollCat} aria-label="Zufällige Kategorie">🎲</button>
              </div>
              <button className="ww-big-cta" disabled={busy} onClick={startRound}><span>{cat.trim() ? 'Runde starten' : 'Zufällige Kategorie'}</span></button>
              <button className="gg-link" disabled={busy} onClick={() => { if (confirm(!rounds.length ? 'Partie ohne gespielte Runde verwerfen?' : (game.teams || []).length < 2 ? 'Partie beenden?' : 'Partie beenden? Die Teams bekommen ihre Leaderboard-Punkte.')) act('finishGame', {}, rounds.length ? 'Partie beendet 🏁' : 'Partie verworfen'); }}>Partie beenden</button>
            </div>
          ) : (
            <div className="gg-wait"><span className="ww-spinner" /> Warte auf die {rounds.length ? 'nächste' : 'erste'} Kategorie …</div>
          )}
        </>
      )}

      {rounds.length > 1 && (
        <>
          <div className="gg-section">Bisherige Runden</div>
          {rounds.slice(0, -1).reverse().filter(r => r.revealedAt).map((r) => {
            const no = rounds.indexOf(r) + 1;
            return showRound === r.id
              ? <GgRoundResult key={r.id} round={r} no={no} teams={teamsSorted} admin={admin} nm={nm} em={em} busy={busy} act={act} onCollapse={() => setShowRound(null)} />
              : (
                <button key={r.id} className="gg-past" onClick={() => setShowRound(r.id)}>
                  <span className="gg-past-no">{no}</span>
                  <span className="gg-past-cat">{r.category}</span>
                  <span className="gg-past-pts">{teamsSorted.map(t => ggTeamRoundScore(r, t)).join(' : ')}</span>
                  <ChevronRight size={16} />
                </button>
              );
          })}
        </>
      )}
    </div>
  );
}

function GgRoundResult({ round, no, teams, admin, nm, em, busy, act, onCollapse }) {
  const [sel, setSel] = useState({ team: null, keys: [] });
  const toggle = (teamId, key) => setSel(s => {
    if (s.team !== teamId) return { team: teamId, keys: [key] };
    return { team: teamId, keys: s.keys.includes(key) ? s.keys.filter(k => k !== key) : [...s.keys, key] };
  });
  const merges = round.merges || {};
  return (
    <div className="gg-card">
      <div className="gg-card-head" onClick={onCollapse} style={onCollapse ? { cursor: 'pointer' } : undefined}>
        <b>Runde {no}: {round.category}</b>
      </div>
      {teams.map(t => {
        const groups = ggGroups(round, t.members || []);
        const pts = ggTeamRoundScore(round, t);
        const missing = (t.members || []).filter(u => !(round.answers || {})[u]);
        const selGroups = sel.team === t.id ? groups.filter(g => sel.keys.includes(g.key)) : [];
        const selMerged = selGroups.length === 1 && selGroups[0].uids.some(u => merges[u]);
        return (
          <div key={t.id} className="gg-res-team">
            <div className="gg-res-head"><span style={{ color: t.color }}>{t.name}</span><b className={pts ? 'gg-plus' : ''}>+{pts}</b></div>
            <div className="gg-groups">
              {groups.map((g, gi) => {
                const on = sel.team === t.id && sel.keys.includes(g.key);
                const scoring = gi === 0 && g.uids.length >= 2;
                return (
                  <button key={g.key} className={`gg-group ${scoring ? 'win' : ''} ${on ? 'sel' : ''}`} disabled={!admin}
                    onClick={() => admin && toggle(t.id, g.key)}>
                    <span className="gg-group-word">{g.texts.join(' / ')}{g.uids.length > 1 ? <i> ×{g.uids.length}</i> : null}</span>
                    <span className="gg-group-who">{g.uids.map(u => `${em(u)} ${nm(u)}`).join(', ')}</span>
                  </button>
                );
              })}
              {missing.length > 0 && <span className="gg-missing">Keine Antwort: {missing.map(nm).join(', ')}</span>}
            </div>
            {admin && selGroups.length >= 2 && (
              <button className="ww-mini-btn" disabled={busy} onClick={async () => {
                if (await act('merge', { roundId: round.id, uids: selGroups.flatMap(g => g.uids), key: selGroups[0].key }, 'Zählt jetzt als gleich')) setSel({ team: null, keys: [] });
              }}>Als gleich werten</button>
            )}
            {admin && selMerged && (
              <button className="ww-mini-btn" disabled={busy} onClick={async () => {
                if (await act('merge', { roundId: round.id, uids: selGroups[0].uids, key: '' })) setSel({ team: null, keys: [] });
              }}>Wieder trennen</button>
            )}
          </div>
        );
      })}
      {admin && <div className="gg-hint">Tipp: Zwei Antworten antippen, die dasselbe meinen (z. B. „Auto" und „PKW"), dann „Als gleich werten".</div>}
    </div>
  );
}

// Team setup for the team games. Shows a ready split right away (last
// Partie → "Teams auslosen" tool → automatic), the team count is a segmented
// control that always shows the current choice, and players are moved by
// tapping them and then the team they should go to. With 2–3 people the
// default is "Zusammen" (one team, co-op).
function GgTeamSetup({ members, usersById, event, lastGame, busy, onStart, soloHint, maxTeams: maxAllowed = 6 }) {
  const memberIds = members.map(m => m.expand?.user?.id).filter(Boolean);
  const couples = useContext(CouplesContext);
  const [mode, setMode] = useState('mix'); // what happens to couples when dealing
  const label = (i) => `Team ${String.fromCharCode(65 + i)}`;
  const deal = (ids, n, m = mode) => dealTeams(ids, n, couples, m)
    .map((list, i) => ({ id: `t${i + 1}`, name: n === 1 ? 'Wir' : label(i), members: list }));
  const byCouple = () => coupleTeams(memberIds, couples)
    .map((list, i) => ({ id: `t${i + 1}`, name: list.map(u => usersById[u]?.displayName || '?').join(' & ').slice(0, 30), members: list }));
  const maxTeams = Math.max(1, Math.min(maxAllowed, Math.floor(memberIds.length / 2)));
  const initial = () => {
    if (!memberIds.length) return [];
    const keep = (list) => list.map(t => ({ ...t, members: (t.members || []).filter(u => memberIds.includes(u)) })).filter(t => t.members.length);
    if (lastGame?.teams?.length) {
      const t = keep(lastGame.teams);
      if (t.length && t.length <= maxTeams) return t;
    }
    const split = event?.tools?.team_split?.teams;
    if (Array.isArray(split) && split.length && split.length <= maxTeams) {
      const t = keep(split.map((ids, i) => ({ id: `t${i + 1}`, name: label(i), members: ids })));
      if (t.length) return t;
    }
    return deal(memberIds, memberIds.length >= 4 ? 2 : 1);
  };
  const [teams, setTeams] = useState(initial);
  const [picked, setPicked] = useState(null);
  // Members arrive after the first render → build the default split then.
  useEffect(() => { if (!teams.length && memberIds.length) setTeams(initial()); }, [memberIds.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const teamOf = (uid) => teams.findIndex(t => t.members.includes(uid));
  const out = memberIds.filter(u => teamOf(u) < 0);
  const moveTo = (ti) => {
    if (!picked) return;
    setTeams(teams.map((t, i) => ({ ...t, members: t.members.filter(x => x !== picked).concat(i === ti ? [picked] : []) })));
    setPicked(null);
  };
  const setCount = (n, m) => { setTeams(deal(memberIds, n, m)); setPicked(null); };
  const canCouple = couples.length > 0 && byCouple().length >= 2 && byCouple().length <= Math.max(1, Math.min(maxAllowed, memberIds.length));
  const isCouple = canCouple && couples.every(c => teams.some(t => t.members.length <= 3 && c.every(u => t.members.includes(u))))
    && teams.length === byCouple().length;

  const problem = memberIds.length < 2 ? 'Für ein Spiel braucht es mindestens 2 Leute im Event.'
    : teams.find(t => t.members.length === 0) ? `${teams.find(t => t.members.length === 0).name} ist leer.`
    : teams.find(t => t.members.length === 1) ? `${teams.find(t => t.members.length === 1).name} braucht noch mindestens eine Person.`
    : '';

  const person = (uid, color) => (
    <button key={uid} className={`gg-setup-person ${picked === uid ? 'picked' : ''}`} style={{ borderColor: color }}
      onClick={(e) => { e.stopPropagation(); setPicked(p => (p === uid ? null : uid)); }}>
      {usersById[uid]?.emoji || '🍺'} {usersById[uid]?.displayName || '?'}
    </button>
  );

  return (
    <div className="gg-card">
      <div className="gg-card-head"><b>Teams</b>{maxTeams > 1 && !isCouple && <button className="gg-link" onClick={() => setCount(teams.length || 1)}>🎲 Neu mischen</button>}</div>
      <div className="gg-seg">
        {Array.from({ length: maxTeams }, (_, i) => i + 1).map(n => (
          <button key={n} className={teams.length === n && !isCouple ? 'on' : ''} onClick={() => setCount(n)}>
            {n === 1 ? 'Zusammen' : maxTeams + canCouple > 3 ? n : `${n} Teams`}
          </button>
        ))}
        {canCouple && <button className={isCouple ? 'on' : ''} onClick={() => { setTeams(byCouple()); setPicked(null); }}>💞 Pärchen</button>}
      </div>
      {couples.length > 0 && teams.length > 1 && !isCouple && <CoupleModeSeg mode={mode} onChange={(m) => { setMode(m); setCount(teams.length, m); }} />}
      {maxTeams === 1 && memberIds.length >= 2 && (
        <div className="gg-hint">Ihr seid {memberIds.length === 2 ? 'zu zweit' : 'zu dritt'}, also spielt ihr zusammen als ein Team. Für Teams gegeneinander braucht es mindestens 4 Leute.</div>
      )}

      {teams.map((t, i) => {
        const color = ENTRANT_PALETTE[i % ENTRANT_PALETTE.length];
        const target = !!picked && teamOf(picked) !== i;
        return (
          <div key={t.id} className={`gg-setup-team-box ${target ? 'target' : ''}`} style={{ borderColor: color }} onClick={() => target && moveTo(i)}>
            <div className="gg-setup-team-head" style={{ color }}>
              <span>{teams.length === 1 ? 'Spielen mit' : t.name}</span>
              <small>{target ? '↓ hierher' : `${t.members.length} ${t.members.length === 1 ? 'Person' : 'Leute'}`}</small>
            </div>
            <div className="gg-setup-people">
              {t.members.map(uid => person(uid, color))}
              {!t.members.length && <span className="gg-setup-empty">noch niemand</span>}
            </div>
          </div>
        );
      })}
      {(out.length > 0 || (picked && teamOf(picked) >= 0)) && (
        <div className={`gg-setup-team-box out ${picked && teamOf(picked) >= 0 ? 'target' : ''}`} onClick={() => picked && teamOf(picked) >= 0 && moveTo(-1)}>
          <div className="gg-setup-team-head"><span>Setzt aus</span>{picked && teamOf(picked) >= 0 && <small>↓ hierher</small>}</div>
          <div className="gg-setup-people">
            {out.map(uid => person(uid, 'var(--border)'))}
            {!out.length && <span className="gg-setup-empty">niemand</span>}
          </div>
        </div>
      )}

      <div className="gg-hint">
        {picked ? `${usersById[picked]?.displayName || '?'} ausgewählt: tipp auf das Team, in das ${usersById[picked]?.displayName || 'die Person'} soll.`
          : problem ? <span className="gg-setup-problem">⚠️ {problem}</span>
          : teams.length === 1 ? (soloHint || 'Zusammen: Ihr spielt als ein Team und versucht, möglichst oft dasselbe zu schreiben. Gibt keine Leaderboard-Punkte, ideal zu zweit.')
          : 'Zum Umsetzen: erst die Person antippen, dann das Team.'}
      </div>
      <button className="ww-big-cta" disabled={!!problem || !teams.length || busy} onClick={() => onStart(teams.filter(t => t.members.length))}>
        <span>Partie starten</span>
      </button>
    </div>
  );
}

function GgPointsSettings({ gg, onClose, onSave, title = 'Gleich gedacht · Punkte' }) {
  const [pts, setPts] = useState((Array.isArray(gg?.pointsPerPosition) ? gg.pointsPerPosition : [5, 3, 2, 1]).join(', '));
  return (
    <ModuleSettingsDrawer title={title} onClose={onClose}>
      <p className="ww-muted" style={{ fontSize: 14, marginTop: 0 }}>
        Am Ende einer Partie bekommt jeder aus einem Team Leaderboard-Punkte nach dem Platz des Teams. Gleichstand teilt sich den besseren Platz.
      </p>
      <label className="ww-label">PUNKTE FÜR PLATZ 1, 2, 3 …</label>
      <input className="ww-input" value={pts} onChange={e => setPts(e.target.value)} inputMode="numeric" />
      <button className="ww-big-cta" style={{ marginTop: 12 }} onClick={async () => {
        const arr = pts.split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);
        await onSave(arr); onClose();
      }}><Check size={18} /><span>Speichern</span></button>
    </ModuleSettingsDrawer>
  );
}

// ============================================================
// Stichwort — word-clue team game. Fixed board of 25 words with a secret
// key (team / neutral / trap); every team has one clue giver per Partie who
// sees the key, gives one word + a number, the team covers words. A team
// wins when all its words are covered. All writes via /api/sw/action
// (hooks); the key is readable only by the clue givers (sw_secrets).
// ============================================================

// Leaderboard points per finished Partie (team place → pointsPerPosition).
function swPointsBreakdown(userId, sw) {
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

const swRemaining = (game, teamId) =>
  ((game?.counts || {})[teamId] || 0) - Object.values(game?.revealed || {}).filter(o => o === teamId).length;

function swTurnInfo(sw, meId) {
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

function SwBoard({ game, keyMap, colorOf, canGuess, sel, onSel, busy, showAll }) {
  const revealed = game.revealed || {};
  return (
    <div className="sw-board">
      {(game.board || []).map(w => {
        const owner = revealed[w] || (showAll || keyMap ? (keyMap || game.key || {})[w] : null);
        const covered = !!revealed[w];
        const style = owner && owner !== 'neutral' && owner !== 'trap' ? { '--sw-c': colorOf(owner) } : undefined;
        const cls = [
          'sw-tile',
          covered ? 'covered' : '',
          owner ? `own-${owner === 'neutral' || owner === 'trap' ? owner : 'team'}` : '',
          !covered && owner ? 'peek' : '',
          sel === w ? 'sel' : '',
          canGuess && !covered ? 'can' : '',
        ].join(' ');
        return (
          <button key={w} className={cls} style={style} disabled={!canGuess || covered || busy} onClick={() => onSel?.(w)}>
            <span>{w}</span>
            {covered && owner === 'trap' && <i>💥</i>}
          </button>
        );
      })}
    </div>
  );
}

function StichwortView({ me, sw, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';

  const { games, game, turn, team, iTip, iGuess } = swTurnInfo(sw, me.id);
  const finished = games.filter(g => g.finishedAt);
  const lastGame = games[games.length - 1];
  const colorFor = (g) => (id) => {
    const i = (g?.teams || []).findIndex(t => t.id === id);
    return ENTRANT_PALETTE[(i < 0 ? 0 : i) % ENTRANT_PALETTE.length];
  };
  const teamColor = colorFor(game);
  const teamName = (g, id) => (g?.teams || []).find(t => t.id === id)?.name || '';

  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      const r = await swAction(event.id, action, args);
      if (okMsg) toast(okMsg);
      onRefresh?.();
      return r || true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      return false;
    } finally { setBusy(false); }
  };

  // Clue givers see the key of the running Partie all the time.
  const myTeam = game ? (game.teams || []).find(t => (t.members || []).includes(me.id)) : null;
  const iAmTipper = !!myTeam && myTeam.tipper === me.id;
  const [keyMap, setKeyMap] = useState(null);
  useEffect(() => {
    setKeyMap(null);
    if (!game || game.v !== 2 || !iAmTipper) return;
    let alive = true;
    getMySwSecret(game.id).then(r => { if (alive && r?.key) setKeyMap(r.key); });
    return () => { alive = false; };
  }, [game?.id, iAmTipper]);

  const [clue, setClue] = useState('');
  const [num, setNum] = useState(2);
  const [sel, setSel] = useState(null);
  useEffect(() => { setSel(null); setClue(''); setNum(2); }, [turn?.id]);
  useEffect(() => { setSel(null); }, [turn?.guesses?.length]);

  const [limit, setLimit] = useState(8);
  const [local, setLocal] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showTurns, setShowTurns] = useState(false);
  const [showBoard, setShowBoard] = useState(null);

  const resultLine = (g) => {
    const r = g.result;
    if (!r) return null;
    if ((g.teams || []).length === 1) {
      return r.won ? `🎉 Geschafft in ${r.turns} ${r.turns === 1 ? 'Zug' : 'Zügen'}`
        : r.reason === 'trap' ? '💥 In die Falle getappt' : r.reason === 'limit' ? '⌛ Zuglimit erreicht' : 'Abgebrochen';
    }
    if (r.winner) return `🏆 ${teamName(g, r.winner)} gewinnt${r.reason === 'trap' ? ' (die anderen sind in die Falle getappt)' : ''}`;
    return 'Vom Host beendet';
  };

  // ---------- setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        <div className="gg-rules">
          <b>So geht's</b>
          <span>25 Wörter liegen aus. Jedes Team hat eigene Wörter, dazu gibt es neutrale Wörter und eine <b>Falle</b>. Nur die Tippgeber sehen, was wem gehört. Der Tippgeber gibt <b>ein Wort plus eine Zahl</b> als Hinweis, sein Team tippt bis zu Zahl+1 Wörter an. Eigenes Wort: abgedeckt, weiter. Fremdes oder neutrales Wort: Zug vorbei. Falle: sofort verloren. Wer zuerst alle eigenen Wörter abgedeckt hat, gewinnt.</span>
        </div>
        {admin ? (
          <>
            <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy} maxTeams={4}
              soloHint={`Zusammen: Einer gibt die Hinweise, ${members.length === 2 ? 'der andere rät' : 'die anderen raten'}. 9 Wörter finden, 2 Fallen meiden, ${limit} Züge Zeit. Gibt keine Leaderboard-Punkte, ideal zu zweit.`}
              onStart={(teams) => {
                if (teams.length > 4) { toast('Höchstens 4 Teams'); return; }
                act('startGame', { teams, turnsPerTeam: limit, local }, 'Partie gestartet 🗝️');
              }} />
            <div className="gg-card">
              <div className="gg-card-head"><b>Wie spielt ihr?</b></div>
              <div className="sw-mode">
                <button className={local ? 'on' : ''} onClick={() => setLocal(true)}>
                  <b>🗣️ Vor Ort</b><span>Alle in einem Raum. Hinweise werden laut gesagt, die App deckt nur die Wörter ab.</span>
                </button>
                <button className={!local ? 'on' : ''} onClick={() => setLocal(false)}>
                  <b>📱 Übers Handy</b><span>Hinweis und Zahl werden eingetippt, jeder rät auf seinem Handy. Klappt auch verteilt.</span>
                </button>
              </div>
            </div>
            <div className="gg-card">
              <div className="gg-card-head"><b>Zuglimit, wenn ihr zusammen spielt</b></div>
              <div className="gg-team-btns">
                {[5, 6, 7, 8, 10, 12].map(n => (
                  <button key={n} className={`ww-mini-btn ${limit === n ? 'green' : ''}`} onClick={() => setLimit(n)}>{n} Züge</button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🗝️</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {finished.length > 0 && (
          <>
            <div className="gg-section">Gespielte Partien</div>
            {finished.slice().reverse().map(g => {
              const gi = games.indexOf(g);
              const v2 = !!g.result;
              const places = g.result?.places || {};
              const ranked = (g.teams || []).slice().sort((a, b) => v2
                ? (places[a.id] || 9) - (places[b.id] || 9)
                : ((g.scores || {})[b.id] || 0) - ((g.scores || {})[a.id] || 0));
              const col = colorFor(g);
              return (
                <div key={g.id} className="gg-card">
                  <div className="gg-card-head">
                    <b>Partie {gi + 1}</b>
                    <span>{(g.turns || []).length} Züge</span>
                    {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${gi + 1} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
                  </div>
                  {v2 && <div className="gg-hint" style={{ color: 'var(--text)' }}>{resultLine(g)}</div>}
                  {ranked.length > 1 && ranked.map(t => (
                    <div key={t.id} className="gg-score-row">
                      <span className="gg-place">{v2 ? places[t.id] : ''}.</span>
                      <span className="gg-team-name" style={{ color: col(t.id) }}>{t.name}</span>
                      <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
                      <b>{v2 ? ((g.out || []).includes(t.id) ? '💥' : `noch ${swRemaining(g, t.id)}`) : (g.scores || {})[t.id] || 0}</b>
                    </div>
                  ))}
                  {v2 && g.key && (showBoard === g.id
                    ? <><SwBoard game={g} colorOf={col} showAll /><button className="gg-link" onClick={() => setShowBoard(null)}>Brett ausblenden</button></>
                    : <button className="gg-link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowBoard(g.id)}>Aufgedecktes Brett zeigen</button>)}
                </div>
              );
            })}
          </>
        )}
        {admin && <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte fürs Leaderboard einstellen</button>}
        {settingsOpen && <GgPointsSettings title="BoizNames · Punkte" gg={sw} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
      </div>
    );
  }

  // ---------- Partie from the first version ----------
  if (game.v !== 2) {
    return (
      <div className="gg">
        <div className="ab-empty"><div className="ab-empty-emoji">🗝️</div><h3>Alte Partie</h3><p>Diese Partie stammt noch aus der ersten Version mit wechselndem Brett.{admin ? ' Beende sie und starte eine neue.' : ' Der Host muss sie beenden.'}</p></div>
        {admin && <button className="ww-big-cta" disabled={busy} onClick={() => act('finishGame', {}, 'Partie beendet')}><span>Alte Partie beenden</span></button>}
      </div>
    );
  }

  // ---------- running ----------
  const coop = (game.teams || []).length === 1;
  const turns = game.turns || [];
  const ended = turns.filter(t => t.endedAt);
  const lastEnded = ended[ended.length - 1];
  const left = team ? swRemaining(game, team.id) : 0;
  const isTipperAny = (game.teams || []).some(t => t.tipper === me.id);
  const inGame = (game.teams || []).some(t => (t.members || []).includes(me.id));
  const canGuess = game.local ? !!turn && ((inGame && !isTipperAny) || admin) : iGuess && !!turn?.clue;
  const maxN = Math.min(9, Math.max(1, left));
  const ownerLabel = (o) => o === 'neutral' ? 'neutral' : o === 'trap' ? 'Falle' : teamName(game, o);
  // Wording: zu zweit there is one guesser ("du"), otherwise "ihr". In co-op
  // the team has no real name ("Wir"), so no "Wir ist dran".
  const soloGuess = !!team && (team.members || []).length === 2;
  const tipsLeft = turn?.clue ? turn.clue.n + 1 - turn.guesses.length : 0;
  const stopMsg = coop ? 'Nächster Zug' : 'Nächstes Team ist dran';

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {(game.teams || []).map(t => (
          <div key={t.id} className={`gg-sb-team ${turn?.team === t.id ? 'sw-active' : ''} ${(game.out || []).includes(t.id) ? 'sw-out' : ''}`} style={{ borderColor: teamColor(t.id) }}>
            <span className="gg-sb-name" style={{ color: teamColor(t.id) }}>{coop ? `👥 Zusammen · Zug ${turns.length} von ${game.turnLimit}` : `${t.name}${turn?.team === t.id ? ' · am Zug' : ''}`}</span>
            <span className="gg-sb-pts">{(game.out || []).includes(t.id) ? '💥' : swRemaining(game, t.id)}<small> {coop ? 'Wörter noch zu finden' : 'übrig'}</small></span>
            <span className="sw-tipper">🗝️ {nm(t.tipper)}{coop ? ' gibt die Hinweise' : ''}</span>
          </div>
        ))}
      </div>

      {lastEnded && (
        <div className="sw-last">
          <span className="sw-last-head">Letzter Zug{coop ? '' : ` · ${teamName(game, lastEnded.team)}`}</span>
          <span>
            {lastEnded.clue ? <>„{lastEnded.clue.word}" · {lastEnded.clue.n}</> : game.local ? (lastEnded.guesses || []).length ? '' : 'ausgesetzt' : 'übersprungen'}
            {lastEnded.clue && (lastEnded.guesses || []).length > 0 && ' → '}
            {(lastEnded.guesses || []).map(g => (
              <i key={g.w} className={`sw-res ${g.res === lastEnded.team ? 'ok' : g.res === 'trap' ? 'trap' : 'bad'}`}>{g.w}{g.res !== lastEnded.team ? ` (${ownerLabel(g.res)})` : ''}</i>
            ))}
          </span>
        </div>
      )}

      {turn && (
        <div className="gg-card gg-live">
          <div className="gg-round-no">{coop ? '' : `${team?.name} · `}Hinweis von {em(turn.tipper)} {nm(turn.tipper)}</div>
          {game.local ? (
            <>
              <div className="gg-category" style={{ fontSize: 22 }}>
                {turn.tipper === me.id ? 'Du gibst den Hinweis'
                  : coop ? (canGuess ? (soloGuess ? 'Du rätst' : 'Ihr ratet') : `${nm(turn.tipper)} gibt den Hinweis`)
                  : myTeam?.id === turn.team ? 'Ihr seid dran' : `${team?.name} ist dran`}
              </div>
              <div className="gg-hint">
                {turn.tipper === me.id
                  ? `Sag deinen Hinweis laut: ein Wort und eine Zahl. Noch ${left} zu finden.`
                  : iAmTipper ? 'Das andere Team ist dran. Pokerface 😶'
                  : canGuess ? (coop
                    ? `${nm(turn.tipper)} sagt den Hinweis laut. ${soloGuess ? 'Deck die Wörter auf, die du meinst' : 'Deckt die Wörter auf, die ihr meint'} (bis Zahl+1).`
                    : `${nm(turn.tipper)} sagt den Hinweis laut. Deckt die Wörter auf, die ${myTeam?.id === turn.team ? 'ihr nennt' : `${team?.name} nennt`} (bis Zahl+1).`)
                  : `${nm(turn.tipper)} sagt den Hinweis laut.`}
              </div>
            </>
          ) : !turn.clue ? (
            iTip ? (
              <form className="gg-answer" onSubmit={e => { e.preventDefault(); if (clue.trim()) act('clue', { word: clue.trim(), n: Math.min(num, maxN) }); }}>
                <div className="gg-hint">{coop ? 'Eure' : 'Deine'} Wörter sind farbig umrandet, rot ist {coop ? 'eine' : 'die'} Falle. Noch {left} zu finden.</div>
                <input className="ww-input" value={clue} onChange={e => setClue(e.target.value.replace(/\s/g, ''))} maxLength={30}
                  placeholder="Ein Wort als Hinweis" autoCapitalize="sentences" autoComplete="off" />
                <div className="sw-num">
                  <span>Wie viele?</span>
                  {Array.from({ length: maxN }, (_, i) => i + 1).map(n => <button type="button" key={n} className={Math.min(num, maxN) === n ? 'on' : ''} onClick={() => setNum(n)}>{n}</button>)}
                </div>
                <button className="ww-big-cta" type="submit" disabled={!clue.trim() || busy}><span>Hinweis geben</span></button>
              </form>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.tipper)} überlegt sich einen Hinweis …</div>
            )
          ) : (
            <>
              <div className="gg-category">„{turn.clue.word}" · {turn.clue.n}</div>
              <div className="gg-hint">
                {iGuess ? `Noch ${tipsLeft} ${tipsLeft === 1 ? 'Wort' : 'Wörter'} aufdecken möglich. Wort antippen, dann bestätigen.`
                  : iTip ? (coop && soloGuess ? `${nm((team.members || []).find(u => u !== me.id))} rät, du darfst nichts sagen 🤐` : 'Dein Team rät, du darfst nichts sagen 🤐')
                  : `${coop ? (team.members || []).filter(u => u !== turn.tipper).map(nm).join(' & ') : team?.name} ${coop && !soloGuess ? 'raten' : 'rät'} · ${turn.guesses.length} von bis zu ${turn.clue.n + 1} aufgedeckt.`}
              </div>
            </>
          )}
        </div>
      )}

      <SwBoard game={game} keyMap={iAmTipper ? keyMap : null} colorOf={teamColor} canGuess={canGuess} sel={sel}
        onSel={(w) => setSel(s => (s === w ? null : w))} busy={busy} />
      {canGuess && sel && (
        <div className="sw-confirm">
          <button className="ww-big-cta" disabled={busy} onClick={async () => {
            const r = await act('guess', { word: sel, turnId: turn.id });
            if (!r?.res) return;
            if (r.res === team.id) toast(game.local && !coop ? `✅ Gehört ${team.name}!` : '✅ Treffer!');
            else if (r.res === 'trap') toast('💥 Falle!');
            else if (r.res === 'neutral') toast(coop ? '😐 Neutral, nächster Zug' : '😐 Neutral, Zug vorbei');
            else toast(`❌ Gehört ${teamName(game, r.res)}, Zug vorbei`);
          }}><span>„{sel}" aufdecken</span></button>
          <button className="gg-link" onClick={() => setSel(null)}>Abbrechen</button>
        </div>
      )}
      {/* Done guessing: always in the same place under the board. Übers Handy
          the rules want at least one word first. */}
      {canGuess && !sel && (game.local || turn.guesses.length > 0) && (
        <button className="ww-big-cta wz-fail sw-done" disabled={busy} onClick={() => act('stop', { turnId: turn.id }, stopMsg)}>
          <span>✋ Fertig mit Raten</span>
        </button>
      )}
      {canGuess && !sel && !game.local && !turn.guesses.length && (
        <div className="gg-hint" style={{ textAlign: 'center' }}>Deck mindestens ein Wort auf, danach kannst du jederzeit aufhören.</div>
      )}

      {admin && (
        <div className="gg-host-row">
          {turn && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Diesen Zug überspringen?')) act('skip', {}, 'Zug übersprungen'); }}>Zug überspringen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm(coop ? 'Partie beenden?' : 'Partie jetzt beenden? Platzierung nach übrigen Wörtern, das gibt Leaderboard-Punkte.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {ended.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowTurns(v => !v)}>Bisherige Züge ({ended.length}) {showTurns ? '▴' : '▾'}</button>
          {showTurns && ended.slice().reverse().map(t => (
            <div key={t.id} className="gg-past sw-past">
              <span className="gg-past-no" style={{ color: teamColor(t.team) }}>{turns.indexOf(t) + 1}</span>
              <span className="gg-past-cat">{t.clue ? `„${t.clue.word}" · ${t.clue.n}` : game.local ? (coop ? `${(t.guesses || []).filter(g => g.res === t.team).length} gefunden` : (game.teams || []).find(x => x.id === t.team)?.name) : 'übersprungen'}<small>{(t.guesses || []).map(g => `${g.res === t.team ? '✓' : g.res === 'trap' ? '💥' : '✗'} ${g.w}`).join('  ')}</small></span>
              <span className="gg-past-pts">{(t.guesses || []).filter(g => g.res === t.team).length}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ============================================================
// Wortzirkus — party game for one room: each turn one player explains
// (5 forbidden words), draws (live on every phone) or mimes a term against
// the clock. All writes via /api/wz/action (hooks); the term is only
// readable by the performer (and the other teams in explain turns, who
// watch the forbidden words); drawings stream through wz_strokes.
// ============================================================

const WZ_MODE = {
  explain: { icon: '🗣️', label: 'Erklären', you: 'Du erklärst', rule: 'Erklär die Begriffe, ohne sie oder eines der Tabuwörter zu sagen. Die anderen Teams passen auf.', coopRule: 'Erklär die Begriffe, ohne sie oder eines der Tabuwörter zu sagen. Rutscht dir eins raus: überspringen.' },
  draw: { icon: '✏️', label: 'Zeichnen', you: 'Du zeichnest', rule: 'Zeichne auf deinem Handy, alle sehen live mit. Keine Buchstaben oder Zahlen, nicht sprechen.' },
  mime: { icon: '🎭', label: 'Pantomime', you: 'Du machst es vor', rule: 'Nur Gesten und Bewegung: kein Wort, kein Geräusch, nicht auf Dinge zeigen.' },
};
const WZ_LVL = { 1: 'Leicht', 2: 'Mittel', 3: 'Schwer' };
const WZ_SKIPS = 3; // skips per turn, see wz_lib.js
const wzPts = (n) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
// Key of the current term (cards + drawing), see wz_lib.js.
const wzCardKey = (turn) => (turn?.n ? `${turn.id}.${turn.n}` : turn?.id || '');

// The terms of one turn: ✓ guessed, ✗ skipped / not made, 🚨 Tabu.
function WzTally({ cards, game, open }) {
  if (!cards?.length) return null;
  return (
    <div className="wz-tally">
      {cards.map((c, i) => (
        <i key={i} className={`sw-res ${c.res === 'ok' ? 'ok' : c.res === 'tabu' ? 'trap' : 'bad'}`}>
          {c.res === 'ok' ? '✓' : c.res === 'tabu' ? '🚨' : '✗'} {c.w}
          {c.res === 'ok' && open && c.team ? ` (${((game?.teams || []).find(t => t.id === c.team) || {}).name || ''})` : ''}
        </i>
      ))}
    </div>
  );
}
const WZ_COLORS = ['#1f2937', '#ef4444', '#3b82f6', '#22c55e', '#eab308', '#f97316', '#a855f7', '#8b5a2b'];
const WZ_WIDTHS = [4, 9, 20];
const WZ_RATIO = 1; // canvas height = width × ratio; coordinates in 1/1000 of the width

function wzTurnInfo(wz) {
  const games = Array.isArray(wz?.games) ? wz.games : [];
  const g = games[games.length - 1];
  const game = g && !g.finishedAt ? g : null;
  const last = game?.turns?.[game.turns.length - 1];
  const turn = last && !last.endedAt ? last : null;
  const team = turn ? (game.teams || []).find(t => t.id === turn.team) : null;
  return { games, game, turn, team };
}

// Leaderboard points per finished Partie (team place → pointsPerPosition).
function wzPointsBreakdown(userId, wz) {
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

// Chunks (sorted by seq) → strokes. k:'s' adds points to stroke sid,
// k:'u' removes a stroke, k:'x' clears the board.
function wzBuild(recs) {
  const sorted = recs.slice().sort((a, b) => a.seq - b.seq);
  let order = [];
  const map = {};
  for (const r of sorted) {
    const d = r.data || {};
    if (d.k === 'x') { order = []; continue; }
    if (d.k === 'u') { order = order.filter(id => id !== d.sid); continue; }
    if (d.k === 's' && Array.isArray(d.p)) {
      let st = map[d.sid];
      if (!st) { st = map[d.sid] = { c: d.c, w: d.w, p: [] }; order.push(d.sid); }
      for (const v of d.p) st.p.push(v);
    }
  }
  return order.map(id => map[id]);
}

// Drawing surface. editable = the drawing player (sends chunks), otherwise a
// live view that follows the realtime stream.
function WzDrawBoard({ eventId, turnId, editable, toast }) {
  const canvasRef = useRef(null);
  const recs = useRef([]);
  const seen = useRef(new Set());
  const pending = useRef(null);
  const seq = useRef(0);
  const raf = useRef(0);
  const timer = useRef(null);
  const failed = useRef(false);
  const [color, setColor] = useState(WZ_COLORS[0]);
  const [width, setWidth] = useState(WZ_WIDTHS[1]);
  const [eraser, setEraser] = useState(false);

  const draw = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const cv = canvasRef.current;
      if (!cv) return;
      const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const k = W / 1000;
      const list = pending.current?.p.length ? recs.current.concat([{ seq: Number.MAX_SAFE_INTEGER, data: pending.current }]) : recs.current;
      for (const st of wzBuild(list)) {
        const p = st.p;
        if (p.length < 2) continue;
        ctx.strokeStyle = st.c;
        ctx.fillStyle = st.c;
        ctx.lineWidth = st.w * k;
        if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, (st.w * k) / 2, 0, Math.PI * 2); ctx.fill(); continue; }
        ctx.beginPath();
        ctx.moveTo(p[0] * k, p[1] * k);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * k, p[i + 1] * k);
        ctx.stroke();
      }
    });
  }, []);

  const add = useCallback((r) => {
    if (seen.current.has(r.seq)) return;
    seen.current.add(r.seq);
    recs.current.push({ seq: r.seq, data: r.data });
    if (r.seq >= seq.current) seq.current = r.seq + 1;
    draw();
  }, [draw]);

  useEffect(() => {
    recs.current = []; seen.current = new Set(); seq.current = 0; pending.current = null;
    draw();
    let alive = true, unsub = null;
    getWzStrokes(turnId).then(list => { if (alive) list.forEach(add); });
    if (!editable) subscribeWzStrokes(turnId, add).then(fn => { if (alive) unsub = fn; else fn?.(); });
    const cv = canvasRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    if (ro && cv) ro.observe(cv);
    return () => { alive = false; unsub?.(); ro?.disconnect(); clearInterval(timer.current); };
  }, [turnId, editable, add, draw]);

  const send = (data) => {
    const r = { seq: seq.current++, data };
    seen.current.add(r.seq);
    recs.current.push(r);
    addWzStroke(eventId, turnId, r.seq, data).catch(e => {
      if (!failed.current) { failed.current = true; toast?.(`⚠️ Zeichnung wird nicht übertragen: ${e.message || 'Fehler'}`); }
    });
    draw();
  };
  const flush = () => {
    const pd = pending.current;
    if (!pd || !pd.p.length) return;
    const chunk = { k: 's', sid: pd.sid, c: pd.c, w: pd.w, p: pd.p };
    pending.current = { ...pd, p: [] };
    send(chunk);
  };
  const pos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const k = 1000 / rect.width;
    return [Math.round((e.clientX - rect.left) * k), Math.round((e.clientY - rect.top) * k)];
  };
  const down = (e) => {
    if (!editable) return;
    e.preventDefault();
    try { canvasRef.current.setPointerCapture(e.pointerId); } catch (_) {}
    pending.current = { sid: Math.random().toString(36).slice(2, 9), c: eraser ? '#ffffff' : color, w: eraser ? 40 : width, p: pos(e) };
    clearInterval(timer.current);
    timer.current = setInterval(flush, 90);
    draw();
  };
  const move = (e) => {
    const pd = pending.current;
    if (!editable || !pd) return;
    const evs = e.nativeEvent.getCoalescedEvents ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    for (const ev of (evs.length ? evs : [e.nativeEvent])) {
      const [x, y] = pos(ev);
      const n = pd.p.length;
      if (n >= 2 && Math.abs(pd.p[n - 2] - x) + Math.abs(pd.p[n - 1] - y) < 3) continue;
      pd.p.push(x, y);
    }
    draw();
  };
  const up = () => {
    if (!pending.current) return;
    clearInterval(timer.current);
    flush();
    pending.current = null;
  };
  const undo = () => {
    const sorted = recs.current.slice().sort((a, b) => a.seq - b.seq);
    const alive = new Set();
    let order = [];
    for (const r of sorted) {
      const d = r.data;
      if (d.k === 'x') order = [];
      else if (d.k === 'u') order = order.filter(id => id !== d.sid);
      else if (d.k === 's' && !alive.has(d.sid)) { alive.add(d.sid); order.push(d.sid); }
    }
    const last = order[order.length - 1];
    if (last) send({ k: 'u', sid: last });
  };

  return (
    // data-noswipe: a stroke from left to right must not swipe the page back.
    <div className="wz-board" data-noswipe>
      <canvas ref={canvasRef} style={{ aspectRatio: `1 / ${WZ_RATIO}` }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
      {editable && (
        <div className="wz-tools">
          <div className="wz-colors">
            {WZ_COLORS.map(c => (
              <button key={c} className={!eraser && color === c ? 'on' : ''} style={{ background: c }} onClick={() => { setColor(c); setEraser(false); }} aria-label="Farbe" />
            ))}
          </div>
          <div className="wz-tool-row">
            {WZ_WIDTHS.map(w => (
              <button key={w} className={`wz-width ${!eraser && width === w ? 'on' : ''}`} onClick={() => { setWidth(w); setEraser(false); }} aria-label="Strichstärke">
                <i style={{ width: 4 + w * 0.8, height: 4 + w * 0.8, background: eraser || color === WZ_COLORS[0] ? '#e5e7eb' : color }} />
              </button>
            ))}
            <button className={`wz-tool ${eraser ? 'on' : ''}`} onClick={() => setEraser(v => !v)}>🧽</button>
            <button className="wz-tool" onClick={undo}>↶</button>
            <button className="wz-tool" onClick={() => { if (confirm('Alles löschen?')) send({ k: 'x' }); }}>🗑️</button>
          </div>
        </div>
      )}
    </div>
  );
}

function useWzClock(turn, seconds) {
  const [now, setNow] = useState(Date.now());
  const running = turn?.phase === 'run' && !!turn.goAt;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running, turn?.id]);
  if (!running) return null;
  return Math.max(0, Math.ceil((Date.parse(turn.goAt) + seconds * 1000 - now) / 1000));
}

function WzCard({ card, mode, compact }) {
  if (!card) return <div className="gg-wait"><span className="ww-spinner" /> Karte wird geladen …</div>;
  const tabu = Array.isArray(card.tabu) ? card.tabu : [];
  return (
    <div className={`wz-card ${compact ? 'compact' : ''}`}>
      <div className="wz-card-word">{card.word}</div>
      {mode === 'explain' && tabu.length > 0 && (
        <div className="wz-card-tabu">
          <span>Tabu</span>
          {tabu.map(w => <b key={w}>{w}</b>)}
        </div>
      )}
    </div>
  );
}

function WortzirkusView({ me, wz, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';

  const { games, game, turn, team } = wzTurnInfo(wz);
  const finished = games.filter(g => g.finishedAt);
  const lastGame = games[games.length - 1];
  const colorFor = (g) => (id) => {
    const i = (g?.teams || []).findIndex(t => t.id === id);
    return ENTRANT_PALETTE[(i < 0 ? 0 : i) % ENTRANT_PALETTE.length];
  };
  const teamColor = colorFor(game);
  const teamName = (g, id) => (g?.teams || []).find(t => t.id === id)?.name || '';

  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      const r = await wzAction(event.id, action, args);
      if (okMsg) toast(okMsg);
      onRefresh?.();
      return r || true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      return false;
    } finally { setBusy(false); }
  };

  // The current term (only arrives for whoever may see it). The performer
  // gets the next one straight from the action's answer, no extra fetch.
  const [cardState, setCardState] = useState({ key: '', card: null });
  const cardKey = turn?.phase === 'run' ? wzCardKey(turn) : '';
  useEffect(() => {
    if (!cardKey || cardState.key === cardKey) return;
    let alive = true;
    getMyWzCard(cardKey).then(r => { if (alive && r) setCardState({ key: cardKey, card: r }); });
    return () => { alive = false; };
  }, [cardKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = cardKey && cardState.key === cardKey ? cardState.card : null;
  const takeCard = (r) => { if (r?.card?.key) setCardState({ key: r.card.key, card: r.card }); return r; };

  const left = useWzClock(turn, game?.seconds || 60);
  const iPerform = !!turn && turn.performer === me.id;
  const myTeam = game ? (game.teams || []).find(t => (t.members || []).includes(me.id)) : null;
  const opponent = !!turn && !!myTeam && myTeam.id !== turn.team;
  const timeUp = left === 0;
  const buzzed = useRef('');
  useEffect(() => {
    if (timeUp && iPerform && buzzed.current !== turn.id) { buzzed.current = turn.id; try { navigator.vibrate?.([250, 120, 250]); } catch (_) {} }
  }, [timeUp, iPerform, turn?.id]);

  // setup state
  const [modes, setModes] = useState(['explain', 'draw', 'mime']);
  const [seconds, setSeconds] = useState(60);
  const [target, setTarget] = useState(30);
  const [open, setOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showTurns, setShowTurns] = useState(false);
  const [showLastDrawing, setShowLastDrawing] = useState(false);
  useEffect(() => { setShowLastDrawing(false); }, [turn?.id]);

  // ---------- setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        <div className="gg-rules">
          <b>So geht's</b>
          <span>Reihum ist einer dran und bringt seinem Team in der Zeit so viele Begriffe wie möglich rüber: <b>🗣️ erklären</b> (ohne die 5 Tabuwörter), <b>✏️ zeichnen</b> (alle sehen live auf ihren Handys mit) oder <b>🎭 vormachen</b>. Vorher wählt er die Schwierigkeit: jeder erratene Begriff bringt 1, 2 oder 3 Punkte. Zu schwer? 3× pro Zug darf er überspringen, das kostet nichts. Wer zuerst das Ziel erreicht, gewinnt.</span>
        </div>
        {admin ? (
          <>
            <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy}
              soloHint="Zusammen: Ihr spielt gemeinsam und sammelt Punkte, z. B. zu zweit. Gibt keine Leaderboard-Punkte."
              onStart={(teams) => {
                if (!modes.length) { toast('Mindestens eine Spielart wählen'); return; }
                act('startGame', { teams, modes, seconds, target, open }, 'Partie gestartet 🎪');
              }} />
            <div className="gg-card">
              <div className="gg-card-head"><b>Spielarten</b></div>
              <div className="wz-modes">
                {Object.entries(WZ_MODE).map(([id, m]) => (
                  <button key={id} className={modes.includes(id) ? 'on' : ''} onClick={() => setModes(ms => ms.includes(id) ? ms.filter(x => x !== id) : [...ms, id])}>
                    <span>{m.icon}</span>{m.label}
                  </button>
                ))}
              </div>
              <div className="gg-card-head"><b>Zeit pro Zug</b></div>
              <div className="gg-team-btns">
                {[45, 60, 90, 120].map(n => <button key={n} className={`ww-mini-btn ${seconds === n ? 'green' : ''}`} onClick={() => setSeconds(n)}>{n} s</button>)}
              </div>
              <div className="gg-card-head"><b>Gewonnen bei</b></div>
              <div className="gg-team-btns">
                {[20, 30, 50, 80, 0].map(n => <button key={n} className={`ww-mini-btn ${target === n ? 'green' : ''}`} onClick={() => setTarget(n)}>{n ? `${n} Punkten` : 'offen'}</button>)}
              </div>
              <button className={`wz-switch ${open ? 'on' : ''}`} onClick={() => setOpen(v => !v)}>
                <i />
                <span><b>⚡ Offene Runden</b><small>Ab und zu raten alle Teams mit, wer's zuerst hat, kriegt die Punkte.</small></span>
              </button>
            </div>
          </>
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🎪</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {finished.length > 0 && (
          <>
            <div className="gg-section">Gespielte Partien</div>
            {finished.slice().reverse().map(g => {
              const gi = games.indexOf(g);
              const col = colorFor(g);
              const ranked = (g.teams || []).slice().sort((a, b) => ((g.scores || {})[b.id] || 0) - ((g.scores || {})[a.id] || 0));
              return (
                <div key={g.id} className="gg-card">
                  <div className="gg-card-head">
                    <b>Partie {gi + 1}</b>
                    <span>{(() => { const n = (g.turns || []).filter(t => t.endedAt).length; return `${n} ${n === 1 ? 'Zug' : 'Züge'}`; })()}</span>
                    {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${gi + 1} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
                  </div>
                  {g.result?.winner && <div className="gg-hint" style={{ color: 'var(--text)' }}>🏆 {teamName(g, g.result.winner)} gewinnt</div>}
                  {ranked.map(t => (
                    <div key={t.id} className="gg-score-row">
                      <span className="gg-place">{ranked.length > 1 ? `${g.result?.places?.[t.id] || ''}.` : ''}</span>
                      <span className="gg-team-name" style={{ color: col(t.id) }}>{t.name}</span>
                      <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
                      <b>{(g.scores || {})[t.id] || 0}</b>
                    </div>
                  ))}
                </div>
              );
            })}
          </>
        )}
        {admin && <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte fürs Leaderboard einstellen</button>}
        {settingsOpen && <GgPointsSettings title="BoizTivity · Punkte" gg={wz} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
      </div>
    );
  }

  // ---------- running ----------
  const turns = game.turns || [];
  const ended = turns.filter(t => t.endedAt);
  const lastEnded = ended[ended.length - 1];
  const mode = turn ? WZ_MODE[turn.mode] : null;
  const coop = (game.teams || []).length === 1;
  const rule = mode ? (coop && mode.coopRule) || mode.rule : '';
  const guessers = team ? (team.members || []).filter(u => u !== turn.performer).length : 0;
  const okOf = (t) => (t.cards || []).filter(c => c.res === 'ok').length;
  // Turns from before multi-term play have one word + result.
  const resultText = (t) => t.cards ? `${okOf(t)} erraten${t.pts ? ` · +${t.pts}` : ''}`
    : t.result === 'ok' ? `✓ +${t.pts}${t.open && t.winner ? ` für ${teamName(game, t.winner)}` : ''}`
    : t.result === 'tabu' ? '🚨 Tabu' : t.result === 'skip' ? 'übersprungen' : '✗ nicht erraten';
  const skipsLeft = turn ? WZ_SKIPS - (turn.cards || []).filter(c => c.res === 'skip').length : 0;
  const skipLabel = skipsLeft > 0 ? `Überspringen (${skipsLeft})` : 'Kein Überspringen mehr';
  const resolve = (args) => act('card', { turnId: turn.id, n: turn.n, last: timeUp, ...args }).then(takeCard);
  // Guessed / skipped → next term. When the time is up: did the last term
  // still make it? Either answer ends the turn.
  const cardButtons = () => turn.open ? (
    <div className="wz-open-pick">
      <span>{timeUp ? 'Zeit um! Hat noch jemand den letzten Begriff erraten?' : 'Wer hat\'s erraten?'}</span>
      {(game.teams || []).map(t => (
        <button key={t.id} className="ww-big-cta" style={{ background: teamColor(t.id) }} disabled={busy}
          onClick={() => resolve({ ok: true, team: t.id })}><span>{t.name} +{turn.lvl}</span></button>
      ))}
      <button className="ww-big-cta wz-fail" disabled={busy || (!timeUp && skipsLeft <= 0)} onClick={() => resolve({ ok: false })}><span>{timeUp ? 'Keiner, Zug beenden' : skipLabel}</span></button>
    </div>
  ) : (
    <>
      {timeUp && <div className="gg-hint" style={{ textAlign: 'center' }}>Hat's beim letzten Begriff noch geklappt?</div>}
      <div className="wz-resolve">
        <button className="ww-big-cta wz-ok" disabled={busy} onClick={() => resolve({ ok: true })}><span>✓ {timeUp ? 'Ja' : 'Erraten'} +{turn.lvl}</span></button>
        <button className="ww-big-cta wz-fail" disabled={busy || (!timeUp && skipsLeft <= 0)} onClick={() => resolve({ ok: false })}><span>{timeUp ? '✗ Nein' : skipLabel}</span></button>
      </div>
    </>
  );

  // While drawing, the drawing player gets the whole screen for the canvas.
  const focus = iPerform && turn?.phase === 'run' && turn.mode === 'draw';

  return (
    <div className="gg">
      {!focus && <div className="gg-scoreboard">
        {(game.teams || []).map(t => (
          <div key={t.id} className={`gg-sb-team ${turn?.team === t.id ? 'sw-active' : ''}`} style={{ borderColor: teamColor(t.id) }}>
            <span className="gg-sb-name" style={{ color: teamColor(t.id) }}>{coop ? '👥 Zusammen' : `${t.name}${turn?.team === t.id ? ' · dran' : ''}`}</span>
            <span className="gg-sb-pts">{(game.scores || {})[t.id] || 0}<small>{game.target ? ` / ${game.target}` : ' Punkte'}</small></span>
            <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
          </div>
        ))}
      </div>}

      {lastEnded && !focus && (
        <div className="sw-last">
          <span className="sw-last-head">Letzter Zug · {coop ? '' : `${teamName(game, lastEnded.team)} · `}{WZ_MODE[lastEnded.mode]?.icon} {nm(lastEnded.performer)} · {resultText(lastEnded)}</span>
          {lastEnded.cards ? <WzTally cards={lastEnded.cards} game={game} open={lastEnded.open} /> : <span><b>„{lastEnded.word || '?'}"</b></span>}
          {lastEnded.mode === 'draw' && (lastEnded.cards ? !!lastEnded.drawKey : lastEnded.result !== 'skip') && (showLastDrawing
            ? <WzDrawBoard eventId={event.id} turnId={lastEnded.drawKey || lastEnded.id} editable={false} />
            : <button className="gg-link" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={() => setShowLastDrawing(true)}>{lastEnded.cards ? 'Letzte Zeichnung ansehen' : 'Zeichnung ansehen'}</button>)}
        </div>
      )}

      {turn && (
        <div className="gg-card gg-live">
          <div className="gg-round-no">{mode.icon} {mode.label} · {coop ? '' : `${team?.name} · `}{em(turn.performer)} {nm(turn.performer)}{turn.lvl ? ` · ${wzPts(turn.lvl)} je Begriff` : ''}</div>
          {turn.open && <div className="wz-open">⚡ Offene Runde: alle Teams raten mit!</div>}

          {turn.phase === 'pick' && (iPerform ? (
            <>
              <div className="gg-category" style={{ fontSize: 22 }}>{mode.you}!</div>
              <div className="gg-hint">{rule} Wie schwer sollen deine Begriffe sein?</div>
              <div className="wz-lvls">
                {[1, 2, 3].map(l => (
                  <button key={l} disabled={busy} onClick={() => act('pick', { lvl: l, turnId: turn.id })}>
                    <b>{WZ_LVL[l]}</b><span>{wzPts(l)} je Begriff</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.performer)} wählt die Schwierigkeit …</div>
          ))}

          {turn.phase === 'ready' && (iPerform ? (
            <>
              <div className="gg-category" style={{ fontSize: 22 }}>{WZ_LVL[turn.lvl]}: {wzPts(turn.lvl)} je Begriff</div>
              <div className="gg-hint">Sobald du startest, läuft die Uhr und der erste Begriff kommt. Erraten: tippen, dann kommt der nächste. Zu schwer: bis zu 3× überspringen, kostet nichts.</div>
              <button className="ww-big-cta" disabled={busy} onClick={() => act('go', { turnId: turn.id }).then(takeCard)}><span>Los! ⏱ {game.seconds} s</span></button>
              <div className="wz-relvl">
                <span>Doch lieber</span>
                {[1, 2, 3].filter(l => l !== turn.lvl).map(l => (
                  <button key={l} className="gg-link" disabled={busy} onClick={() => act('pick', { lvl: l, turnId: turn.id })}>{WZ_LVL[l]}</button>
                ))}
              </div>
            </>
          ) : (
            <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.performer)} macht sich bereit …</div>
          ))}

          {turn.phase === 'run' && (
            <>
              {focus ? (
                <div className="wz-drawhead">
                  <WzCard card={card} mode={turn.mode} compact />
                  <div className={`wz-clock small ${left <= 10 ? 'hurry' : ''} ${timeUp ? 'up' : ''}`}>{timeUp ? '0' : left}</div>
                </div>
              ) : (
                <div className={`wz-clock ${left <= 10 ? 'hurry' : ''} ${timeUp ? 'up' : ''}`}>{timeUp ? 'Zeit um!' : `${left}`}</div>
              )}
              <div className="wz-count">{okOf(turn)} erraten{okOf(turn) ? ` · +${okOf(turn) * turn.lvl}` : ''}</div>
              {iPerform ? (
                <>
                  {turn.mode !== 'draw' && <WzCard card={card} mode={turn.mode} />}
                  {turn.mode === 'draw' && <WzDrawBoard key={cardKey} eventId={event.id} turnId={cardKey} editable toast={toast} />}
                  {cardButtons()}
                </>
              ) : (
                <>
                  <div className="gg-hint" style={{ textAlign: 'center' }}>
                    {timeUp ? `${nm(turn.performer)} wertet den letzten Begriff …`
                      : turn.open ? 'Alle raten laut mit!'
                      : myTeam?.id === turn.team ? (guessers === 1 ? 'Rate laut!' : 'Ratet laut!')
                      : `${team?.name} rät.`}
                  </div>
                  {turn.mode === 'draw' && <WzDrawBoard key={cardKey} eventId={event.id} turnId={cardKey} editable={false} />}
                  {card && opponent && turn.mode === 'explain' && (
                    <>
                      <WzCard card={card} mode={turn.mode} compact />
                      {!timeUp && <button className="ww-big-cta wz-tabu" disabled={busy} onClick={() => { if (confirm('Tabuwort gefallen? Der Begriff zählt nicht.')) act('tabu', { turnId: turn.id, n: turn.n }, '🚨 Tabu!'); }}><span>🚨 Tabu!</span></button>}
                    </>
                  )}
                  {admin && <details className="wz-host-resolve"><summary>Als Host werten</summary>{cardButtons()}</details>}
                </>
              )}
              <WzTally cards={turn.cards} game={game} open={turn.open} />
            </>
          )}
        </div>
      )}

      {admin && (
        <div className="gg-host-row">
          {turn && (turn.phase === 'run'
            ? <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Zug jetzt beenden? Erratene Begriffe zählen.')) act('skip', {}, 'Zug beendet'); }}>Zug beenden</button>
            : <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Diesen Zug überspringen?')) act('skip', {}, 'Zug übersprungen'); }}>Zug überspringen</button>)}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm((game.teams || []).length > 1 ? 'Partie jetzt beenden? Platzierung nach Punkten, das gibt Leaderboard-Punkte.' : 'Partie beenden?')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {ended.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowTurns(v => !v)}>Bisherige Züge ({ended.length}) {showTurns ? '▴' : '▾'}</button>
          {showTurns && ended.slice().reverse().map(t => (
            <div key={t.id} className="gg-past sw-past">
              <span className="gg-past-no" style={{ color: teamColor(t.team) }}>{WZ_MODE[t.mode]?.icon}</span>
              <span className="gg-past-cat">{t.cards ? `${nm(t.performer)}: ${resultText(t)}` : `„${t.word || '?'}"`}<small>{coop ? '' : `${teamName(game, t.team)} · `}{t.cards ? (t.cards.map(c => `${c.res === 'ok' ? '✓' : c.res === 'tabu' ? '🚨' : '✗'} ${c.w}`).join('  ') || 'keine Begriffe') : `${nm(t.performer)} · ${resultText(t)}`}</small></span>
              <span className="gg-past-pts">{t.pts || 0}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ============================================================
// Party games — shared frame. One party_games row per event and game, all
// writes via /api/party/action (hooks, see party_lib.js); what only one
// person may know comes from party_secrets.
// ============================================================

const PARTY_KINDS = ['skala', 'imposter'];

function partyInfo(row) {
  const games = Array.isArray(row?.games) ? row.games : [];
  const g = games[games.length - 1];
  const game = g && !g.finishedAt ? g : null;
  const turn = game?.turns?.[game.turns.length - 1] || null;
  const team = turn ? (game.teams || []).find(t => t.id === turn.team) || null : null;
  return { games, game, turn, team };
}

// Leaderboard points per finished Partie: place of the team (or of the
// player in games without teams) → pointsPerPosition.
function partyPointsBreakdown(userId, row) {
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
const partyPoints = (userId, party) =>
  PARTY_KINDS.reduce((sum, k) => sum + partyPointsBreakdown(userId, party?.[k]).reduce((n, x) => n + x.pts, 0), 0);

function usePartyAct(eventId, kind, toast, onRefresh) {
  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      await partyAction(eventId, kind, action, args);
      if (okMsg) toast(okMsg);
      await onRefresh?.();
      return true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      onRefresh?.();
      return false;
    } finally { setBusy(false); }
  };
  return [act, busy];
}

// My secret for a turn / round; `ver` changes → fetched again.
function usePartySecret(key, ver = '') {
  const [state, setState] = useState({ key: '', data: null });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    getMyPartySecret(key).then(data => { if (alive) setState({ key, data }); });
    return () => { alive = false; };
  }, [key, ver]);
  return key && state.key === key ? state.data : null;
}

const usersMap = (members) => Object.fromEntries(members.filter(m => m.expand?.user).map(m => [m.expand.user.id, m.expand.user]));

// Final standing of one Partie (teams, or single players without teams).
function PartyResultCard({ g, no, usersById, admin, act, title }) {
  const entries = g.teams
    ? g.teams.map((t, i) => ({ id: t.id, name: t.name, sub: t.members.map(u => usersById[u]?.emoji || '🍺').join(''), color: ENTRANT_PALETTE[i % ENTRANT_PALETTE.length] }))
    : (g.players || []).map(u => ({ id: u, name: usersById[u]?.displayName || '?', sub: usersById[u]?.emoji || '🍺' }));
  const score = (id) => (g.scores || {})[id] || 0;
  const ranked = entries.slice().sort((a, b) => score(b.id) - score(a.id));
  const firsts = g.result?.places ? entries.filter(e => g.result.places[e.id] === 1) : [];
  const n = (g.turns || g.rounds || []).length;
  return (
    <div className="gg-card">
      <div className="gg-card-head">
        <b>{title || `Partie ${no}`}</b>
        <span>{n} {n === 1 ? 'Runde' : 'Runden'}</span>
        {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${no} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
      </div>
      {firsts.length === 1 && <div className="gg-hint" style={{ color: 'var(--text)' }}>🏆 {firsts[0].name} gewinnt</div>}
      {ranked.map(e => (
        <div key={e.id} className="gg-score-row">
          <span className="gg-place">{g.result?.places ? `${g.result.places[e.id]}.` : ''}</span>
          <span className="gg-team-name" style={{ color: e.color }}>{e.name}</span>
          <span className="gg-emojis">{e.sub}</span>
          <b>{score(e.id)}</b>
        </div>
      ))}
    </div>
  );
}

// Setup page around a game: the just finished Partie on top, rules, the
// host's setup, older Partien, leaderboard points.
function PartyLobby({ row, kind, usersById, admin, act, rules, children }) {
  const mod = moduleById(kind);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { games } = partyInfo(row);
  const finished = games.filter(g => g.finishedAt);
  const last = finished[finished.length - 1];
  const fresh = last && Date.now() - Date.parse(last.finishedAt) < 3600e3 ? last : null;
  const older = finished.filter(g => g !== fresh).reverse();
  return (
    <div className="gg">
      {fresh && <PartyResultCard g={fresh} no={games.indexOf(fresh) + 1} title="Endstand" usersById={usersById} admin={admin} act={act} />}
      <div className="gg-rules"><b>So geht's</b><span>{rules}</span></div>
      {admin ? children : (
        <div className="ab-empty"><div className="ab-empty-emoji">{mod.icon}</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
      )}
      {older.length > 0 && <div className="gg-section">Gespielte Partien</div>}
      {older.map(g => <PartyResultCard key={g.id} g={g} no={games.indexOf(g) + 1} usersById={usersById} admin={admin} act={act} />)}
      {admin && <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte fürs Leaderboard einstellen</button>}
      {settingsOpen && <GgPointsSettings title={`${mod.name} · Punkte`} gg={row} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
    </div>
  );
}

// ============================================================
// Boizometer (internally `skala`) — category with a scale from 1 to 10, one
// player knows the number and names a fitting example, the team guesses it.
// ============================================================

const SK_SWAPS = 3; // see skala_lib.js

// The scale. `target` = the secret / revealed number, `aim` = the team's pick.
function SkScale({ lo, hi, target, aim, onPick }) {
  return (
    <div className="sk-scale" data-noswipe>
      <div className="sk-row">
        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
          <button key={n} type="button" disabled={!onPick} aria-label={`${n}`} aria-pressed={aim === n}
            className={`${target === n ? 'target' : ''} ${aim === n ? 'aim' : ''} ${target || aim ? 'dim' : ''}`}
            style={{ '--sk': `hsl(${(n - 1) * 14}, 78%, 46%)` }} onClick={() => onPick?.(n)}>{n}</button>
        ))}
      </div>
      <div className="sk-poles"><span><b>1</b> {lo}</span><span>{hi} <b>10</b></span></div>
    </div>
  );
}

function SkalaView({ me, row, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => usersMap(members), [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';
  const { games, game, turn, team } = partyInfo(row);
  const [act, busy] = usePartyAct(event.id, 'skala', toast, onRefresh);

  const iPerform = !!turn && turn.performer === me.id;
  const iGuess = !!team && !iPerform && team.members.includes(me.id);
  const secret = usePartySecret(iPerform && turn.phase !== 'show' ? turn.id : '');

  const [rounds, setRounds] = useState(5);
  const [clue, setClue] = useState('');
  const [own, setOwn] = useState(null); // { cat, lo, hi } while writing an own category
  const [showTurns, setShowTurns] = useState(false);

  // The pick is shared live with the team: shown at once, sent debounced.
  const [myAim, setMyAim] = useState(null);
  const aimTimer = useRef(null);
  useEffect(() => { setMyAim(null); setClue(''); setOwn(null); clearTimeout(aimTimer.current); }, [turn?.id]);
  useEffect(() => { if (turn?.aimBy && turn.aimBy !== me.id) setMyAim(null); }, [turn?.aim, turn?.aimBy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(aimTimer.current), []);
  const aim = myAim ?? turn?.aim ?? null;
  const pick = (n) => {
    setMyAim(n);
    clearTimeout(aimTimer.current);
    aimTimer.current = setTimeout(() => { partyAction(event.id, 'skala', 'aim', { turnId: turn.id, n }).catch(() => {}); }, 250);
  };
  const lock = () => { clearTimeout(aimTimer.current); act('lock', { turnId: turn.id, n: aim }); };

  if (!game) {
    return (
      <PartyLobby row={row} kind="skala" usersById={usersById} admin={admin} act={act}
        rules={<>Jede Runde gibt's eine Kategorie mit einer Skala von 1 bis 10, z. B. <b>Todesursache: 1 = scheiße, 10 = geil</b>. Einer aus dem Team sieht eine geheime Zahl und nennt ein Beispiel, das genau dazu passt (bei einer 8 vielleicht „Herzinfarkt beim Sex"). Der Rest vom Team einigt sich auf eine Zahl. <b>Genau getroffen: 3 Punkte, 1 daneben: 1 Punkt.</b></>}>
        <div className="gg-card">
          <div className="gg-card-head"><b>Runden pro Team</b></div>
          <div className="gg-team-btns">
            {[3, 5, 8, 0].map(n => <button key={n} className={`ww-mini-btn ${rounds === n ? 'green' : ''}`} onClick={() => setRounds(n)}>{n || 'offen'}</button>)}
          </div>
        </div>
        <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={games[games.length - 1]} busy={busy}
          soloHint="Zusammen: Ihr spielt als ein Team und sammelt gemeinsam Punkte, geht auch zu zweit. Gibt keine Leaderboard-Punkte."
          onStart={(teams) => act('startGame', { teams, rounds }, 'Partie gestartet 🌡️')} />
      </PartyLobby>
    );
  }

  const coop = game.teams.length === 1;
  const color = (id) => ENTRANT_PALETTE[Math.max(0, game.teams.findIndex(t => t.id === id)) % ENTRANT_PALETTE.length];
  const playing = admin || game.teams.some(t => t.members.includes(me.id));
  const ended = game.turns.filter(t => t.endedAt);
  const lastOne = !!game.rounds && game.turns.length >= game.rounds * game.teams.length;
  const diff = turn.phase === 'show' ? Math.abs(turn.aim - turn.value) : 0;
  const roundNo = Math.ceil(game.turns.length / game.teams.length);
  const guessers = team.members.filter(u => u !== turn.performer);

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {game.teams.map(t => (
          <div key={t.id} className={`gg-sb-team ${turn.team === t.id ? 'sw-active' : ''}`} style={{ borderColor: color(t.id) }}>
            <span className="gg-sb-name" style={{ color: color(t.id) }}>{coop ? '👥 Zusammen' : `${t.name}${turn.team === t.id ? ' · dran' : ''}`}</span>
            <span className="gg-sb-pts">{game.scores[t.id] || 0}<small> Punkte</small></span>
            <span className="gg-emojis">{t.members.map(em).join('')}</span>
          </div>
        ))}
      </div>

      <div className="gg-card gg-live">
        <div className="gg-round-no">Runde {roundNo}{game.rounds ? `/${game.rounds}` : ''} · {coop ? '' : `${team.name} · `}{em(turn.performer)} {nm(turn.performer)}</div>
        <div className="gg-category">{turn.cat}</div>

        {turn.phase === 'clue' && (iPerform ? (
          <>
            <div className="sk-secret"><span>Deine geheime Zahl</span><b>{secret?.n ?? '…'}</b></div>
            <SkScale lo={turn.lo} hi={turn.hi} target={secret?.n} />
            <div className="gg-hint">Nenn etwas, das genau diese Zahl trifft. Zahlen und die Wörter an den Enden sind tabu.</div>
            <input className="ww-input" value={clue} maxLength={120} placeholder="Beispiel eintippen (oder nur laut sagen)" onChange={e => setClue(e.target.value)} />
            <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !secret} onClick={() => act('clue', { turnId: turn.id, text: clue })}>
              <span>{clue.trim() ? 'Abschicken, Team rät' : 'Laut gesagt, Team rät'}</span>
            </button>
            {own ? (
              <div className="sk-own">
                <input className="ww-input" value={own.cat} maxLength={60} placeholder="Kategorie, z. B. Todesursache" onChange={e => setOwn({ ...own, cat: e.target.value })} />
                <div>
                  <input className="ww-input" value={own.lo} maxLength={30} placeholder="1 = …" onChange={e => setOwn({ ...own, lo: e.target.value })} />
                  <input className="ww-input" value={own.hi} maxLength={30} placeholder="10 = …" onChange={e => setOwn({ ...own, hi: e.target.value })} />
                </div>
                <div>
                  <button className="ww-mini-btn" onClick={() => setOwn(null)}>Abbrechen</button>
                  <button className="ww-mini-btn green" disabled={busy || !own.cat.trim() || !own.lo.trim() || !own.hi.trim()}
                    onClick={() => act('cat', { turnId: turn.id, ...own }).then(ok => ok && setOwn(null))}>Übernehmen</button>
                </div>
              </div>
            ) : (
              <div className="wz-relvl">
                <button className="gg-link" disabled={busy || turn.swaps >= SK_SWAPS} onClick={() => act('cat', { turnId: turn.id })}>🎲 Andere Kategorie ({SK_SWAPS - turn.swaps})</button>
                <button className="gg-link" onClick={() => setOwn({ cat: '', lo: '', hi: '' })}>✏️ Eigene</button>
              </div>
            )}
          </>
        ) : (
          <>
            <SkScale lo={turn.lo} hi={turn.hi} />
            <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.performer)} überlegt sich ein Beispiel …</div>
          </>
        ))}

        {turn.phase === 'guess' && (
          <>
            {turn.clue ? <div className="sk-clue">„{turn.clue}"</div> : <div className="gg-hint">{nm(turn.performer)} hat das Beispiel laut gesagt.</div>}
            <SkScale lo={turn.lo} hi={turn.hi} aim={aim} target={iPerform ? secret?.n : null} onPick={iGuess ? pick : null} />
            {iGuess ? (
              <>
                <div className="gg-hint">{guessers.length > 1 ? 'Einigt euch auf eine Zahl. Alle aus dem Team sehen live, was ausgewählt ist, einer loggt ein.' : 'Welche Zahl war gemeint?'}</div>
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !aim} onClick={lock}><span>{aim ? `${aim} einloggen` : 'Zahl antippen'}</span></button>
              </>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {iPerform ? `${guessers.length === 1 ? nm(guessers[0]) : 'Dein Team'} rät. Pokerface!` : `${team.name} rät …`}</div>
            )}
          </>
        )}

        {turn.phase === 'show' && (
          <>
            {turn.clue && <div className="sk-clue">„{turn.clue}"</div>}
            <SkScale lo={turn.lo} hi={turn.hi} aim={turn.aim} target={turn.value} />
            <div className={`sk-result ${diff === 0 ? 'p3' : diff > 1 ? 'p0' : ''}`}>
              <b>{diff === 0 ? '🎯 Volltreffer!' : diff === 1 ? 'Knapp, 1 daneben' : `${diff} daneben`}</b>
              <span>Gesucht: {turn.value} · getippt: {turn.aim} · +{turn.pts}</span>
            </div>
            {playing && <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => act('next', { turnId: turn.id }, lastOne ? 'Partie beendet 🏁' : undefined)}><span>{lastOne ? 'Zum Endstand' : 'Nächste Runde'}</span></button>}
          </>
        )}
      </div>

      {admin && (
        <div className="gg-host-row">
          {turn.phase !== 'show' && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Diesen Zug überspringen? Der Nächste aus dem Team ist dran.')) act('skip', { turnId: turn.id }, 'Zug übersprungen'); }}>Zug überspringen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm(coop ? 'Partie beenden?' : 'Partie jetzt beenden? Platzierung nach Punkten, das gibt Leaderboard-Punkte.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {ended.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowTurns(v => !v)}>Bisherige Runden ({ended.length}) {showTurns ? '▴' : '▾'}</button>
          {showTurns && ended.slice().reverse().map(t => (
            <div key={t.id} className="gg-past sw-past">
              <span className="gg-past-no" style={{ color: color(t.team) }}>{t.value}</span>
              <span className="gg-past-cat">{t.clue ? `„${t.clue}"` : t.cat}<small>{nm(t.performer)} · {t.clue ? `${t.cat} · ` : ''}getippt: {t.aim}</small></span>
              <span className="gg-past-pts">+{t.pts}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ============================================================
// Imposter — everybody gets the same secret word, the imposter doesn't.
// Describe in turn, vote in secret, a caught imposter may guess the word.
// ============================================================

// Own card, face down by default (people sit next to each other).
function ImCard({ card, imposters }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => setOpen(false), 6000);
    return () => clearTimeout(id);
  }, [open]);
  return (
    <button type="button" className={`im-card ${open ? 'open' : ''}`} disabled={!card} onClick={() => setOpen(v => !v)}>
      {!open ? <><b>🤫 Deine Karte</b><span>{card ? 'Antippen zum Ansehen, keiner darf mitgucken' : 'Wird geladen …'}</span></>
        : card.imp ? <><span>Du bist der</span><b>🕵️ Imposter</b><span>Kategorie: <strong>{card.cat || '?'}</strong></span><span>Lass dir nichts anmerken!{imposters > 1 ? ` Es gibt ${imposters} Imposter.` : ''}</span></>
        : <><span>{card.cat}</span><b>{card.word}</b><span>Verrat es nicht zu deutlich!</span></>}
    </button>
  );
}

function ImposterView({ me, row, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => usersMap(members), [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';
  const list = (ids) => (ids || []).map(nm).join(' & ');
  const { game } = partyInfo(row);
  const [act, busy] = usePartyAct(event.id, 'imposter', toast, onRefresh);
  const round = game?.rounds?.[game.rounds.length - 1] || null;
  const plays = !!game && game.players.includes(me.id);
  const card = usePartySecret(plays && round.phase !== 'done' ? round.id : '');

  // setup
  const everyone = members.map(m => m.expand?.user?.id).filter(Boolean);
  const [out, setOut] = useState([]);
  const [imposters, setImposters] = useState(1);
  const [max, setMax] = useState(5);

  const [picks, setPicks] = useState([]);
  const [changing, setChanging] = useState(false);
  const [guess, setGuess] = useState('');
  const [showRounds, setShowRounds] = useState(false);
  useEffect(() => { setPicks([]); setGuess(''); setChanging(false); }, [round?.id]);

  if (!game) {
    const players = everyone.filter(u => !out.includes(u));
    const maxImp = Math.max(1, Math.min(3, Math.floor((players.length - 1) / 2)));
    const imps = Math.min(imposters, maxImp);
    return (
      <PartyLobby row={row} kind="imposter" usersById={usersById} admin={admin} act={act}
        rules={<>Alle bekommen heimlich dasselbe Wort, nur der <b>Imposter</b> nicht: Er sieht bloß die Oberkategorie. Reihum sagt jeder etwas zu seinem Wort: deutlich genug, um nicht verdächtig zu sein, aber nicht so deutlich, dass der Imposter es errät. Dann stimmt ihr geheim ab. <b>Bleibt der Imposter unentdeckt: 3 Punkte. Erwischt, aber das Wort erraten: 2.</b> Für alle anderen: 1 Punkt für die richtige Stimme, noch einer, wenn er auffliegt und das Wort nicht errät.</>}>
        <div className="gg-card">
          <div className="gg-card-head"><b>Wer spielt mit?</b><span>{players.length} {players.length === 1 ? 'Person' : 'Leute'}</span></div>
          <div className="gg-setup-people">
            {everyone.map(u => (
              <button key={u} className={`gg-setup-person ${out.includes(u) ? 'im-out' : ''}`} aria-pressed={!out.includes(u)} style={{ borderColor: out.includes(u) ? undefined : 'var(--amber)' }}
                onClick={() => setOut(o => o.includes(u) ? o.filter(x => x !== u) : [...o, u])}>{em(u)} {nm(u)}</button>
            ))}
          </div>
          {maxImp > 1 && (
            <>
              <div className="gg-card-head"><b>Anzahl Imposter</b></div>
              <div className="gg-team-btns">
                {Array.from({ length: maxImp }, (_, i) => i + 1).map(n => <button key={n} className={`ww-mini-btn ${imps === n ? 'green' : ''}`} onClick={() => setImposters(n)}>{n}</button>)}
              </div>
            </>
          )}
          <div className="gg-card-head"><b>Runden</b></div>
          <div className="gg-team-btns">
            {[3, 5, 8, 0].map(n => <button key={n} className={`ww-mini-btn ${max === n ? 'green' : ''}`} onClick={() => setMax(n)}>{n || 'offen'}</button>)}
          </div>
          <div className="gg-hint">{players.length < 3 ? <span className="gg-setup-problem">⚠️ Es braucht mindestens 3 Leute.</span> : players.length === 3 ? 'Zu dritt geht es, ab 4 Leuten macht es mehr Spaß.' : 'Am Ende gibt es Leaderboard-Punkte nach Platz.'}</div>
          <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || players.length < 3} onClick={() => act('startGame', { players, imposters: imps, rounds: max }, 'Partie gestartet 🕵️')}><span>Partie starten</span></button>
        </div>
      </PartyLobby>
    );
  }

  const k = game.imposters;
  const args = { roundId: round.id };
  const voted = round.voted.includes(me.id);
  const missing = game.players.filter(u => !round.voted.includes(u));
  const caught = (round.imps || []).filter(u => (round.accused || []).includes(u));
  const iAmCaught = caught.includes(me.id);
  const lastOne = !!game.max && game.rounds.length >= game.max;
  const ranked = game.players.slice().sort((a, b) => game.scores[b] - game.scores[a]);
  const done = game.rounds.filter(r => r.phase === 'done');
  const toggle = (u) => setPicks(p => p.includes(u) ? p.filter(x => x !== u) : k === 1 ? [u] : p.length < k ? [...p, u] : p);

  const votesTable = round.votes && (
    <div className="im-votes">
      {game.players.map(u => (
        <div key={u}>
          <span>{em(u)} {nm(u)}{round.imps.includes(u) ? ' 🕵️' : ''}</span>
          <span>{round.votes[u] ? `→ ${list(round.votes[u])}` : 'nicht abgestimmt'}</span>
          {round.pts && <b className={round.pts[u] ? 'gg-plus' : ''}>+{round.pts[u] || 0}</b>}
        </div>
      ))}
    </div>
  );

  return (
    <div className="gg">
      <div className="gg-card gg-live">
        <div className="gg-round-no">Runde {game.rounds.length}{game.max ? `/${game.max}` : ''}{k > 1 ? ` · ${k} Imposter` : ''}</div>

        {round.phase === 'talk' && (
          <>
            {plays ? <ImCard key={round.id} card={card} imposters={k} /> : <div className="gg-hint">Du setzt diese Partie aus.</div>}
            <div className="gg-hint"><b style={{ color: 'var(--text)' }}>{nm(round.order[0])} fängt an.</b> Jeder sagt reihum ein Wort oder einen kurzen Satz zu seiner Karte. Macht so viele Durchgänge, wie ihr wollt.</div>
            <div className="im-order">{round.order.map((u, i) => <span key={u}><b>{i + 1}</b>{em(u)} {nm(u)}</span>)}</div>
            <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => { if (confirm('Sind alle fertig mit Beschreiben? Dann wird abgestimmt.')) act('toVote', args); }}><span>Zur Abstimmung</span></button>
          </>
        )}

        {round.phase === 'vote' && (
          <>
            <div className="gg-category" style={{ fontSize: 22 }}>{k === 1 ? 'Wer ist der Imposter?' : `Wer sind die ${k} Imposter?`}</div>
            {plays && (!voted || changing) && (
              <>
                <div className="im-picks">
                  {game.players.filter(u => u !== me.id).map(u => (
                    <button key={u} className={picks.includes(u) ? 'on' : ''} aria-pressed={picks.includes(u)} onClick={() => toggle(u)}><span>{em(u)}</span>{nm(u)}</button>
                  ))}
                </div>
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || picks.length !== k}
                  onClick={() => act('vote', { ...args, picks }, 'Stimme abgegeben').then(ok => ok && setChanging(false))}>
                  <span>{picks.length === k ? `Für ${list(picks)} stimmen` : k === 1 ? 'Person antippen' : `${k} Leute antippen`}</span>
                </button>
              </>
            )}
            {(!plays || (voted && !changing)) && (
              <div className="gg-wait"><span className="ww-spinner" /> Es fehlt noch: {missing.map(nm).join(', ')}</div>
            )}
            {plays && voted && !changing && <button className="gg-link" onClick={() => setChanging(true)}>Stimme ändern</button>}
            {plays && (!voted || changing) && <div className="gg-hint" style={{ textAlign: 'center' }}>{round.voted.length} von {game.players.length} haben abgestimmt</div>}
          </>
        )}

        {round.phase === 'guess' && (
          <>
            <div className="sk-result p3"><b>Erwischt: {list(caught)}</b><span>{round.imps.length > 1 ? `Imposter: ${list(round.imps)}` : 'Aber das Wort kann alles noch drehen.'}</span></div>
            {iAmCaught ? (
              <>
                <div className="gg-hint">Letzte Chance! Errätst du das Wort der anderen, kriegst du 2 Punkte.</div>
                <input className="ww-input" value={guess} maxLength={60} placeholder="Welches Wort hatten die anderen?" onChange={e => setGuess(e.target.value)} />
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !guess.trim()} onClick={() => act('guess', { ...args, text: guess })}><span>Raten</span></button>
                <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Aufgeben, ohne zu raten?')) act('guess', { ...args, text: '' }); }}>Keine Ahnung</button>
              </>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {list(caught)} {caught.length > 1 ? 'dürfen' : 'darf'} das Wort raten. Nichts verraten!</div>
            )}
            {votesTable}
          </>
        )}

        {round.phase === 'done' && (
          <>
            <div className="im-word"><span>{round.cat}</span><b>{round.word}</b></div>
            <div className={`sk-result ${caught.length ? 'p3' : 'p0'}`}>
              <b>{!caught.length ? `${list(round.imps)} ${round.imps.length > 1 ? 'sind' : 'ist'} davongekommen!` : caught.length < round.imps.length ? `Nur ${list(caught)} erwischt` : `${list(caught)} erwischt!`}</b>
              <span>Imposter: {list(round.imps)}{round.guess ? ` · ${round.guess.text ? `geraten: „${round.guess.text}" ${round.guess.ok ? '✓' : '✗'}` : 'nicht geraten'}` : ''}</span>
            </div>
            {admin && round.guess?.text && <button className="gg-link" disabled={busy} onClick={() => act('judge', { ...args, ok: !round.guess.ok }, 'Gewertet')}>{round.guess.ok ? 'Doch nicht gelten lassen' : 'Als richtig gelten lassen'}</button>}
            {votesTable}
            {(plays || admin) && <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => act('next', args, lastOne ? 'Partie beendet 🏁' : undefined)}><span>{lastOne ? 'Zum Endstand' : 'Nächste Runde'}</span></button>}
          </>
        )}
      </div>

      {done.length > 0 && (
        <div className="gg-card">
          <div className="gg-card-head"><b>Punkte</b></div>
          {ranked.map(u => (
            <div key={u} className="gg-score-row">
              <span className="gg-place">{1 + ranked.filter(o => game.scores[o] > game.scores[u]).length}.</span>
              <span className="gg-team-name">{nm(u)}</span><span className="gg-emojis">{em(u)}</span><b>{game.scores[u]}</b>
            </div>
          ))}
        </div>
      )}

      {admin && (
        <div className="gg-host-row">
          {round.phase === 'vote' && round.voted.length > 0 && <button className="gg-link" disabled={busy} onClick={() => { if (confirm(`Auflösen ohne ${missing.map(nm).join(', ')}?`)) act('closeVote', args); }}>Abstimmung jetzt auflösen</button>}
          {round.phase === 'guess' && !iAmCaught && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Auflösen, ohne dass geraten wird?')) act('guess', { ...args, text: '' }); }}>Ohne Raten auflösen</button>}
          {round.phase !== 'done' && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Runde abbrechen und neue Wörter verteilen?')) act('cancelRound', args, 'Neue Wörter verteilt'); }}>Neue Wörter verteilen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm('Partie jetzt beenden? Platzierung nach Punkten, das gibt Leaderboard-Punkte.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {done.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowRounds(v => !v)}>Bisherige Runden ({done.length}) {showRounds ? '▴' : '▾'}</button>
          {showRounds && done.slice().reverse().map(r => (
            <div key={r.id} className="gg-past sw-past">
              <span className="gg-past-no">{game.rounds.indexOf(r) + 1}</span>
              <span className="gg-past-cat">{r.word}<small>🕵️ {list(r.imps)} · {r.imps.some(u => r.accused.includes(u)) ? (r.guess?.ok ? 'erwischt, Wort erraten' : 'erwischt') : 'davongekommen'}</small></span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ============================================================
// User detail drawer (point breakdown)
// ============================================================

function UserDetailDrawer({ user, membership, stats, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, isMe, admin, onSetBonus, onClose }) {
  if (!user) return null;
  const evFood = membership?.foodWishes || '';
  const evDrink = membership?.drinkWishes || '';

  // Wettkämpfe: wins / placements per competition this player took part in.
  const compBreakdown = (competitions || []).map(c => {
    const mine = (matches || []).filter(m => m.competition === c.id && matchPlayers(m).includes(user.id));
    const pts = mine.reduce((n, m) => n + matchPointsFor(user.id, c, m), 0);
    const wins = c.format === 'ranking'
      ? mine.filter(m => (m.places || [])[0] === user.id).length
      : mine.filter(m => matchPointsFor(user.id, c, m) > 0).length;
    return { c, played: mine.length, wins, pts };
  }).filter(x => x.played > 0);
  const compPts = compBreakdown.reduce((n, x) => n + x.pts, 0);

  // Jeopardy: per-round position + cumulative points
  const jeopardyBreakdown = [];
  if (jeopardy) {
    const positionPts = Array.isArray(jeopardy.pointsPerPosition) ? jeopardy.pointsPerPosition : [];
    (jeopardy.rounds || []).forEach((r, ri) => {
      if (!r.finishedAt) return;
      const jTeams = jeoRoundTeams(r, jeopardy);
      if (jTeams.length > 0) {
        const myTeam = jeopardyTeamOf(jTeams, user.id);
        if (!myTeam) return;
        const ts = jeopardyRoundTeamScores(r, jTeams);
        const idx = placeIndexOf(ts, myTeam);
        if (idx < 0) return;
        const pts = (idx < positionPts.length ? positionPts[idx] : 0) || 0;
        jeopardyBreakdown.push({ roundNo: ri + 1, place: idx + 1, roundScore: ts[myTeam] || 0, pts });
      } else {
        const scores = jeopardyRawScores(r);
        const idx = placeIndexOf(scores, user.id);
        if (idx < 0) return;
        const pts = (idx < positionPts.length ? positionPts[idx] : 0) || 0;
        jeopardyBreakdown.push({ roundNo: ri + 1, place: idx + 1, roundScore: scores[user.id] || 0, pts });
      }
    });
  }
  const jeopardyPts = jeopardyBreakdown.reduce((s, x) => s + x.pts, 0);
  const challengePts = computeChallengePoints(user.id, challenges, challengeEntries);
  const ggBreakdown = ggPointsBreakdown(user.id, gg);
  const ggPts = ggBreakdown.reduce((n, x) => n + x.pts, 0);
  const swBreakdown = swPointsBreakdown(user.id, sw);
  const swPts = swBreakdown.reduce((n, x) => n + x.pts, 0);
  const wzBreakdown = wzPointsBreakdown(user.id, wz);
  const wzPts = wzBreakdown.reduce((n, x) => n + x.pts, 0);
  const partyRows = PARTY_KINDS.map(k => [k, partyPointsBreakdown(user.id, party?.[k])]).filter(x => x[1].length);
  const bonus = Number(stats?.bonus) || 0;

  const total = compPts + jeopardyPts + ggPts + swPts + wzPts + partyPoints(user.id, party) + challengePts + bonus;
  const adjustBonus = (delta) => onSetBonus?.(stats?.id, user.id, bonus + delta);

  return (
    <ModuleSettingsDrawer
      title={`${user.emoji || '🍺'} ${user.displayName || user.email}${isMe ? ' (DU)' : ''}`}
      onClose={onClose}
    >
      <div className="ww-detail">
        <div className="ww-detail-total">
          <div className="ww-detail-total-label">PUNKTE GESAMT</div>
          <div className="ww-detail-total-val">{total}</div>
        </div>

        {admin && onSetBonus && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">⚖️ HOST: PUNKTE ANPASSEN</div>
            <div className="ww-bonus-row">
              {[-5, -1, +1, +5].map(d => (
                <button key={d} className={`ww-mini-btn ${d < 0 ? 'red' : 'green'}`} onClick={() => adjustBonus(d)}>
                  {d > 0 ? `+${d}` : d}
                </button>
              ))}
              <span className="ww-bonus-val">Bonus: <b>{bonus > 0 ? `+${bonus}` : bonus}</b></span>
              {bonus !== 0 && <button className="ww-mini-btn" onClick={() => onSetBonus(stats?.id, user.id, 0)}>Reset</button>}
            </div>
          </div>
        )}
        {!admin && bonus !== 0 && (
          <DetailRow label="⚖️ Host-Bonus" pts={bonus} bold />
        )}

        {compBreakdown.length > 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🏆 WETTKÄMPFE</div>
            {compBreakdown.map(({ c, played, wins, pts }) => (
              <DetailRow key={c.id} label={`${c.emoji || '🏆'} ${c.name} · ${wins} ${c.format === 'ranking' ? '× Platz 1' : (wins === 1 ? 'Sieg' : 'Siege')} aus ${played}`} pts={pts} />
            ))}
            <DetailRow label="Summe" pts={compPts} bold />
          </div>
        )}

        {jeopardyBreakdown.length > 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🎤 JEOPARDY</div>
            {jeopardyBreakdown.map(({ roundNo, place, roundScore, pts }) => (
              <DetailRow key={roundNo} label={`Runde ${roundNo} · Platz ${place} (${roundScore} Frage-Pkt)`} pts={pts} />
            ))}
            <DetailRow label="Summe" pts={jeopardyPts} bold />
          </div>
        )}

        {ggBreakdown.length > 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🧠 GLEICH GEDACHT</div>
            {ggBreakdown.map(x => (
              <DetailRow key={x.gameNo} label={`Partie ${x.gameNo} · Platz ${x.place} (${x.score} Treffer)`} pts={x.pts} />
            ))}
            <DetailRow label="Summe" pts={ggPts} bold />
          </div>
        )}

        {partyRows.map(([kind, list]) => (
          <div key={kind} className="ww-detail-section">
            <div className="ww-detail-section-head">{moduleById(kind).icon} {moduleById(kind).name.toUpperCase()}</div>
            {list.map(x => (
              <DetailRow key={x.gameNo} label={`Partie ${x.gameNo} · Platz ${x.place}${x.place === 1 ? ' 🏆' : ''} (${x.score} Spielpunkte)`} pts={x.pts} />
            ))}
            <DetailRow label="Summe" pts={list.reduce((n, x) => n + x.pts, 0)} bold />
          </div>
        ))}
        {wzBreakdown.length > 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🎪 BOIZTIVITY</div>
            {wzBreakdown.map(x => (
              <DetailRow key={x.gameNo} label={`Partie ${x.gameNo} · Platz ${x.place}${x.place === 1 ? ' 🏆' : ''} (${x.score} Spielpunkte)`} pts={x.pts} />
            ))}
            <DetailRow label="Summe" pts={wzPts} bold />
          </div>
        )}
        {swBreakdown.length > 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🗝️ BOIZNAMES</div>
            {swBreakdown.map(x => (
              <DetailRow key={x.gameNo} label={`Partie ${x.gameNo} · Platz ${x.place}${x.v2 ? (x.place === 1 ? ' 🏆' : ` (noch ${x.score} Wörter)`) : ` (${x.score} Spielpunkte)`}`} pts={x.pts} />
            ))}
            <DetailRow label="Summe" pts={swPts} bold />
          </div>
        )}

        {challengePts !== 0 && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🎯 CHALLENGES</div>
            {(challenges || []).filter(c => c.status === 'done' && c.toUser === user.id).map(c => (
              <DetailRow key={c.id} label={c.secret ? '🤫 Geheime Challenge' : (c.text || 'Challenge')} pts={Number(c.reward) || 0} />
            ))}
            {(challenges || []).filter(c => c.status === 'done' && c.secret && c.fromUser === user.id).map(c => (
              <DetailRow key={`${c.id}-paid`} label="🤫 Geheime Challenge bezahlt" pts={-(Number(c.reward) || 0)} />
            ))}
            {(challenges || []).filter(c => c.status === 'failed' && c.toUser === user.id).map(c => (
              <DetailRow key={`${c.id}-f`} label={`✗ ${c.secret ? 'Geheime Challenge' : (c.text || 'Challenge')}`} pts={-(Number(c.penalty) || 0)} />
            ))}
            {(challengeEntries || []).filter(en => en.status === 'done' && (en.user === user.id || en.partner === user.id)).map(en => {
              const c = (challenges || []).find(x => x.id === en.challenge);
              return c ? <DetailRow key={en.id} label={`${c.couples ? '💞' : '👥'} ${c.text}`} pts={Number(c.reward) || 0} /> : null;
            })}
            <DetailRow label="Summe" pts={challengePts} bold />
          </div>
        )}

        {(evFood || evDrink) && (
          <div className="ww-detail-section">
            <div className="ww-detail-section-head">🍽 WÜNSCHE FÜR DIESES EVENT</div>
            {evFood && <div className="ww-detail-wish"><b>Essen:</b> {evFood}</div>}
            {evDrink && <div className="ww-detail-wish"><b>Trinken:</b> {evDrink}</div>}
          </div>
        )}

      </div>
    </ModuleSettingsDrawer>
  );
}

function DetailRow({ label, count, pts, bold }) {
  return (
    <div className={`ww-detail-row ${bold ? 'bold' : ''}`}>
      <span className="ww-detail-label">{label}</span>
      {count != null && <span className="ww-detail-count">×{count}</span>}
      <span className="ww-detail-pts">{pts} pkt</span>
    </div>
  );
}

// ============================================================
// Profile
// ============================================================

const NOTIF_CATEGORIES = [
  { k: 'message',   icon: '💬', title: 'Direktnachrichten' },
  { k: 'group',     icon: '👥', title: 'Gruppenchat' },
  { k: 'challenge', icon: '🎯', title: 'Challenges', sub: 'Neue Challenges, Abstimmungen, Ergebnisse' },
  { k: 'game',      icon: '🎤', title: 'Spiele', sub: 'Jeopardy-Runden' },
  { k: 'money',     icon: '💸', title: 'Kassensturz', sub: 'Neue Ausgaben mit deinem Anteil' },
  { k: 'event',     icon: '📢', title: 'Event & Ansagen', sub: 'Event startet, Host-Ansagen, Einladungen' },
];

function ProfileView({ me, onSave, onSavePrefs, onLogout }) {
  const [prefs, setPrefs] = useState(() => (me.notifPrefs && typeof me.notifPrefs === 'object' ? me.notifPrefs : {}));
  const togglePref = (k) => {
    const next = { ...prefs, [k]: prefs[k] === false };
    setPrefs(next);
    onSavePrefs?.(next);
  };
  const [displayName, setDisplayName] = useState(me.displayName || '');
  const [emoji, setEmoji] = useState(me.emoji || EMOJI_AVATARS[0]);
  const [notifPerm, setNotifPerm] = useState(() =>
    'Notification' in window ? Notification.permission : 'unsupported'
  );
  const dirty = displayName !== (me.displayName || '') || emoji !== (me.emoji || '');
  return (
    <div className="ww-form-wrap">
      <h2 className="ww-display ww-title-big">Mein Profil</h2>
      <label className="ww-label">NAME</label>
      <input className="ww-input" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} />
      <label className="ww-label">AVATAR</label>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      <button className={`ww-big-cta ${dirty ? '' : 'disabled'}`} disabled={!dirty} style={{ marginTop: 16 }}
        onClick={() => onSave({ displayName: displayName.trim(), emoji })}>
        <Check size={20} /><span>Speichern</span>
      </button>

      {notifPerm !== 'unsupported' && (
        <>
          <label className="ww-label" style={{ marginTop: 24 }}><Bell size={12} /> PUSH-BENACHRICHTIGUNGEN</label>
          {notifPerm === 'granted' ? (
            <div className="ww-notif-banner-ok" style={{ marginTop: 6 }}>
              <Bell size={13} /><span>Auf diesem Gerät erlaubt.</span>
            </div>
          ) : notifPerm === 'denied' ? (
            <p className="ww-muted" style={{ fontSize: 12 }}>
              <BellOff size={12} style={{ verticalAlign: 'middle' }} /> Blockiert — in den Browser-/System-Einstellungen erlauben.
            </p>
          ) : (
            <button
              className="ww-big-cta"
              style={{ marginTop: 8 }}
              onClick={async () => {
                const r = await Notification.requestPermission();
                setNotifPerm(r);
                if (r === 'granted') ensurePushSubscription();
              }}
            >
              <Bell size={18} /><span>Benachrichtigungen erlauben</span>
            </button>
          )}
        </>
      )}

      <label className="ww-label" style={{ marginTop: 24 }}>PUSH PRO THEMA</label>
      <div className="ab-group" style={{ marginTop: 6, marginBottom: 8 }}>
        {NOTIF_CATEGORIES.map(c => {
          const on = prefs[c.k] !== false;
          return (
            <button key={c.k} className="ab-row" onClick={() => togglePref(c.k)} role="switch" aria-checked={on}>
              <span className="ab-row-icon">{c.icon}</span>
              <span className="ab-row-main">
                <span className="ab-row-title">{c.title}</span>
                {c.sub && <span className="ab-row-sub">{c.sub}</span>}
              </span>
              <span className={`ab-switch-ctl ${on ? 'on' : ''}`} aria-hidden="true"><span /></span>
            </button>
          );
        })}
      </div>
      <p className="ww-muted" style={{ fontSize: 13, margin: '0 4px 8px' }}>
        Ausgeschaltet kommt keine Push mehr — in der Glocke bzw. im Chat landet es trotzdem.
      </p>

      <button className="ww-text-btn" onClick={onLogout}><LogOut size={14} /> Ausloggen</button>
    </div>
  );
}

// ============================================================
// Event Settings (host) — slim, module configs live in module drawers
// ============================================================

// Host invites contacts (people they've shared an event with) → push + email.
function InvitePeople({ eventId }) {
  const [contacts, setContacts] = useState(null); // null = not loaded
  const [invited, setInvited] = useState({});
  const [pending, setPending] = useState([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);

  // Load right away (not lazily on expand) and auto-open when there is
  // actually someone to invite — as a collapsed row the feature was invisible.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, inv] = await Promise.all([getInviteContacts(eventId), listEventInvites(eventId)]);
        if (!alive) return;
        setContacts(c);
        setPending(inv.filter(i => i.status === 'pending'));
        if (c.length > 0) setOpen(true);
      } catch { if (alive) setContacts([]); }
    })();
    return () => { alive = false; };
  }, [eventId]);

  const invite = async (uid) => {
    setBusyId(uid);
    try { await createInvite(eventId, uid); setInvited(m => ({ ...m, [uid]: true })); }
    catch (_) {}
    finally { setBusyId(null); }
  };

  return (
    <div className="ww-section ww-invite-section">
      <button className="ww-collapse-head" onClick={() => setOpen(o => !o)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <UserPlus size={16} /><h3 style={{ margin: 0 }}>Personen einladen</h3>
          {contacts?.length > 0 && <span className="ww-invite-count">{contacts.length}</span>}
        </span>
        <ChevronRight size={18} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (<>
        <p className="ww-muted" style={{ fontSize: 12, marginTop: 6 }}>
          Nur Leute, mit denen du schon mal ein Event hattest. Sie kriegen Push + E-Mail mit Beitreten-Link.
        </p>
        {pending.length > 0 && (
          <div style={{ margin: '4px 0 8px' }}>
            <div className="ww-muted" style={{ fontSize: 11 }}>Eingeladen (wartet auf Antwort):</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {pending.map(i => <span key={i.id} className="ww-invite-chip">{i.expand?.invitedUser?.emoji || '🍺'} {i.expand?.invitedUser?.displayName || '?'}</span>)}
            </div>
          </div>
        )}
        {contacts === null && <div className="ww-muted" style={{ fontSize: 12 }}>Lade Kontakte…</div>}
        {contacts && contacts.length === 0 && <div className="ww-muted" style={{ fontSize: 12 }}>Niemand zum Einladen — alle Kontakte sind schon dabei oder eingeladen.</div>}
        <div className="ww-user-mgmt">
          {(contacts || []).map(u => (
            <div key={u.id} className="ww-user-mgmt-row">
              <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
              <span className="ww-user-mgmt-name">{u.displayName || '?'}</span>
              {invited[u.id]
                ? <span className="ww-invite-chip">✓ eingeladen</span>
                : <button className="ww-mini-btn green" disabled={busyId === u.id} onClick={() => invite(u.id)}>{busyId === u.id ? '…' : <><UserPlus size={12} /> Einladen</>}</button>}
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}

// "Leute einladen": join code for everyone, direct invites for hosts.
function InviteView({ event, admin }) {
  return (
    <div>
      <EventCodeCard event={event} />
      <p className="ww-muted" style={{ fontSize: 14, margin: '10px 2px 0' }}>
        Wer den Code hat, kann unter „Beitreten" mitmachen.
      </p>
      {admin && <InvitePeople eventId={event.id} />}
    </div>
  );
}

function EventSettingsView({ event, me, members, onSave, onToggleActive, onToggleModule, onResetCounters, onDeleteEvent, onKickMember, onToggleEventHost }) {
  const canManageHosts = isEventCreator(me, event) || isSiteAdmin(me);
  const [name, setName] = useState(event.name || '');
  const [date, setDate] = useState(event.date || '');

  return (
    <div>
      <button className={`ww-big-cta ${event.active ? '' : 'green'}`} style={{ marginTop: 0 }} onClick={onToggleActive}>
        {event.active ? <><Pause size={20} /><span>Pausieren</span></> : <><Play size={20} /><span>Event starten</span></>}
      </button>

      <label className="ww-label">EVENT-NAME</label>
      <input className="ww-input" value={name} onChange={e => setName(e.target.value)} />
      <label className="ww-label">DATUM</label>
      <input className="ww-input" type="date" value={date} onChange={e => setDate(e.target.value)} />
      <button className="ww-big-cta" onClick={() => onSave({ name: name.trim(), date })}>
        <Check size={20} /><span>Speichern</span>
      </button>

      <p className="ww-muted" style={{ fontSize: 12, marginTop: 14 }}>
        📦 <b>Module verwalten</b> findest du jetzt direkt im Home-Tab — der ＋-Button rechts neben den Modulleiste.
      </p>

      <div className="ww-section">
        <div className="ww-section-head"><Users size={16} /><h3>MITGLIEDER ({members.length})</h3></div>
        <p className="ww-muted" style={{ fontSize: 12, marginTop: -4 }}>
          {canManageHosts
            ? 'Event-Host-Rolle gilt nur in diesem Event (start/pause, Module, scoren). Entfernen wirft den User nur aus diesem Event.'
            : 'Wer ist in diesem Event drin.'}
        </p>
        <div className="ww-user-mgmt">
          {members.map(m => {
            const u = m.expand?.user; if (!u) return null;
            const isMe = u.id === me.id;
            const isCreator = event.createdBy === u.id;
            const isThisEventHost = Array.isArray(event.hostUsers) && event.hostUsers.includes(u.id);
            return (
              <div key={m.id} className="ww-user-mgmt-row">
                <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
                <span className="ww-user-mgmt-name">
                  {u.displayName || u.email}{isMe && <span className="ww-you">DU</span>}
                  {isCreator && <span className="ww-host-badge"><Crown size={9} /> CREATOR</span>}
                  {!isCreator && isThisEventHost && <span className="ww-event-host-badge"><Crown size={9} /> EVENT-HOST</span>}
                  {u.role === 'admin' && <span className="ww-admin-badge"><ShieldCheck size={9} /> ADMIN</span>}
                </span>
                {canManageHosts && !isMe && !isCreator && (
                  <button
                    className={`ww-mini-btn ${isThisEventHost ? 'active' : ''}`}
                    onClick={() => onToggleEventHost(u.id, !isThisEventHost)}
                    title={isThisEventHost ? 'Event-Host-Rolle entziehen' : 'Zum Event-Host machen'}
                  >
                    {isThisEventHost ? '→ Member' : '→ Host'}
                  </button>
                )}
                {!isMe && !isCreator && (
                  <button className="ww-mini-btn red" onClick={() => onKickMember(m.id)} title="Aus Event entfernen">
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <BroadcastSection eventId={event.id} memberCount={members.length} />

      <div className="ww-danger">
        <div className="ww-danger-head"><AlertTriangle size={14} /> Gefahrenzone</div>
        <button className="ww-danger-btn" onClick={onResetCounters}>
          <RotateCcw size={14} /> Wettkampf-Ergebnisse &amp; Bonuspunkte zurücksetzen
        </button>
        <button className="ww-danger-btn red" onClick={onDeleteEvent}>
          <X size={14} /> Event endgültig löschen
        </button>
      </div>
    </div>
  );
}

// Host → all members email broadcast.
function BroadcastSection({ eventId, memberCount }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const valid = subject.trim().length >= 2 && body.trim().length >= 2;

  const send = async () => {
    if (!valid) return;
    if (!await appConfirm(`Nachricht an alle ${memberCount} Teilnehmer per E-Mail senden?`, { title: 'Broadcast senden?', destructive: false, okLabel: 'Senden' })) return;
    setBusy(true); setMsg('');
    try {
      const r = await broadcastEmail(eventId, subject.trim(), body.trim());
      setMsg(`✓ ${r.sent} verschickt${r.failed ? `, ${r.failed} fehlgeschlagen` : ''}.`);
      setSubject(''); setBody('');
    } catch (e) {
      setMsg(`Fehler: ${String(e?.message || e).slice(0, 120)}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="ww-section">
      <button className="ww-section-head" onClick={() => setOpen(o => !o)} style={{ background: 'none', border: 'none', width: '100%', cursor: 'pointer', color: 'inherit' }}>
        <Mail size={16} /><h3 style={{ flex: 1, textAlign: 'left' }}>NACHRICHT AN ALLE (E-MAIL + PUSH)</h3>
        <ChevronRight size={16} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <label className="ww-label">BETREFF</label>
          <input className="ww-input" value={subject} onChange={e => setSubject(e.target.value)} maxLength={120} placeholder="z.B. Wichtige Info zum Wochenende" />
          <label className="ww-label">NACHRICHT</label>
          <textarea className="ww-textarea" rows={4} value={body} onChange={e => setBody(e.target.value)} placeholder="Deine Nachricht an alle Teilnehmer…" />
          {msg && <div className={msg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 8 }}>{msg}</div>}
          <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={send} disabled={!valid || busy}>
            {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>{busy ? 'SENDE…' : `AN ${memberCount} SENDEN`}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function NotAllowed({ onBack }) {
  return (
    <div className="ww-form-wrap">
      <h2 className="ww-display ww-title-big">Kein Zutritt</h2>
      <p className="ww-muted">Nur der Host darf hier rein.</p>
      {onBack && <button className="ww-big-cta" onClick={onBack}><ArrowLeft size={20} /><span>Zurück</span></button>}
    </div>
  );
}

// ============================================================
// Bottom nav / toast / helpers
// ============================================================

// ============================================================
// Tools view — its own bottom-nav page, separate from game modules.
// Lists every available tool; tapping opens it inline with a back link.
// ============================================================
// ============================================================
// Polls / Umfragen tool
// ============================================================
function PollsView({ me, admin, members, polls, pollVotes, onCreate, onUpdate, onDelete, onVote }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="ww-polls">
      <p className="ww-muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Umfragen fürs Event — funktionieren auch bevor das Event gestartet ist.
      </p>

      {admin && !creating && (
        <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setCreating(true)}>
          <Plus size={18} /><span>Neue Umfrage</span>
        </button>
      )}
      {admin && creating && (
        <PollComposer
          onCancel={() => setCreating(false)}
          onSubmit={(data) => { onCreate(data); setCreating(false); }}
        />
      )}

      {polls.length === 0 && !creating && (
        <div className="ww-empty" style={{ marginTop: 14 }}>Noch keine Umfragen.</div>
      )}

      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {polls.map(p => (
          <PollCard
            key={p.id} poll={p} me={me} admin={admin} members={members}
            votes={pollVotes.filter(v => v.poll === p.id)}
            onVote={onVote} onUpdate={onUpdate} onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  );
}

function PollComposer({ onCancel, onSubmit }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowText, setAllowText] = useState(false);
  const validOpts = options.map(o => o.trim()).filter(Boolean);
  const valid = question.trim().length >= 3 && (validOpts.length >= 2 || allowText);

  const submit = () => {
    if (!valid) return;
    const opts = validOpts.map((label, i) => ({ id: `o${i}_${Math.random().toString(36).slice(2, 6)}`, label }));
    onSubmit({ question: question.trim(), options: opts, allowText });
  };

  return (
    <div className="ww-poll-composer">
      <label className="ww-label">FRAGE</label>
      <input className="ww-input" value={question} onChange={e => setQuestion(e.target.value)}
        placeholder="z.B. Was wollen wir essen?" maxLength={200} />
      <label className="ww-label">ANTWORT-OPTIONEN</label>
      {options.map((o, i) => (
        <div key={i} className="ww-poll-opt-row">
          <input className="ww-input" style={{ margin: 0 }} value={o} maxLength={60}
            placeholder={`Option ${i + 1} (z.B. ${i === 0 ? 'Pizza' : 'Grillen'})`}
            onChange={e => setOptions(arr => arr.map((x, j) => j === i ? e.target.value : x))} />
          {options.length > 2 && (
            <button className="ww-mini-btn red" onClick={() => setOptions(arr => arr.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      <button className="ww-mini-btn" onClick={() => setOptions(arr => [...arr, ''])} style={{ marginTop: 6 }}>
        <Plus size={12} /> Option
      </button>
      <button
        className={`ww-module-toggle ${allowText ? 'on' : ''}`}
        onClick={() => setAllowText(v => !v)}
        style={{ width: '100%', marginTop: 12 }}
      >
        <span className="ww-mod-icon">✏️</span>
        <span className="ww-mod-name">Freitext-Antwort erlauben</span>
        {allowText ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
      <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid} onClick={submit}>
        <Check size={18} /><span>Umfrage starten</span>
      </button>
      <button className="ww-text-btn" onClick={onCancel}><X size={14} /> abbrechen</button>
    </div>
  );
}

function PollCard({ poll, me, admin, members, votes, onVote, onUpdate, onDelete }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const myVote = votes.find(v => v.user === me.id);
  const [text, setText] = useState(myVote?.text || '');
  useEffect(() => { setText(myVote?.text || ''); }, [myVote?.text]);

  const options = poll.options || [];
  const total = votes.filter(v => v.optionId).length;
  const countFor = (oid) => votes.filter(v => v.optionId === oid).length;
  const textAnswers = votes.filter(v => (v.text || '').trim()).map(v => ({
    user: usersById[v.user], text: v.text,
  }));

  const pick = (oid) => {
    if (poll.closed) return;
    onVote(poll.id, { optionId: oid, text: myVote?.text || '' });
  };
  const saveText = () => {
    if (poll.closed) return;
    onVote(poll.id, { optionId: myVote?.optionId || '', text: text.trim() });
  };

  return (
    <div className={`ww-poll-card ${poll.closed ? 'closed' : ''}`}>
      <div className="ww-poll-q-row">
        <div className="ww-poll-q">{poll.question}</div>
        {admin && (
          <div className="ww-poll-admin">
            <button className="ww-mini-btn" onClick={() => onUpdate(poll.id, { closed: !poll.closed })}>
              {poll.closed ? 'Öffnen' : 'Schließen'}
            </button>
            <button className="ww-mini-btn red" onClick={() => onDelete(poll.id)}><Trash2 size={12} /></button>
          </div>
        )}
      </div>
      {poll.closed && <div className="ww-poll-closed-tag">GESCHLOSSEN</div>}

      <div className="ww-poll-opts">
        {options.map(o => {
          const c = countFor(o.id);
          const pct = total > 0 ? Math.round((c / total) * 100) : 0;
          const mine = myVote?.optionId === o.id;
          return (
            <button key={o.id} className={`ww-poll-opt ${mine ? 'mine' : ''}`} onClick={() => pick(o.id)} disabled={poll.closed}>
              <div className="ww-poll-opt-bar" style={{ width: `${pct}%` }} />
              <span className="ww-poll-opt-label">{mine ? '✓ ' : ''}{o.label}</span>
              <span className="ww-poll-opt-count">{c} · {pct}%</span>
            </button>
          );
        })}
      </div>

      {poll.allowText && (
        <div className="ww-poll-text">
          <label className="ww-label">DEINE ANTWORT (FREITEXT)</label>
          <div className="ww-poll-opt-row">
            <textarea className="ww-textarea" style={{ margin: 0 }} rows={2} value={text}
              onChange={e => setText(e.target.value)} disabled={poll.closed}
              placeholder="Schreib was du willst…" />
          </div>
          <button className={`ww-mini-btn ${text.trim() !== (myVote?.text || '') ? '' : 'disabled'}`}
            onClick={saveText} disabled={poll.closed || text.trim() === (myVote?.text || '')} style={{ marginTop: 6 }}>
            <Check size={12} /> Antwort speichern
          </button>
          {textAnswers.length > 0 && (
            <div className="ww-poll-answers">
              {textAnswers.map((a, i) => (
                <div key={i} className="ww-poll-answer">
                  <b>{a.user?.emoji || '🍺'} {a.user?.displayName || a.user?.email || '?'}:</b> {a.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function fmtClock(ms) {
  if (ms <= 0) return '0:00';
  const totalSec = ms / 1000;
  if (totalSec < 10) return totalSec.toFixed(1);
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Classic two-player chess clock. Pure local timer — nothing is persisted.
// Two stacked tap-zones (top one rotated 180° for the player sitting
// opposite). You tap your own side when you're done → the opponent's clock
// starts counting down.
function ChessClockView() {
  const [phase, setPhase] = useState('setup'); // 'setup' | 'play'
  const [minutes, setMinutes] = useState(5);
  const [increment, setIncrement] = useState(0); // Fischer increment (sec/move)
  const [topMs, setTopMs] = useState(0);
  const [bottomMs, setBottomMs] = useState(0);
  const [active, setActive] = useState(null); // 'top' | 'bottom' | null (not started)
  const [paused, setPaused] = useState(false);
  const lastRef = useRef(0);

  const flagged = topMs <= 0 ? 'top' : bottomMs <= 0 ? 'bottom' : null;
  const running = phase === 'play' && !!active && !paused && !flagged;

  useEffect(() => {
    if (!running) return;
    lastRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = now - lastRef.current;
      lastRef.current = now;
      if (active === 'top') setTopMs(v => Math.max(0, v - dt));
      else if (active === 'bottom') setBottomMs(v => Math.max(0, v - dt));
    }, 100);
    return () => clearInterval(id);
  }, [running, active]);

  const start = () => {
    const ms = Math.max(1, Number(minutes) || 1) * 60000;
    setTopMs(ms); setBottomMs(ms);
    setActive(null); setPaused(false);
    setPhase('play');
  };

  const tap = (side) => {
    if (phase !== 'play' || flagged || paused) return;
    if (active && active !== side) return; // not your turn
    const inc = (Number(increment) || 0) * 1000;
    if (inc > 0) {
      if (side === 'top') setTopMs(v => v + inc);
      else setBottomMs(v => v + inc);
    }
    setActive(side === 'top' ? 'bottom' : 'top');
  };

  const reset = () => { setPhase('setup'); setActive(null); setPaused(false); };
  const restart = () => {
    const ms = Math.max(1, Number(minutes) || 1) * 60000;
    setTopMs(ms); setBottomMs(ms); setActive(null); setPaused(false);
  };

  if (phase === 'setup') {
    const presets = [1, 3, 5, 10, 15, 30];
    return (
      <div className="ww-chess-setup">
        <p className="ww-muted" style={{ fontSize: 13, marginTop: -4 }}>
          Zwei Spieler, gegenüber. Wer fertig ist, tippt auf seine Seite — die Uhr des Gegners läuft.
        </p>
        <label className="ww-label">MINUTEN PRO SPIELER</label>
        <input className="ww-input" type="number" inputMode="numeric" min={1} max={180}
          value={minutes} onChange={e => setMinutes(e.target.value)} />
        <div className="ww-chess-presets">
          {presets.map(p => (
            <button key={p} type="button"
              className={`ww-mini-btn ${Number(minutes) === p ? 'active' : ''}`}
              onClick={() => setMinutes(p)}>{p} min</button>
          ))}
        </div>
        <label className="ww-label" style={{ marginTop: 14 }}>INKREMENT (SEK PRO ZUG, OPTIONAL)</label>
        <input className="ww-input" type="number" inputMode="numeric" min={0} max={60}
          value={increment} onChange={e => setIncrement(e.target.value)} />
        <button className="ww-big-cta green" onClick={start} style={{ marginTop: 18 }}>
          <Play size={20} /><span>Schachuhr starten</span>
        </button>
      </div>
    );
  }

  // Play phase = a fixed full-screen layer (portal to body) so it fits the
  // viewport exactly and never scrolls — like a real chess-clock app.
  return createPortal(
    <div className="ww-chess-fs">
      <button
        className={`ww-chess-zone top ${active === 'top' ? 'active' : ''} ${flagged === 'top' ? 'flag' : ''}`}
        onClick={() => tap('top')}
        disabled={!!flagged}
      >
        <span className="ww-chess-time">{fmtClock(topMs)}</span>
        {flagged === 'top' && <span className="ww-chess-lost">ZEIT ABGELAUFEN</span>}
        {!flagged && active === 'top' && <span className="ww-chess-hint">du bist dran — tippen wenn fertig</span>}
      </button>

      <div className="ww-chess-controls">
        <button className="ww-mini-btn" onClick={() => setPaused(p => !p)} disabled={!active || !!flagged}>
          {paused ? <Play size={13} /> : <Hourglass size={13} />} {paused ? 'Weiter' : 'Pause'}
        </button>
        <button className="ww-mini-btn" onClick={restart}>↺ Neu</button>
        <button className="ww-mini-btn red" onClick={reset}><X size={12} /> Beenden</button>
      </div>

      <button
        className={`ww-chess-zone bottom ${active === 'bottom' ? 'active' : ''} ${flagged === 'bottom' ? 'flag' : ''}`}
        onClick={() => tap('bottom')}
        disabled={!!flagged}
      >
        <span className="ww-chess-time">{fmtClock(bottomMs)}</span>
        {flagged === 'bottom' && <span className="ww-chess-lost">ZEIT ABGELAUFEN</span>}
        {!flagged && active === 'bottom' && <span className="ww-chess-hint">du bist dran — tippen wenn fertig</span>}
        {!flagged && active === null && <span className="ww-chess-hint">tippe nach deinem Zug</span>}
      </button>
    </div>,
    document.body
  );
}

function ConfirmDialog({ msg, title, destructive, okLabel, resolve }) {
  const yes = () => { _confirmSetState(null); resolve(true); };
  const no = () => { _confirmSetState(null); resolve(false); };
  // Dismiss on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') no(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="ww-confirm-overlay" onClick={no}>
      <div
        className="ww-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ww-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="ww-confirm-title" className="ww-confirm-title">{title}</div>
        <div className="ww-confirm-msg">{msg}</div>
        <div className="ww-confirm-btns">
          <button className="ww-confirm-cancel" onClick={no}>Abbrechen</button>
          <button className={`ww-confirm-ok ${destructive ? '' : 'amber'}`} onClick={yes}>
            {okLabel || (destructive ? 'Löschen' : 'OK')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Toast({ toast }) { return <div className="ww-toast" key={toast.id}>{toast.msg}</div>; }

function formatDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  } catch { return iso; }
}

// Compact date used inside a range (no weekday/year noise).
function formatDateShort(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: 'short' }).toUpperCase();
  } catch { return iso; }
}

// Human label for an event's timeframe. Open-ended (no dates) → "OHNE ENDE".
function formatEventDates(ev) {
  if (!ev) return '';
  const { date, endDate } = ev;
  if (!date && !endDate) return 'OHNE ENDE';
  if (date && endDate && endDate !== date) {
    return `${formatDateShort(date)} – ${formatDateShort(endDate)}`;
  }
  return formatDate(date || endDate);
}

