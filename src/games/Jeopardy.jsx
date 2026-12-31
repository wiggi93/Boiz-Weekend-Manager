import { useState, useEffect, useRef, useMemo, useContext } from 'react';
import { Check, Trophy, Plus, X, RotateCcw, Eye, Trash2, Flag, ChevronRight, Play, Dice5 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { flagEmoji } from '../flagsBank.js';
import { pickCompliment } from '../compliments.js';
import { getJeopardyCategories } from '../api.js';
import { JeoColorResult, JeoColorRound, JeoPicturesCard } from './JeopardyColors.jsx';
import {
  qPoints, jeopardyTeamOf, jeopardyRawScores, jeoRoundTeams, jeopardyRoundScores, jeopardyRoundTeamScores,
  computeJeopardyPoints, JEO_GEN_STALE_MS, jeoCatName, isJeoQuoteCat,
} from '../lib/points.js';
import { CouplesContext, dealTeams, coupleTeams, CoupleModeSeg } from '../teams.jsx';
import { appConfirm, ModuleHeader, StatPill, rankBadge, ModuleSettingsDrawer, ENTRANT_PALETTE } from '../ui.jsx';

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
            <div className="ww-label" style={{ marginTop: ci ? 10 : 0 }}>{ci ? 'Board 2, doppelte Punkte' : 'Board 1'}</div>
          )}
          <div className="ww-jeo-recap-cat-name">{jeoCatName(c)}</div>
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
  return (
    <>
      <div className="ww-jeo-question">{q.q}</div>
      {isJeoQuoteCat(q?.category) && <div className="jq-who">Von wem ist das?</div>}
    </>
  );
}

// Remote mode: the dran player types their answer here; it's broadcast to the
// others to judge.
function JeoTypeAnswer({ onSubmit }) {
  const [text, setText] = useState('');
  const valid = text.trim().length >= 1;
  return (
    <div style={{ marginTop: 10 }}>
      <label className="ww-label">🤫 Deine Antwort</label>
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

export function JeopardyView({ me, jeopardy, members, admin, active, onPatch, onOpenSettings, onJeopardyRegenerate, onStartRound }) {
  const [expandedRound, setExpandedRound] = useState(null); // round id whose board is expanded in history
  const [compliment, setCompliment] = useState(null); // spicy-mode popup text
  const [regenBusy, setRegenBusy] = useState(false); // regenerating the open question
  // My last verdict, undoable for a few seconds ("Falsch gewertet · Rückgängig").
  const [undo, setUndo] = useState(null);
  // Host correction sheet for an already judged tile: { ri, qi }.
  const [fixTile, setFixTile] = useState(null);
  // „Was fehlt?“: result sheet of a revealed colour tile { ri, qi }.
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

  const myRoundScore = scoresByUser[me.id] || 0;
  const totalEventPts = computeJeopardyPoints(me.id, jeopardy);

  if (!jeopardy) {
    return (
      <>
        <ModuleHeader title="🎤 Jeopardy" admin={admin} onOpenSettings={onOpenSettings} />
        <div className="ww-empty">Noch keine Runde. Der Host startet sie über das Zahnrad oben rechts.</div>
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
    if (!await appConfirm('Runde beenden? Die Teams bekommen ihre Punkte für die Rangliste.', { title: 'Runde beenden?', destructive: false, okLabel: 'Beenden' })) return;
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
            if (jeopardy.gen.status === 'running' && !await appConfirm('Schon fertige Fragen bleiben im Katalog für später.', { title: 'Vorbereitung abbrechen?', okLabel: 'Stoppen', destructive: true })) return;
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
          <div className="ww-empty">Gleich startet der Host eine neue Runde.</div>
        )
      )}

      {/* Live board only while the current round is running. Finished rounds
          live in "Vergangene Runden" (expandable). */}
      {currentRound && !currentRound.finishedAt && categories.length > 0 && (
        <section className="ww-section">
          <div className="ww-section-head">
            <Trophy size={16} />
            <h3>Runde {currentRoundIdx + 1}{twoBoards ? ` · Board ${board} von 2` : ''}</h3>
          </div>

          {twoBoards && board === 2 && (
            <div className="ww-jeo-board2-note">🔥 Board 2: alles zählt doppelt. Wer hinten lag, hat zuerst gewählt.</div>
          )}

          {!currentRound.finishedAt && (currentPickerTeam || currentPicker) && (
            <div className={`ww-jeo-picker ${iAmPicker ? 'mine' : ''}`}>
              🎯 An der Reihe: <b>{currentPickerTeam
                ? `👥 ${currentPickerTeam.name}`
                : `${currentPicker.emoji || '🍺'} ${currentPicker.displayName || currentPicker.email}`}</b>
              {iAmPicker && <span style={{ marginLeft: 8 }}>· {currentPickerTeam ? 'ihr sucht' : 'du suchst'} ein Feld aus</span>}
            </div>
          )}

          {hideAnswers && !currentRound.finishedAt && (
            <p className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 6 }}>
              🙈 Jeder deckt die Lösung nur für sich auf, wer dran ist nie.
            </p>
          )}

          <div className="ww-jeo-board" style={{ gridTemplateColumns: `repeat(${categories.length}, minmax(60px, 1fr))` }}>
            {categories.map(c => (
              <div key={`h-${c}`} className="ww-jeo-cat-header" title={jeoCatName(c)}>{jeoCatName(c)}</div>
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
                      .map(({ team, pts }, _i, all) => (
                        <div key={team.id} className={`ww-board-row ${team.id === myTeamId ? 'me' : ''}`}>
                          <div className="ww-board-rank">{rankBadge(all.filter(x => x.pts > pts).length)}</div>
                          <div className="ww-board-name">{team.name}<span className="ww-muted" style={{ fontSize: 12 }}> · {(team.members || []).map(uid => usersById[uid]?.displayName || usersById[uid]?.email?.split('@')[0] || '?').join(' & ')}</span></div>
                          <div className="ww-board-pts">{pts}<span>Pkt</span></div>
                        </div>
                      ))
                  : participants
                      .map(u => ({ u, pts: scoresByUser[u.id] || 0 }))
                      .sort((a, b) => b.pts - a.pts)
                      .map(({ u, pts }, _i, all) => (
                        <div key={u.id} className={`ww-board-row ${u.id === me.id ? 'me' : ''}`}>
                          <div className="ww-board-rank">{rankBadge(all.filter(x => x.pts > pts).length)}</div>
                          <div className="ww-board-emoji">{u.emoji || '🍺'}</div>
                          <div className="ww-board-name">{u.displayName || u.email}</div>
                          <div className="ww-board-pts">{pts}<span>Pkt</span></div>
                        </div>
                      ))}
              </div>
              <div className="ww-muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 8 }}>
                Am Ende für die Rangliste: {positionPts.map((p, i) => `Platz ${i + 1}: ${p}`).join(', ')}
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
                  <Flag size={20} /><span>Runde beenden und Punkte verteilen</span>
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
            {rounds.map((r, ri) => [r, ri]).reverse().map(([r, ri]) => {
              if (!r.finishedAt) return null;
              const teamsOf = jeoRoundTeams(r, jeopardy).filter(t => (t.members || []).length);
              const sides = (teamsOf.length
                ? Object.entries(jeopardyRoundTeamScores(r, teamsOf)).map(([tid, pts]) => ({ name: teamsOf.find(t => t.id === tid)?.name, pts, mine: (teamsOf.find(t => t.id === tid)?.members || []).includes(me.id) }))
                : Object.entries(jeopardyRoundScores(r, jeopardy)).map(([uid, pts]) => ({ name: usersById[uid]?.displayName, pts, mine: uid === me.id }))
              ).filter(x => x.name).sort((x, y) => y.pts - x.pts);
              const played = sides.some(x => x.mine);
              const won = sides.filter(x => x.pts === sides[0].pts);
              const myEventPts = computeJeopardyPoints(me.id, { ...jeopardy, rounds: [r] });
              const isExp = expandedRound === r.id;
              return (
                <div key={r.id}>
                  <div className="ww-jeo-past-row">
                    <button
                      className="jeo-past"
                      aria-expanded={isExp}
                      onClick={() => setExpandedRound(isExp ? null : r.id)}
                    >
                      <span className="jeo-past-main">
                        <b>Runde {ri + 1}</b>
                        <span>{!sides.length ? 'Keine Punkte' : won.length === sides.length && won.length > 1 ? 'Gleichstand' : `🥇 ${won.map(x => x.name).join(' & ')}, ${won[0].pts} Punkte`}</span>
                      </span>
                      {played && <span className="ww-board-pts">+{myEventPts}<span>Pkt</span></span>}
                      <ChevronRight size={15} style={{ marginLeft: 6, transform: isExp ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
                    </button>
                    {admin && (
                      <button className="ww-mini-btn red" onClick={() => deleteRound(r.id)} aria-label={`Runde ${ri + 1} löschen`}>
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
                  <label className="ww-label" style={{ marginTop: 12 }}>Wer antwortet?</label>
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
                        ? '🙈 Die Lösung bleibt für dich verborgen, du warst dran.'
                        : '🙈 Die Lösung ist verdeckt. Wenn du willst, deck sie nur für dich auf.'}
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
                        ? '🙈 Die Lösung bleibt für euch verborgen, ihr seid dran.'
                        : '🙈 Die Lösung bleibt für dich verborgen, du bist dran.')
                    : '🙈 Die Lösung ist verdeckt. Wenn du willst, deck sie nur für dich auf.'}
                </div>
                <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                  {iAmInDranTeam
                    ? (teamMode
                        ? `🎯 Ihr seid dran${myTeamId && teamById[myTeamId]?.name ? ` (${teamById[myTeamId].name})` : ''}: besprecht euch und sagt eure Antwort laut.`
                        : '🎯 Du bist dran. Sag deine Antwort laut.')
                    : (dran ? `${dran.displayName || dran.email} ist dran.` : '')}
                  {iAmInDranTeam && <><br />Auch wenn andere aufdecken, siehst du die Lösung nicht.</>}
                </div>
              </>
            ) : iAmInDranTeam ? (
              <div className="ww-muted" style={{ fontSize: 13, margin: '8px 0', textAlign: 'center', padding: 12 }}>
                {teamMode
                  ? `🤫 Ihr seid dran${myTeamId && teamById[myTeamId]?.name ? ` (${teamById[myTeamId].name})` : ''}: besprecht euch und sagt eure Antwort laut.`
                  : '🤫 Du bist dran. Sag deine Antwort laut.'}<br />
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
                👀 Nur du siehst die Lösung. Die anderen decken selbst auf.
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
                  🔄 Zweimal getauscht, die hier muss jetzt reichen 😄
                </div>
              );
              return (
                <button className="ww-jeo-regen" disabled={regenBusy}
                  onClick={async () => {
                    setRegenBusy(true);
                    try { await onJeopardyRegenerate(activeOpen.ri, activeOpen.qi); } catch (_) {}
                    finally { setRegenBusy(false); }
                  }}>
                  {regenBusy ? <span className="ww-spinner" /> : <RotateCcw size={16} />} {regenBusy ? 'Neue Frage wird gesucht…' : `Andere Frage nehmen (noch ${left}×)`}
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
          ? `✓ Richtig: ${nm(usersById[q.winnerUserId])} (+${pts})`
          : tried.length ? `✗ Falsch: ${tried.map(u => nm(usersById[u])).join(', ')} (−${half})` : 'keine Wertung';
        const order = ansU ? [ansU, ...participants.filter(p => p.id !== ans)] : participants;
        const otherOpen = !!activeOpen;
        return (
          <ModuleSettingsDrawer title={`Wertung ändern · ${q.category} · ${pts}`} onClose={() => setFixTile(null)}>
            <JeoPrompt q={q} />
            <div className="ww-jeo-answer">💡 {q.a}</div>
            <div className="jf-now">Bisher: <b>{verdict}</b></div>
            <label className="ww-label" style={{ marginTop: 14 }}>Richtig beantwortet von</label>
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

export function JeopardyLiveSettings({ jeopardy, members, onPatch, onGenerate }) {
  const [cats, setCats] = useState(jeopardy?.categories?.length ? jeopardy.categories.map(jeoCatName) : DEFAULT_JEO_CATS);
  const [pts, setPts] = useState((jeopardy?.pointsPerPosition || [5, 3, 2, 1]).join(','));
  const [busy, setBusy] = useState(false);
  const pool = useJeoCategoryPool();

  useEffect(() => {
    if (jeopardy?.categories?.length) setCats(jeopardy.categories.map(jeoCatName));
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
              <label className="ww-label" style={{ marginTop: i ? 8 : 0 }}>{i === 0 ? 'Board 1 (100–500)' : 'Board 2 (200–1000)'}</label>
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
        <div className="gg-hint">💡 „Flaggen" als Kategorie zeigt Flaggen-Bilder zum Erraten, ohne KI und immer korrekt. „Zitate": Wer hat's gesagt? Film, Politik, Sport, Reality-TV und mehr. „Was fehlt?": Logos, Flaggen und Bilder, denen eine Farbe fehlt. Alle stellen sie aus dem Gedächtnis ein, jedes Feld bringt {qPoints({ type: 'color' })} Punkte fürs beste Team.</div>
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
        <label className="ww-label" style={{ margin: 0 }}>⏱ Zeit zum Antworten</label>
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
        <label className="ww-label" style={{ margin: 0 }}>Punkte in der Rangliste für Platz 1, 2, 3 …</label>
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
            <b>{stale ? 'Da hängt etwas' : 'Die Fragen sind nicht fertig geworden'}</b>
            <span>{stale ? 'Seit über 6 Minuten kommt nichts mehr.' : 'Die Fragen konnten nicht erstellt werden.'}</span>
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
      <div className="jg-note">Ihr könnt die App normal weiterbenutzen oder das Handy weglegen. Die Runde erscheint von selbst{admin ? ', du bekommst Bescheid' : ''}.</div>
      {admin && <button className="ww-mini-btn" style={{ alignSelf: 'flex-start' }} onClick={onCancel}>Abbrechen</button>}
    </div>
  );
}
