import { createContext, useState, useContext, useEffect } from 'react';
import { X, Check } from 'lucide-react';
import { appConfirm, ENTRANT_PALETTE, ModuleSettingsDrawer } from './ui.jsx';

// ============================================================
// Couples: who belongs together at this event (events.couples). Used for
// couple challenges, team splits and the couple standings.
// ============================================================

export const CouplesContext = createContext([]);

// Only pairs whose two people are both (still) in the event.
export function couplesOf(event, members) {
  const ids = new Set((members || []).map(m => m.expand?.user?.id));
  return (Array.isArray(event?.couples) ? event.couples : [])
    .filter(c => Array.isArray(c) && c.length === 2 && ids.has(c[0]) && ids.has(c[1]));
}

export const partnerIn = (couples, uid) => { const c = couples.find(x => x.includes(uid)); return c ? (c[0] === uid ? c[1] : c[0]) : null; };

// Hosts pair anybody (tap one, tap the other); everybody else picks their own
// partner.
export function CouplesEditor({ members, me, admin, onSet }) {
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

export function dealTeams(ids, n, couples = [], mode = 'mix') {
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
export function coupleTeams(ids, couples) {
  const teams = couples.filter(c => c.every(u => ids.includes(u))).map(c => [...c]);
  const singles = shuffled(ids.filter(u => !teams.some(t => t.includes(u))));
  while (singles.length > 1) teams.push(singles.splice(0, 2));
  if (singles.length && teams.length) teams[teams.length - 1].push(singles[0]);
  return teams;
}

export function CoupleModeSeg({ mode, onChange }) {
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

// Team setup for the team games. Shows a ready split right away (last
// Partie → "Teams auslosen" tool → automatic), the team count is a segmented
// control that always shows the current choice, and players are moved by
// tapping them and then the team they should go to. With 2–3 people the
// default is "Zusammen" (one team, co-op).
export function GgTeamSetup({ members, usersById, event, lastGame, busy, onStart, soloHint, maxTeams: maxAllowed = 6 }) {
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
      if (t.length && t.every(x => x.members.length >= 2)) return t;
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
          : teams.length === 1 ? (soloHint || 'Zusammen: Ihr spielt als ein Team und versucht, möglichst oft dasselbe zu schreiben. Zählt nicht für die Rangliste, ideal zu zweit.')
          : 'Zum Umsetzen: erst die Person antippen, dann das Team.'}
      </div>
      <button className="ww-big-cta" disabled={!!problem || !teams.length || busy} onClick={() => onStart(teams.filter(t => t.members.length))}>
        <span>Partie starten</span>
      </button>
    </div>
  );
}

export function GgPointsSettings({ gg, onClose, onSave, title = 'Punkte für die Rangliste' }) {
  const [pts, setPts] = useState((Array.isArray(gg?.pointsPerPosition) ? gg.pointsPerPosition : [5, 3, 2, 1]).join(', '));
  return (
    <ModuleSettingsDrawer title={title} onClose={onClose}>
      <p className="ww-muted" style={{ fontSize: 14, marginTop: 0 }}>
        Am Ende einer Partie bekommen alle aus einem Team diese Punkte für die Rangliste. Bei Gleichstand gilt für beide der bessere Platz.
      </p>
      <label className="ww-label">Punkte in der Rangliste für Platz 1, 2, 3 …</label>
      <input className="ww-input" value={pts} onChange={e => setPts(e.target.value)} inputMode="numeric" />
      <button className="ww-big-cta" style={{ marginTop: 12 }} onClick={async () => {
        const arr = pts.split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);
        await onSave(arr); onClose();
      }}><Check size={18} /><span>Speichern</span></button>
    </ModuleSettingsDrawer>
  );
}
