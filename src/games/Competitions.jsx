import { useState, useEffect, useMemo, Fragment, useContext } from 'react';
import { Plus, ChevronRight, Check, Trash2, Settings, RotateCcw, ArrowLeft, Pencil } from 'lucide-react';
import { fmtRelTime } from '../lib/format.js';
import { matchPointsFor, matchPlayers, DEFAULT_PLACE_POINTS, placePointsOf } from '../lib/points.js';
import { CouplesContext } from '../teams.jsx';
import { ModuleSettingsDrawer } from '../ui.jsx';

// Pickable icons for custom competition modules. Bias toward sport / game / bar themes.
const MODULE_ICONS = ['🎯','🎳','🎱','🏓','🏐','🏀','⚽','🎾','🏈','🥏','🥅','🏑','🏏','🏌️','🎮','🎲','🃏','🧠','🚣','🧗','🏇','🏎️','🛹','🚴','🏹','🪁','🥊','🥋','🍻','🍺','🥃','🔥'];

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

export function CompetitionsView({ me, admin, members, competitions, matches, onCreate, onPatch, onDelete, onMatchSave, onMatchDelete }) {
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
