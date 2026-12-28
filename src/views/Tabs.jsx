import { useState } from 'react';
import { ChevronRight, LogOut } from 'lucide-react';
import { GAME_MODULES, moduleById } from '../modules.js';
import { JEO_GEN_STALE_MS, swTurnInfo, WZ_MODE, wzTurnInfo, partyInfo } from '../lib/points.js';
import { MORE_TITLES } from '../shell.jsx';
import { PageHeader, ModuleSettingsDrawer, ListRow } from '../ui.jsx';

// ============================================================
// Spiele tab: list of the event's games → one game full-screen
// ============================================================

export function GamesView({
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

export function MoreView({ me, admin, members, onOpen, isUnread = () => false, requests = 0, onLeave }) {
  const tool = (id) => moduleById(id) || {};
  return (
    <div className="ab-page">
      <PageHeader title="Mehr" />
      <div className="ab-group">
        <ListRow icon={<span className="ab-row-avatar">{me.emoji || '🙂'}</span>} title={me.displayName || me.email} sub="Profil und Mitteilungen" onClick={() => onOpen('profile')} />
        <ListRow icon="🤝" title="Freunde" value={requests ? <span className="fr-count">{requests}</span> : null} onClick={() => onOpen('friends')} />
      </div>

      <h2 className="ab-section-title">Dieses Event</h2>
      <div className="ab-group">
        <ListRow icon="👥" title="Crew" sub="Wer da ist, Pärchen, Essenswünsche" value={members.length} onClick={() => onOpen('crew')} />
        {['schedule', 'kitty', 'polls', 'team_split', 'chessclock'].map(id => (
          <ListRow key={id} icon={tool(id).icon} title={MORE_TITLES[id]} dot={isUnread(id)} onClick={() => onOpen(id)} />
        ))}
      </div>

      <div className="ab-group">
        <ListRow icon="✉️" title="Einladen" sub={admin ? 'Freunde direkt oder per Link' : 'Link oder Code teilen'} onClick={() => onOpen('invite')} />
        {admin && <ListRow icon="⚙️" title="Event-Einstellungen" sub="Starten, Ansagen, Datum, Hosts" onClick={() => onOpen('settings')} />}
        {onLeave && <ListRow icon={<LogOut size={18} />} title="Event verlassen" danger chevron={false} onClick={onLeave} />}
      </div>
    </div>
  );
}
