import { moduleById } from '../modules.js';
import {
  matchPointsFor, matchPlayers, jeopardyTeamOf, jeopardyRawScores, jeoRoundTeams, jeopardyRoundTeamScores,
  placeIndexOf, computeChallengePoints, ggPointsBreakdown, swPointsBreakdown, wzPointsBreakdown, PARTY_KINDS,
  partyPointsBreakdown, partyPoints,
} from '../lib/points.js';
import { ModuleSettingsDrawer, DetailRow } from '../ui.jsx';

// ============================================================
// User detail drawer (point breakdown)
// ============================================================

export function UserDetailDrawer({ user, membership, stats, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, isMe, admin, onSetBonus, onClose }) {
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
