import { useState, useEffect, useMemo, useRef } from 'react';
import { partyAction } from '../api.js';
import { usePartyAct, usePartySecret, PartyLobby } from './party.jsx';
import { partyInfo, usersMap } from '../lib/points.js';
import { GgTeamSetup } from '../teams.jsx';
import { ENTRANT_PALETTE } from '../ui.jsx';

// ============================================================
// Boizometer (internally `skala`) — category with a scale from 1 to 10, one
// player knows the number and names a fitting example, the team guesses it.
// ============================================================

const SK_SWAPS = 3; // see skala_lib.js

// The scale. `target` = the secret / revealed number, `aim` = the team's pick.
function SkScale({ lo, hi, target, aim, onPick }) {
  return (
    <div className="sk-scale" data-noswipe>
      <div className="sk-row">
        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
          <button key={n} type="button" disabled={!onPick} aria-label={`${n}`} aria-pressed={aim === n}
            className={`${target === n ? 'target' : ''} ${aim === n ? 'aim' : ''} ${target || aim ? 'dim' : ''}`}
            style={{ '--sk': `hsl(${(n - 1) * 14}, 78%, 46%)` }} onClick={() => onPick?.(n)}>{n}</button>
        ))}
      </div>
      <div className="sk-poles"><span><b>1</b> {lo}</span><span>{hi} <b>10</b></span></div>
    </div>
  );
}

export function SkalaView({ me, row, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => usersMap(members), [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';
  const { games, game, turn, team } = partyInfo(row);
  const [act, busy] = usePartyAct(event.id, 'skala', toast, onRefresh);

  const iPerform = !!turn && turn.performer === me.id;
  const iGuess = !!team && !iPerform && team.members.includes(me.id);
  const secret = usePartySecret(iPerform && turn.phase !== 'show' ? turn.id : '');

  const [rounds, setRounds] = useState(5);
  const [clue, setClue] = useState('');
  const [own, setOwn] = useState(null); // { cat, lo, hi } while writing an own category
  const [showTurns, setShowTurns] = useState(false);

  // The pick is shared live with the team: shown at once, sent debounced.
  const [myAim, setMyAim] = useState(null);
  const aimTimer = useRef(null);
  useEffect(() => { setMyAim(null); setClue(''); setOwn(null); clearTimeout(aimTimer.current); }, [turn?.id]);
  useEffect(() => { if (turn?.aimBy && turn.aimBy !== me.id) setMyAim(null); }, [turn?.aim, turn?.aimBy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(aimTimer.current), []);
  const aim = myAim ?? turn?.aim ?? null;
  const pick = (n) => {
    setMyAim(n);
    clearTimeout(aimTimer.current);
    aimTimer.current = setTimeout(() => { partyAction(event.id, 'skala', 'aim', { turnId: turn.id, n }).catch(() => {}); }, 250);
  };
  const lock = () => { clearTimeout(aimTimer.current); act('lock', { turnId: turn.id, n: aim }); };

  if (!game) {
    return (
      <PartyLobby row={row} kind="skala" usersById={usersById} admin={admin} act={act}
        rules={<>Jede Runde gibt's eine Kategorie mit einer Skala von 1 bis 10, z. B. <b>Todesursache: 1 = scheiße, 10 = geil</b>. Einer aus dem Team sieht eine geheime Zahl und nennt ein Beispiel, das genau dazu passt (bei einer 8 vielleicht „Herzinfarkt beim Sex"). Der Rest vom Team einigt sich auf eine Zahl. <b>Genau getroffen: 3 Punkte, 1 daneben: 1 Punkt.</b></>}>
        <div className="gg-card">
          <div className="gg-card-head"><b>Runden pro Team</b></div>
          <div className="gg-team-btns">
            {[3, 5, 8, 0].map(n => <button key={n} className={`ww-mini-btn ${rounds === n ? 'active' : ''}`} onClick={() => setRounds(n)}>{n || 'offen'}</button>)}
          </div>
        </div>
        <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={games[games.length - 1]} busy={busy}
          soloHint="Zusammen: Ihr spielt als ein Team und sammelt gemeinsam Punkte, geht auch zu zweit. Zählt nicht für die Rangliste."
          onStart={(teams) => act('startGame', { teams, rounds }, 'Partie gestartet 🌡️')} />
      </PartyLobby>
    );
  }

  const coop = game.teams.length === 1;
  const color = (id) => ENTRANT_PALETTE[Math.max(0, game.teams.findIndex(t => t.id === id)) % ENTRANT_PALETTE.length];
  const playing = admin || game.teams.some(t => t.members.includes(me.id));
  const ended = game.turns.filter(t => t.endedAt);
  const lastOne = !!game.rounds && game.turns.length >= game.rounds * game.teams.length;
  const diff = turn.phase === 'show' ? Math.abs(turn.aim - turn.value) : 0;
  const roundNo = Math.ceil(game.turns.length / game.teams.length);
  const guessers = team.members.filter(u => u !== turn.performer);

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {game.teams.map(t => (
          <div key={t.id} className={`gg-sb-team ${turn.team === t.id ? 'sw-active' : ''}`} style={{ borderColor: color(t.id) }}>
            <span className="gg-sb-name" style={{ color: color(t.id) }}>{coop ? '👥 Zusammen' : `${t.name}${turn.team === t.id ? ' · dran' : ''}`}</span>
            <span className="gg-sb-pts">{game.scores[t.id] || 0}<small> Punkte</small></span>
            <span className="gg-emojis">{t.members.map(em).join('')}</span>
          </div>
        ))}
      </div>

      <div className="gg-card gg-live">
        <div className="gg-round-no">Runde {roundNo}{game.rounds ? `/${game.rounds}` : ''} · {coop ? '' : `${team.name} · `}{em(turn.performer)} {nm(turn.performer)}</div>
        <div className="gg-category">{turn.cat}</div>

        {turn.phase === 'clue' && (iPerform ? (
          <>
            <div className="sk-secret"><span>Deine geheime Zahl</span><b>{secret?.n ?? '…'}</b></div>
            <SkScale lo={turn.lo} hi={turn.hi} target={secret?.n} />
            <div className="gg-hint">Nenn etwas, das genau diese Zahl trifft. Zahlen und die Wörter an den Enden sind tabu.</div>
            <input className="ww-input" value={clue} maxLength={120} placeholder="Beispiel eintippen (oder nur laut sagen)" onChange={e => setClue(e.target.value)} />
            <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !secret} onClick={() => act('clue', { turnId: turn.id, text: clue })}>
              <span>{clue.trim() ? 'Abschicken, Team rät' : 'Laut gesagt, Team rät'}</span>
            </button>
            {own ? (
              <div className="sk-own">
                <input className="ww-input" value={own.cat} maxLength={60} placeholder="Kategorie, z. B. Todesursache" onChange={e => setOwn({ ...own, cat: e.target.value })} />
                <div>
                  <input className="ww-input" value={own.lo} maxLength={30} placeholder="1 = …" onChange={e => setOwn({ ...own, lo: e.target.value })} />
                  <input className="ww-input" value={own.hi} maxLength={30} placeholder="10 = …" onChange={e => setOwn({ ...own, hi: e.target.value })} />
                </div>
                <div>
                  <button className="ww-mini-btn" onClick={() => setOwn(null)}>Abbrechen</button>
                  <button className="ww-mini-btn green" disabled={busy || !own.cat.trim() || !own.lo.trim() || !own.hi.trim()}
                    onClick={() => act('cat', { turnId: turn.id, ...own }).then(ok => ok && setOwn(null))}>Übernehmen</button>
                </div>
              </div>
            ) : (
              <div className="wz-relvl">
                <button className="gg-link" disabled={busy || turn.swaps >= SK_SWAPS} onClick={() => act('cat', { turnId: turn.id })}>🎲 Andere Kategorie ({SK_SWAPS - turn.swaps})</button>
                <button className="gg-link" onClick={() => setOwn({ cat: '', lo: '', hi: '' })}>✏️ Eigene</button>
              </div>
            )}
          </>
        ) : (
          <>
            <SkScale lo={turn.lo} hi={turn.hi} />
            <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.performer)} überlegt sich ein Beispiel …</div>
          </>
        ))}

        {turn.phase === 'guess' && (
          <>
            {turn.clue ? <div className="sk-clue">„{turn.clue}"</div> : <div className="gg-hint">{nm(turn.performer)} hat das Beispiel laut gesagt.</div>}
            <SkScale lo={turn.lo} hi={turn.hi} aim={aim} target={iPerform ? secret?.n : null} onPick={iGuess ? pick : null} />
            {iGuess ? (
              <>
                <div className="gg-hint">{guessers.length > 1 ? 'Einigt euch auf eine Zahl. Alle aus dem Team sehen live, was ausgewählt ist, einer loggt ein.' : 'Welche Zahl war gemeint?'}</div>
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !aim} onClick={lock}><span>{aim ? `${aim} einloggen` : 'Zahl antippen'}</span></button>
              </>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {iPerform ? `${guessers.length === 1 ? nm(guessers[0]) : 'Dein Team'} rät. Pokerface!` : `${team.name} rät …`}</div>
            )}
          </>
        )}

        {turn.phase === 'show' && (
          <>
            {turn.clue && <div className="sk-clue">„{turn.clue}"</div>}
            <SkScale lo={turn.lo} hi={turn.hi} aim={turn.aim} target={turn.value} />
            <div className={`sk-result ${diff === 0 ? 'p3' : diff > 1 ? 'p0' : ''}`}>
              <b>{diff === 0 ? '🎯 Volltreffer!' : diff === 1 ? 'Knapp, 1 daneben' : `${diff} daneben`}</b>
              <span>Gesucht: {turn.value} · getippt: {turn.aim} · +{turn.pts}</span>
            </div>
            {playing && <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => act('next', { turnId: turn.id }, lastOne ? 'Partie beendet 🏁' : undefined)}><span>{lastOne ? 'Zum Endstand' : 'Nächste Runde'}</span></button>}
          </>
        )}
      </div>

      {admin && (
        <div className="gg-host-row">
          {turn.phase !== 'show' && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Diesen Zug überspringen? Der Nächste aus dem Team ist dran.')) act('skip', { turnId: turn.id }, 'Zug übersprungen'); }}>Zug überspringen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm(coop ? 'Partie beenden?' : 'Partie jetzt beenden? Platzierung nach Punkten, danach gibt es Punkte für die Rangliste.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {ended.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowTurns(v => !v)}>Bisherige Runden ({ended.length}) {showTurns ? '▴' : '▾'}</button>
          {showTurns && ended.slice().reverse().map(t => (
            <div key={t.id} className="gg-past sw-past">
              <span className="gg-past-no" style={{ color: color(t.team) }}>{t.value}</span>
              <span className="gg-past-cat">{t.clue ? `„${t.clue}"` : t.cat}<small>{nm(t.performer)} · {t.clue ? `${t.cat} · ` : ''}getippt: {t.aim}</small></span>
              <span className="gg-past-pts">+{t.pts}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
