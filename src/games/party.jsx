import { useState, useEffect } from 'react';
import { partyAction, getMyPartySecret } from '../api.js';
import { moduleById } from '../modules.js';
import { partyInfo } from '../lib/points.js';
import { GgPointsSettings } from '../teams.jsx';
import { ENTRANT_PALETTE } from '../ui.jsx';

export function usePartyAct(eventId, kind, toast, onRefresh) {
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
export function usePartySecret(key, ver = '') {
  const [state, setState] = useState({ key: '', data: null });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    getMyPartySecret(key).then(data => { if (alive) setState({ key, data }); });
    return () => { alive = false; };
  }, [key, ver]);
  return key && state.key === key ? state.data : null;
}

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
export function PartyLobby({ row, kind, usersById, admin, act, rules, children }) {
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
