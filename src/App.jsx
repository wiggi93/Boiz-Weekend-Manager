import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Home, Target, Gamepad2, LayoutGrid, MessageCircle } from 'lucide-react';
import {
  pb, isSiteAdmin, isEventAdmin, login, register, logout, listAllEvents, getEvent, getEventSnapshot, createEvent,
  updateEvent, deleteEvent, listMyMemberships, listEventMembers, joinByCode, leaveEvent, kickMember, updateMembership,
  listMyInvites, acceptInvite, declineInvite, subscribeMyInvites, loadEventStats, setStatsBonus, resetEventStats,
  updateMyProfile, setUserRole, setUserApproved, setUserVerified, deleteUser, loadAllUsers, getJeopardy,
  updateJeopardy, ensureJeopardy, replaceJeopardyQuestion, startJeopardyRound, listCompetitions, createCompetition,
  updateCompetition, deleteCompetition, listMatches, createMatch, updateMatch, deleteMatch, getKitty, updateKitty,
  ensureKitty, getSchnelleFragen, updateSchnelleFragen, ensureSchnelleFragen, getGgGames, getSwGames, getPartyGames,
  getWzGames, getSchedule, updateSchedule, ensureSchedule, listPolls, createPoll, updatePoll, deletePoll,
  listPollVotes, castVote, listChallenges, createChallenge, createGroupChallenge, updateChallenge, deleteChallenge,
  listChallengeVotes, castChallengeVote, uploadChallengePhoto, listChallengeEntries, updateChallengeEntry,
  uploadChallengeEntryPhoto, setCouple, listMessages, listDms, subscribeDms, sendMessage, deleteMessage,
  reactMessage, getPeople, friendAction, subscribeFriends, listInbox, markInboxRead,
  deleteInboxItem, subscribeInbox, ensurePushSubscription, subscribeEvent, subscribeMyMemberships, onRealtimeWedge,
} from './api.js';
import { moduleById, GAME_MODULES } from './modules.js';
import { isFlagsCategory, pickFlagRound } from './flagsBank.js';
import {
  chatKeyOf, NO_PEOPLE, loadGroupRead, saveGroupRead, loadDmRead, saveDmRead, stashSharedLink, takeSharedLink,
} from './lib/chat.js';
import { failText, msgTime } from './lib/format.js';
import { isJeoColorCat, PARTY_KINDS, partyInfo } from './lib/points.js';
import {
  TopBar, NavStack, EventSwitcher, TabBar, MORE_TITLES, MORE_PAGES, GAME_PAGES, TAB_TITLES, NAV_INIT,
} from './shell.jsx';
import { CouplesContext, couplesOf } from './teams.jsx';
import {
  _initConfirm, appConfirm, BootScreen, PageHeader, ModuleSettingsDrawer, NotAllowed, ConfirmDialog, Toast,
} from './ui.jsx';
import { ChallengesView } from './views/Challenges.jsx';
import { ChatView } from './views/Chat.jsx';
import { FriendsView } from './views/Friends.jsx';
import { InboxPanel } from './views/Inbox.jsx';
import { Lobby } from './views/Lobby.jsx';
import { StartView } from './views/Start.jsx';
import { GamesView, MoreView } from './views/Tabs.jsx';
import { lazyView, preloadViews } from './lazyView.jsx';
import './App.css';

stashSharedLink();

// Loaded on demand (and preloaded once the app is idle).
const OnboardingGate = lazyView(() => import('./views/Auth.jsx'), 'OnboardingGate');
const ResetPasswordScreen = lazyView(() => import('./views/Auth.jsx'), 'ResetPasswordScreen');
const VerifyConfirmScreen = lazyView(() => import('./views/Auth.jsx'), 'VerifyConfirmScreen');
const AuthScreen = lazyView(() => import('./views/Auth.jsx'), 'AuthScreen');
const WaitingScreen = lazyView(() => import('./views/Waiting.jsx'), 'WaitingScreen');
const TeamSplitView = lazyView(() => import('./views/TeamSplit.jsx'), 'TeamSplitView');
const JeopardyView = lazyView(() => import('./games/Jeopardy.jsx'), 'JeopardyView');
const JeopardyLiveSettings = lazyView(() => import('./games/Jeopardy.jsx'), 'JeopardyLiveSettings');
const KittyView = lazyView(() => import('./views/Kitty.jsx'), 'KittyView');
const SchnelleFragenView = lazyView(() => import('./games/SchnelleFragen.jsx'), 'SchnelleFragenView');
const ScheduleView = lazyView(() => import('./views/Schedule.jsx'), 'ScheduleView');
const CompetitionsView = lazyView(() => import('./games/Competitions.jsx'), 'CompetitionsView');
const CrewView = lazyView(() => import('./views/Crew.jsx'), 'CrewView');
const GleichGedachtView = lazyView(() => import('./games/GleichGedacht.jsx'), 'GleichGedachtView');
const StichwortView = lazyView(() => import('./games/Stichwort.jsx'), 'StichwortView');
const WortzirkusView = lazyView(() => import('./games/Wortzirkus.jsx'), 'WortzirkusView');
const SkalaView = lazyView(() => import('./games/Skala.jsx'), 'SkalaView');
const ImposterView = lazyView(() => import('./games/Imposter.jsx'), 'ImposterView');
const UserDetailDrawer = lazyView(() => import('./views/UserDetail.jsx'), 'UserDetailDrawer');
const ProfileView = lazyView(() => import('./views/Profile.jsx'), 'ProfileView');
const InviteView = lazyView(() => import('./views/Settings.jsx'), 'InviteView');
const EventSettingsView = lazyView(() => import('./views/Settings.jsx'), 'EventSettingsView');
const PollsView = lazyView(() => import('./views/Polls.jsx'), 'PollsView');
const ChessClockView = lazyView(() => import('./views/ChessClock.jsx'), 'ChessClockView');

// ============================================================
// Root
// ============================================================

// An arriving message replaces its optimistic tmp- twin; reactions and
// deletions are applied in place.
function applyMessage(setter, ev) {
  const rec = ev.record;
  setter(prev => {
    if (ev.action === 'delete') return prev.filter(x => x.id !== rec.id);
    const i = prev.findIndex(x => x.id === rec.id);
    if (i !== -1) { const copy = [...prev]; copy[i] = { ...copy[i], ...rec }; return copy; }
    if (ev.action === 'update') return prev;
    const t = prev.findIndex(x => String(x.id).startsWith('tmp-') && !x.failed && x.sender === rec.sender && (x.to || '') === (rec.to || '') && x.text === rec.text);
    const twin = t === -1 ? null : prev[t];
    return [...prev.filter((_, k) => k !== t), twin?.localPhoto ? { ...rec, localPhoto: twin.localPhoto } : rec];
  });
}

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
  const keepLobbyRef = useRef(false); // launched by a link that belongs to the lobby
  const eventIdRef = useRef(null);
  useEffect(() => { eventIdRef.current = currentEventId; }, [currentEventId]);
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
  const [dms, setDms] = useState([]); // direct messages, across all events
  const [people, setPeople] = useState(NO_PEOPLE); // friends, requests, people from shared events
  const [groupRead, setGroupRead] = useState(0); // last read (ms) on this device: this event's group chat …
  const [dmRead, setDmRead] = useState({}); // … and { userId: ms } per direct conversation
  const [lobbyThread, setLobbyThread] = useState(null); // open conversation outside of an event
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

  useEffect(() => { if (booted) preloadViews(); }, [booted]);

  // Launching the app lands in the event you last had open while it's running;
  // leaving to the overview forgets it.
  const launchedRef = useRef(false);
  useEffect(() => {
    if (!booted || !me?.id) return;
    const key = `boiz_last_event_${me.id}`;
    try {
      if (!launchedRef.current) {
        launchedRef.current = true;
        const last = localStorage.getItem(key);
        if (!currentEventId && last && !keepLobbyRef.current && myMemberships.some(m => m.expand?.event?.id === last && m.expand.event.active)) { setCurrentEventId(last); return; }
      }
      if (currentEventId) localStorage.setItem(key, currentEventId); else localStorage.removeItem(key);
    } catch (_) {}
  }, [booted, me?.id, currentEventId, myMemberships]);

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
    const title = isStart ? 'Es geht los 🪩' : 'Kurze Pause';
    const body = isStart
      ? `„${eventName}“ läuft. Komm rein!`
      : `„${eventName}“ macht Pause. Alle Punkte bleiben.`;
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
        // Direct messages and friends exist in and outside of an event: stay
        // where we are.
        const who = params.get('chat');
        if ((goto === 'chat' && who) || goto === 'friends') {
          if (eventIdRef.current) openSection(goto, goto === 'chat' ? who : null);
          else { setLobbyView(goto); setLobbyThread(goto === 'chat' ? who : null); }
          return true;
        }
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
      keepLobbyRef.current = true;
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
      setMessages((snap.messages || []).filter(m => !m.to));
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
    if (collection === 'messages') { applyMessage(setMessages, ev); return; }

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
    if (landed && prev.by === me?.id) showToast('Die Jeopardy-Runde ist fertig 🎤');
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
  const onNotifClear = () => {
    const ids = inbox.map(n => n.id);
    setInbox([]);
    Promise.all(ids.map(id => deleteInboxItem(id).catch(() => null)));
  };
  const onNotifDelete = async (id) => {
    setInbox(prev => prev.filter(x => x.id !== id));
    try { await deleteInboxItem(id); } catch (_) {}
  };

  // ---- Friends + direct messages: independent of the open event ----
  const refreshPeople = useCallback(async () => {
    if (!pb.authStore.isValid) { setPeople(NO_PEOPLE); return; }
    try { setPeople(await getPeople()); } catch (_) {}
  }, []);
  const refreshDms = useCallback(async () => {
    if (!pb.authStore.isValid) { setDms([]); return; }
    try { const list = await listDms(); setDms(prev => [...list, ...prev.filter(m => m.failed)]); } catch (_) {}
  }, []);
  useEffect(() => { refreshPeople(); }, [refreshPeople, me?.id, myMemberships.length, eventMembers.length]);
  useEffect(() => { refreshDms(); setDmRead(me?.id ? loadDmRead(me.id) : {}); }, [refreshDms, me?.id, rtEpoch]);
  useEffect(() => {
    if (!me?.id) return undefined;
    const subs = [subscribeFriends(() => refreshPeople()), subscribeDms((ev) => applyMessage(setDms, ev))];
    return () => { subs.forEach(p => p.then(fn => { try { fn(); } catch (_) {} })); };
  }, [me?.id, rtEpoch, refreshPeople]);

  // ---- Chat: unread per conversation, remembered per device ----
  useEffect(() => { setGroupRead(currentEventId && me?.id ? loadGroupRead(currentEventId, me.id) : 0); }, [currentEventId, me?.id]);
  const chatUnreadBy = useMemo(() => {
    const out = {};
    if (!me?.id) return out;
    for (const m of messages) if (m.sender !== me.id && msgTime(m) > groupRead) out.all = (out.all || 0) + 1;
    for (const m of dms) if (m.sender !== me.id && msgTime(m) > (dmRead[m.sender] || 0)) out[m.sender] = (out[m.sender] || 0) + 1;
    return out;
  }, [messages, dms, groupRead, dmRead, me?.id]);
  const chatUnread = Object.values(chatUnreadBy).reduce((a, b) => a + b, 0);
  const { all: _group, ...dmUnreadBy } = chatUnreadBy;
  // Reading a conversation keeps it read while new messages stream in.
  const chatMessages = useMemo(() => [...messages, ...dms], [messages, dms]);
  const threadOnScreen = currentEventId ? (view === 'chat' ? chatOpen : null) : (lobbyView === 'chat' ? lobbyThread : null);
  useEffect(() => {
    if (!threadOnScreen || !me?.id) return;
    const group = threadOnScreen === 'all';
    const last = (group ? messages : dms).reduce((t, m) => (group || chatKeyOf(m, me.id) === threadOnScreen ? Math.max(t, msgTime(m)) : t), 0);
    if (!last) return;
    if (group) { if (last > groupRead) { setGroupRead(last); saveGroupRead(currentEventId, me.id, last); } return; }
    if (last > (dmRead[threadOnScreen] || 0)) { const next = { ...dmRead, [threadOnScreen]: last }; setDmRead(next); saveDmRead(me.id, next); }
  }, [threadOnScreen, messages, dms, groupRead, dmRead, currentEventId, me?.id]);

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
      try { await login(email, password); showToast('Schön, dass du da bist 🪩'); return; }
      catch (e) {
        lastErr = e;
        const status = e?.status || 0;
        if (status === 400 || status === 403) throw e; // credential/verify error — don't retry
        await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    throw lastErr;
  };
  const onRegister = async (data) => { await register(data); showToast('Fast fertig. Bestätige noch deine E-Mail.'); };
  // Re-fetch the auth record so the onboarding gate flips to ✓ live when the
  // email gets confirmed or an admin approves (no manual reload).
  const refreshAuth = useCallback(async () => {
    try { await pb.collection('users').authRefresh(); } catch (_) {}
  }, []);
  const onLogout = () => {
    logout(); setCurrentEventId(null); setMyMemberships([]);
    navReset(); setLobbyView('list'); setAuthView('login');
    showToast('Abgemeldet. Bis bald 👋');
  };

  const onJoin = async (code) => {
    const ev = await joinByCode(code);
    await refreshMemberships();
    setCurrentEventId(ev.id); navReset(); setLobbyView('list');
    showToast(`Du bist bei „${ev.name}“ dabei`);
  };
  const onAcceptInvite = async (invite) => {
    try {
      await acceptInvite(invite);
      setMyInvites(prev => prev.filter(i => i.id !== invite.id));
      await refreshMemberships();
      setCurrentEventId(invite.event); navReset(); setLobbyView('list');
      showToast('Du bist dabei 🪩');
    } catch (e) { showToast(failText(e)); }
  };
  const onDeclineInvite = async (inviteId) => {
    setMyInvites(prev => prev.filter(i => i.id !== inviteId));
    try { await declineInvite(inviteId); } catch (_) {}
  };

  const onCreateEvent = async (data) => {
    const ev = await createEvent(data);
    await refreshMemberships();
    setCurrentEventId(ev.id); setLobbyView('list');
    setNav({ tab: 'more', stacks: { ...NAV_INIT.stacks, more: [{ p: 'invite' }] } });
    showToast('Event angelegt. Wen lädst du ein?');
  };

  const onSaveEvent = async (patch, { quiet = false } = {}) => {
    const cur = eventRef.current;
    if (!cur) return;
    const nextEv = { ...cur, ...patch };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    try { await updateEvent(cur.id, patch); if (!quiet) showToast('Gespeichert ✓'); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };

  const onToggleActive = async () => {
    const cur = eventRef.current;
    if (!cur) return;
    const next = !cur.active;
    const nextEv = { ...cur, active: next };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    showToast(next ? 'Das Event läuft' : 'Das Event ist pausiert');
    try { await updateEvent(cur.id, { active: next }); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };

  const onToggleModule = async (id) => {
    const cur = eventRef.current;
    if (!cur) return;
    const mods = cur.modules || [];
    const nextMods = mods.includes(id) ? mods.filter(x => x !== id) : [...mods, id];
    const nextEv = { ...cur, modules: nextMods };
    eventRef.current = nextEv; setCurrentEvent(nextEv);
    try { await updateEvent(cur.id, { modules: nextMods }); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };

  const onResetCounters = async () => {
    if (!currentEvent) return;
    if (!await appConfirm('Alle Wettkampf-Ergebnisse und Bonuspunkte in diesem Event werden gelöscht. Das lässt sich nicht rückgängig machen.', { title: 'Ergebnisse löschen?', okLabel: 'Löschen' })) return;
    try {
      const ids = matches.map(m => m.id);
      setMatches([]);
      setStatsMap(prev => {
        const next = {};
        for (const k of Object.keys(prev)) next[k] = { ...prev[k], bonus: 0 };
        return next;
      });
      await Promise.all([resetEventStats(currentEvent.id), ...ids.map(id => deleteMatch(id))]);
      showToast('Ergebnisse gelöscht');
    } catch (e) {
      console.warn('reset', e);
      showToast(failText(e, 'Löschen hat nicht geklappt'));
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
    } catch (e) { showToast(failText(e)); }
  };

  const onSaveProfile = async (patch) => {
    await updateMyProfile(me.id, patch);
    showToast('Profil gespeichert ✓');
  };
  const onSaveNotifPrefs = async (prefs) => {
    try { await updateMyProfile(me.id, { notifPrefs: prefs }); }
    catch (_) { showToast('Nicht gespeichert. Versuch es noch mal.'); }
  };

  // ---- Chat ----
  const listFor = (m) => (m.to ? setDms : setMessages);
  const onSendMessage = async (to, text, photo = null) => {
    if (!text && !photo) return;
    const tmp = {
      id: `tmp-${Date.now()}-${Math.random()}`, event: to ? '' : currentEventId, sender: me.id, to: to || '', text, created: new Date().toISOString(),
      ...(photo ? { file: photo, localPhoto: URL.createObjectURL(photo) } : {}),
    };
    const setList = listFor(tmp);
    setList(prev => [...prev, tmp]);
    try {
      const rec = await sendMessage({ eventId: tmp.event, to, text, photo });
      setList(prev => {
        const rest = prev.filter(x => x.id !== tmp.id && x.id !== rec.id);
        return [...rest, tmp.localPhoto ? { ...rec, localPhoto: tmp.localPhoto } : rec];
      });
    } catch (e) {
      setList(prev => prev.map(x => x.id === tmp.id ? { ...x, failed: true } : x));
      showToast(e?.status === 400 && e?.response?.message ? e.response.message : 'Nicht gesendet. Tipp auf die Nachricht, um es noch mal zu versuchen.');
    }
  };
  const onRetryMessage = (m) => {
    listFor(m)(prev => prev.filter(x => x.id !== m.id));
    onSendMessage(m.to, m.text, m.file || null);
  };
  const onDeleteMessage = async (m) => {
    const setList = listFor(m);
    setList(prev => prev.filter(x => x.id !== m.id));
    if (String(m.id).startsWith('tmp-')) return;
    try { await deleteMessage(m.id); }
    catch (_) { setList(prev => [...prev, m].sort((x, y) => msgTime(x) - msgTime(y))); showToast('Löschen hat nicht geklappt'); }
  };
  const onReactMessage = async (m, emoji) => {
    const setList = listFor(m);
    const put = (reactions) => setList(prev => prev.map(x => x.id === m.id ? { ...x, reactions } : x));
    const next = { ...(m.reactions || {}) };
    if (next[me.id] === emoji) delete next[me.id]; else next[me.id] = emoji;
    put(next);
    try { put((await reactMessage(m.id, emoji)).reactions); }
    catch (_) { put(m.reactions || {}); showToast('Das hat nicht geklappt'); }
  };

  // ---- Friends ----
  const onFriend = async (action, uid) => {
    try {
      const r = await friendAction(action, uid);
      if (r.status === 'sent') showToast('Anfrage verschickt 👋');
      else if (r.status === 'accepted') showToast('Ihr seid jetzt befreundet 🤝');
      await refreshPeople();
    } catch (e) { showToast(e?.response?.message || 'Das hat nicht geklappt'); }
  };

  // A shared link (join code or friend request) opened on this device, maybe
  // before the account existed.
  const ready = booted && !!me?.id && !!me.verified && (!!me.approved || me.role === 'admin');
  useEffect(() => {
    if (!ready) return;
    const link = takeSharedLink();
    if (!link) return;
    (async () => {
      if (link.code) {
        try { await onJoin(link.code); } catch (_) { showToast('Der Code aus dem Link passt zu keinem Event'); }
      }
      if (link.friend && link.friend !== me.id) {
        let who = null;
        try { who = await pb.collection('users').getOne(link.friend, { requestKey: null }); } catch (_) {}
        if (!who) { showToast('Der Freundes-Link passt zu keinem Konto'); return; }
        if (await appConfirm(`${who.displayName || 'Dieser Person'} eine Freundschaftsanfrage schicken?`, { title: 'Anfrage schicken?', destructive: false, okLabel: 'Anfragen' })) onFriend('request', who.id);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // ---- Polls ----
  const onPollCreate = async ({ question, options, allowText }) => {
    try {
      await createPoll({
        event: currentEventId, question, options,
        allowText: !!allowText, closed: false,
        createdBy: me.id,
      });
      showToast('Umfrage läuft');
    } catch (e) { showToast(failText(e)); }
  };
  const onPollUpdate = async (id, patch) => {
    setPolls(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p));
    try { await updatePoll(id, patch); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };
  const onPollDelete = async (id) => {
    if (!(await appConfirm('Alle Stimmen gehen verloren.', { title: 'Umfrage löschen?' }))) return;
    try { await deletePoll(id); setPolls(prev => prev.filter(p => p.id !== id)); showToast('Umfrage gelöscht'); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); }
  };
  const onVote = async (pollId, vote) => {
    // optimistic local upsert
    setPollVotes(prev => {
      const idx = prev.findIndex(v => v.poll === pollId && v.user === me.id);
      if (idx === -1) return [...prev, { id: `tmp-${pollId}`, poll: pollId, user: me.id, ...vote }];
      const copy = [...prev]; copy[idx] = { ...copy[idx], ...vote }; return copy;
    });
    try { await castVote(pollId, vote); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
        showToast(`Challenge an ${takers.length} Leute gestellt 🎯`);
        return;
      }
      const targets = (toUsers || []).filter(Boolean);
      if (targets.length === 0) return;
      await createChallenge({ eventId: currentEventId, toUser: targets[0], text, reward, secret, isPhoto });
      showToast(secret ? '🤫 Geheime Challenge gestellt' : 'Challenge gestellt 🎯');
    } catch (e) { showToast(failText(e)); }
  };
  const onChallengeResolve = async (id, patch) => {
    setChallenges(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
    try { await updateChallenge(id, patch); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };
  const onChallengeDelete = async (id) => {
    if (!(await appConfirm('Sie verschwindet für alle, samt Punkten.', { title: 'Challenge löschen?' }))) return;
    try { await deleteChallenge(id); setChallenges(prev => prev.filter(c => c.id !== id)); showToast('Challenge gelöscht'); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); }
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
    catch (e) { showToast('Deine Stimme kam nicht an. Versuch es noch mal.'); listChallengeVotes(currentEventId).then(setChallengeVotes).catch(() => {}); }
  };
  const onChallengePhoto = async (challengeId, file) => {
    try {
      const rec = await uploadChallengePhoto(challengeId, file);
      setChallenges(prev => prev.map(c => c.id === challengeId ? { ...c, photo: rec.photo } : c));
      showToast('Fotobeweis hochgeladen 📸');
    } catch (e) { showToast(failText(e, 'Das Foto kam nicht an')); }
  };
  // ---- Group-challenge entries (per participant) ----
  const onEntryResolve = async (id, patch) => {
    setChallengeEntries(prev => prev.map(en => en.id === id ? { ...en, ...patch } : en));
    try { await updateChallengeEntry(id, patch); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };
  // Uploading the proof reports the entry in the same step.
  const onEntryPhoto = async (entryId, file) => {
    try {
      const open = (challengeEntries.find(en => en.id === entryId)?.status || 'pending') === 'pending';
      const rec = await uploadChallengeEntryPhoto(entryId, file, open);
      setChallengeEntries(prev => prev.map(en => en.id === entryId ? { ...en, photo: rec.photo, status: rec.status } : en));
      showToast(open ? 'Foto ist da, Challenge gemeldet 📸' : 'Foto ausgetauscht 📸');
    } catch (e) { showToast(failText(e, 'Das Foto kam nicht an')); }
  };

  // ---- Couples ----
  const couples = useMemo(() => couplesOf(currentEvent, eventMembers), [currentEvent?.couples, eventMembers]);
  const onSetCouple = async (user, partner) => {
    try {
      const list = await setCouple(currentEventId, user, partner);
      if (eventRef.current) { const ev = { ...eventRef.current, couples: list }; eventRef.current = ev; setCurrentEvent(ev); }
      return true;
    } catch (e) { showToast(e?.message || 'Das hat nicht geklappt. Versuch es noch mal.'); return false; }
  };

  // ---- Host: manual point adjustment ----
  const onSetBonus = async (statsId, userId, bonus) => {
    if (!statsId) { showToast('Für diese Person gibt es hier noch keine Punkte'); return; }
    setStatsMap(m => ({ ...m, [userId]: { ...(m[userId] || {}), bonus } }));
    try { await setStatsBonus(statsId, bonus); }
    catch (e) { showToast(failText(e)); refreshCurrentEvent(); }
  };

  // Event-specific wishes saved on my membership row for the current event.
  const onSaveMyWishes = async (patch) => {
    const mine = eventMembers.find(m => m.expand?.user?.id === me.id || m.user === me.id);
    if (!mine) { showToast('Du bist in diesem Event nicht dabei'); return; }
    // optimistic
    setEventMembers(prev => prev.map(m => m.id === mine.id ? { ...m, ...patch } : m));
    try { await updateMembership(mine.id, patch); showToast('Wünsche gespeichert ✓'); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
    catch (e) { console.warn('jeopardy update', e); showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
      if (res?.instant) showToast('Die Runde ist startklar ⚡');
      else showToast('Fragen werden geschrieben. Du bekommst Bescheid, wenn die Runde fertig ist.');
      const fresh = await getJeopardy(currentEventId).catch(() => null);
      if (fresh) { jeopardyRef.current = fresh; setJeopardy(fresh); }
    } catch (e) {
      showToast(failText(e, 'Die Runde konnte nicht starten'));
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
    catch (e) { console.warn('kitty update', e); showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
    catch (e) { console.warn('schnelle update', e); showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
    catch (e) { console.warn('schedule update', e); showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };

  // ---- Wettkämpfe ----
  const onCompetitionCreate = async (data) => {
    try {
      const rec = await createCompetition({ eventId: currentEventId, ...data });
      setCompetitions(prev => prev.some(c => c.id === rec.id) ? prev : [...prev, rec]);
      return rec;
    } catch (e) { showToast(failText(e)); return null; }
  };
  const onCompetitionPatch = async (id, patch) => {
    setCompetitions(prev => prev.map(c => c.id === id ? { ...c, ...patch } : c));
    try { await updateCompetition(id, patch); }
    catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
  };
  const onCompetitionDelete = async (id) => {
    const comp = competitions.find(c => c.id === id);
    if (!await appConfirm(`„${comp?.name || 'Wettkampf'}“ samt allen Ergebnissen löschen?`, { title: 'Wettkampf löschen?', okLabel: 'Löschen' })) return false;
    setCompetitions(prev => prev.filter(c => c.id !== id));
    setMatches(prev => prev.filter(m => m.competition !== id));
    try { await deleteCompetition(id); showToast('Wettkampf gelöscht'); return true; }
    catch (e) { showToast('Löschen hat nicht geklappt. Versuch es noch mal.'); refreshCurrentEvent(); return false; }
  };
  // Optimistic: the result shows instantly under a temp id and is swapped for
  // the server record when it lands (or rolled back on failure).
  const onMatchSave = async (compId, data, editId = null) => {
    if (editId) {
      setMatches(prev => prev.map(m => m.id === editId ? { ...m, ...data } : m));
      try { await updateMatch(editId, data); showToast('Ergebnis geändert ✓'); }
      catch (e) { showToast('Nicht gespeichert. Versuch es noch mal.'); refreshCurrentEvent(); }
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
      showToast(failText(e));
    }
  };
  const onMatchDelete = async (id) => {
    if (!await appConfirm('Die Punkte daraus verschwinden.', { title: 'Ergebnis löschen?', okLabel: 'Löschen' })) return;
    const before = matches;
    setMatches(prev => prev.filter(m => m.id !== id));
    try { await deleteMatch(id); }
    catch (e) { setMatches(before); showToast('Löschen hat nicht geklappt. Versuch es noch mal.'); }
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

  const admin = !!currentEvent && isEventAdmin(me, currentEvent);
  const usersById = { ...people.users };
  for (const m of eventMembers) if (m.expand?.user) usersById[m.expand.user.id] = m.expand.user;
  usersById[me.id] = me;
  const notifPanel = notifOpen ? (
    <InboxPanel
      items={inbox} fresh={inboxFresh} usersById={usersById}
      eventNames={Object.fromEntries(myMemberships.filter(m => m.expand?.event).map(m => [m.expand.event.id, m.expand.event.name]))}
      currentEvent={currentEventId ? currentEvent : null} admin={admin && !!currentEventId}
      invites={myInvites} incoming={people.incoming}
      onAcceptInvite={onAcceptInvite} onDeclineInvite={onDeclineInvite} onFriend={onFriend}
      onSettings={() => { setNotifOpen(false); if (currentEventId) openSection('profile'); else setLobbyView('profile'); }}
      onClose={() => setNotifOpen(false)} onOpen={onNotifClick} onDelete={onNotifDelete} onClear={onNotifClear}
    />
  ) : null;

  if (!currentEventId) {
    return (
      <div className="ww-app">
        {notifPanel}
        <Lobby
          people={people} usersById={usersById} dms={dms} unreadBy={dmUnreadBy} thread={lobbyThread} setThread={setLobbyThread}
          onSend={onSendMessage} onRetry={onRetryMessage} onReact={onReactMessage} onDeleteMessage={onDeleteMessage} onFriend={onFriend}
          notifUnread={inboxUnread} onOpenNotifs={openNotifs} scrollMemo={scrollMemo} onSavePrefs={onSaveNotifPrefs}
          me={me} memberships={myMemberships} allEvents={allEvents} allUsers={allUsers}
          view={lobbyView} setView={setLobbyView}
          invites={myInvites} onAcceptInvite={onAcceptInvite} onDeclineInvite={onDeclineInvite}
          onPick={(id) => { setCurrentEventId(id); navReset(); }}
          onJoin={onJoin} onCreate={onCreateEvent} onLogout={onLogout}
          onSaveProfile={onSaveProfile}
          onDeleteEvent={async (id) => {
            if (!await appConfirm('Chat, Punkte, Fotos und Spiele sind dann für alle weg.', { title: 'Event löschen?' })) return;
            try { await deleteEvent(id); await refreshAllEvents(); showToast('Event gelöscht'); }
            catch (e) { showToast(failText(e, 'Löschen hat nicht geklappt')); }
          }}
          onToggleActiveAdmin={async (id, next) => {
            await updateEvent(id, { active: next }); await refreshAllEvents();
          }}
          onSetUserRole={async (id, role) => {
            // Optimistic: update the row immediately so the picker reflects the click
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, role } : u));
            try {
              await setUserRole(id, role);
              showToast(`Rolle geändert: ${{ member: 'Gast', host: 'Host', admin: 'Admin' }[role]}`);
              await refreshAllUsers();
            } catch (e) {
              showToast(failText(e));
              await refreshAllUsers();
            }
          }}
          onSetUserApproved={async (id, approved) => {
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, approved } : u));
            try {
              await setUserApproved(id, approved);
              showToast(approved ? 'Freigeschaltet ✓' : 'Nicht mehr freigeschaltet');
              await refreshAllUsers();
            } catch (e) {
              showToast(failText(e));
              await refreshAllUsers();
            }
          }}
          onSetUserVerified={async (id, verified) => {
            setAllUsers(prev => prev.map(u => u.id === id ? { ...u, verified } : u));
            try {
              await setUserVerified(id, verified);
              showToast(verified ? 'E-Mail bestätigt ✓' : 'E-Mail gilt nicht mehr als bestätigt');
              await refreshAllUsers();
            } catch (e) {
              showToast(failText(e));
              await refreshAllUsers();
            }
          }}
          onDeleteUser={async (id) => {
            if (!await appConfirm('Das Konto verschwindet mit allen Punkten aus allen Events.', { title: 'Konto löschen?' })) return;
            try {
              await deleteUser(id);
              showToast('Konto gelöscht');
              await refreshAllUsers();
            } catch (e) {
              showToast(failText(e));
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

  const modules = currentEvent.modules || [];

  const exitEvent = () => { setSwitcherOpen(false); setCurrentEventId(null); navReset(); setLobbyView('list'); setLobbyThread(null); };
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
    event: currentEvent, admin, onOpenSettings: () => openSection('settings'), notifUnread: inboxUnread, onOpenNotifs: openNotifs,
    onOpenSwitcher: () => setSwitcherOpen(o => !o), switcherOpen, switcherDot: otherEventsUnread,
  };

  // Not started yet: guests get the countdown, challenges ("photo from the way
  // there"), the chat and the planning pages, but no games.
  const waiting = !currentEvent.active && !admin;
  const tabs = [
    { k: 'start', label: 'Start', icon: <Home size={23} /> },
    ...(waiting ? [] : [{ k: 'games', label: 'Spiele', icon: <Gamepad2 size={23} />, dot: gamesUnread }]),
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
    if (p === 'friends') return <FriendsView me={me} people={people} onAct={onFriend} onChat={(id) => openSection('chat', id)} />;
    if (p === 'invite') return <InviteView event={currentEvent} admin={admin} />;
    if (p === 'profile') return <ProfileView me={me} onSave={onSaveProfile} onSavePrefs={onSaveNotifPrefs} onLogout={onLogout} />;
    if (p === 'settings') return admin
      ? <EventSettingsView
          event={currentEvent} me={me} members={eventMembers}
          onSave={onSaveEvent} onToggleActive={onToggleActive}
          onResetCounters={onResetCounters}
          onDeleteEvent={async () => {
            if (!await appConfirm('Chat, Punkte, Fotos und Spiele sind dann für alle weg.', { title: 'Event löschen?' })) return;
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
              showToast(failText(e, 'Löschen hat nicht geklappt'));
            }
          }}
          onKickMember={async (memberId) => {
            if (!await appConfirm('Die Person kann mit dem Code wieder beitreten.', { title: 'Aus dem Event entfernen?', okLabel: 'Entfernen' })) return;
            try { await kickMember(memberId); showToast('Entfernt'); }
            catch (e) { showToast(failText(e)); }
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
              showToast(makeHost ? 'Ist jetzt Host in diesem Event 👑' : 'Ist kein Host mehr');
            } catch (e) {
              showToast(failText(e));
              refreshCurrentEvent();
            }
          }}
        />
      : <NotAllowed onBack={navPop} />;
    return null;
  };

  // Root page of each tab (with its own large title).
  const renderRoot = (t) => {
    if (waiting && !['chat', 'more', 'challenges'].includes(t)) return (
      <WaitingScreen event={currentEvent} me={me} polls={polls} pollVotes={pollVotes} onVote={onVote} schedule={schedule}
        challenges={modules.includes('challenges') ? challenges : []} challengeEntries={challengeEntries} onGo={openSection} />
    );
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
        me={me} event={currentEvent} members={eventMembers} usersById={usersById} people={people} messages={chatMessages}
        unreadBy={chatUnreadBy} open={chatOpen} onOpen={(k) => navPush({ p: 'thread', id: k })} onBack={navPop}
        onSend={onSendMessage} onRetry={onRetryMessage} onReact={onReactMessage} onDelete={onDeleteMessage} onFriends={() => openPage('friends')}
      />
    );
    if (t === 'more') return (
      <MoreView me={me} admin={admin} members={eventMembers} onOpen={openPage}
        isUnread={isUnread} requests={people.incoming.length} onLeave={currentEvent.createdBy === me.id ? null : onLeaveEvent} />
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
  const stackPages = navStack.filter(r => r.p !== 'thread' && !(waiting && GAME_PAGES.includes(r.p)));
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
        <ModuleSettingsDrawer title="🎤 Jeopardy" onClose={() => setModuleSettingsOpen(null)}>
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
