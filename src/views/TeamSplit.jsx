import { useState, useMemo, useContext } from 'react';
import { Dice5 } from 'lucide-react';
import { CouplesContext, dealTeams, CoupleModeSeg } from '../teams.jsx';
import { ENTRANT_PALETTE } from '../ui.jsx';

// ============================================================
// Team Split tool — random crew into N teams (kein Scoring)
// ============================================================

export function TeamSplitView({ event, members, admin, onSaveEvent }) {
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
