import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getWzStrokes, addWzStroke, subscribeWzStrokes, wzAction, getMyWzCard } from '../api.js';
import { WZ_MODE, wzPts, wzTurnInfo } from '../lib/points.js';
import { GgTeamSetup, GgPointsSettings } from '../teams.jsx';
import { ENTRANT_PALETTE } from '../ui.jsx';

const WZ_LVL = { 1: 'Leicht', 2: 'Mittel', 3: 'Schwer' };

const WZ_SKIPS = 3; // skips per turn, see wz_lib.js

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

export function WortzirkusView({ me, wz, members, admin, event, toast, onRefresh }) {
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
