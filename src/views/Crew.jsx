import { useContext } from 'react';
import { computeTotalPoints } from '../lib/points.js';
import { CouplesContext, partnerIn, CouplesEditor } from '../teams.jsx';

// ============================================================
// Crew
// ============================================================

export function CrewView({ members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, myId, onShowUserDetail, admin, onSetCouple }) {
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
  return (
    <div className="ww-crew">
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
          return (
            <div key={u.id} className={`ww-crew-card ${u.id === myId ? 'me' : ''}`}>
              <button className="ww-crew-head clickable" onClick={() => onShowUserDetail?.(u.id)}>
                <div className="ww-crew-emoji">{u.emoji || '🍺'}</div>
                <div className="ww-crew-name">{u.displayName || u.email}{u.id === myId && <span className="ww-you">du</span>}
                  {partnerIn(couples, u.id) && <span className="cpl-with">💞 {nameOf(partnerIn(couples, u.id))}</span>}
                </div>
                <div className="ww-crew-pts">{points} Pkt</div>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
