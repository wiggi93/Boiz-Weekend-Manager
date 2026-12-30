import { useState, useEffect, useMemo } from 'react';
import { swAction, getMySwSecret } from '../api.js';
import { swRemaining, swTurnInfo } from '../lib/points.js';
import { GgTeamSetup, GgPointsSettings } from '../teams.jsx';
import { GameRules } from '../ui.jsx';

// Own team colours: nothing near red, that belongs to the trap alone.
const SW_COLORS = ['#4cc9f0', '#3ddc84', '#ffc24b', '#b58cff'];

function SwBoard({ game, keyMap, colorOf, canGuess, sel, onSel, busy, showAll }) {
  const revealed = game.revealed || {};
  return (
    <div className="sw-board">
      {(game.board || []).map(w => {
        const owner = revealed[w] || (showAll || keyMap ? (keyMap || game.key || {})[w] : null);
        const covered = !!revealed[w];
        const style = owner && owner !== 'neutral' && owner !== 'trap' ? { '--sw-c': colorOf(owner) } : undefined;
        const cls = [
          'sw-tile',
          covered ? 'covered' : '',
          owner ? `own-${owner === 'neutral' || owner === 'trap' ? owner : 'team'}` : '',
          !covered && owner ? 'peek' : '',
          sel === w ? 'sel' : '',
          canGuess && !covered ? 'can' : '',
        ].join(' ');
        return (
          <button key={w} className={cls} style={style} disabled={!canGuess || covered || busy} onClick={() => onSel?.(w)}>
            <span>{w}</span>
            {owner === 'trap' && <i>{covered ? '💥' : '☠️'}</i>}
          </button>
        );
      })}
    </div>
  );
}

export function StichwortView({ me, sw, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';

  const { games, game, turn, team, iTip, iGuess } = swTurnInfo(sw, me.id);
  const finished = games.filter(g => g.finishedAt);
  const lastGame = games[games.length - 1];
  const colorFor = (g) => (id) => {
    const i = (g?.teams || []).findIndex(t => t.id === id);
    return SW_COLORS[(i < 0 ? 0 : i) % SW_COLORS.length];
  };
  const teamColor = colorFor(game);
  const teamName = (g, id) => (g?.teams || []).find(t => t.id === id)?.name || '';

  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      const r = await swAction(event.id, action, args);
      if (okMsg) toast(okMsg);
      onRefresh?.();
      return r || true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      return false;
    } finally { setBusy(false); }
  };

  // Clue givers see the key of the running Partie all the time.
  const myTeam = game ? (game.teams || []).find(t => (t.members || []).includes(me.id)) : null;
  const iAmTipper = !!myTeam && myTeam.tipper === me.id;
  const [keyMap, setKeyMap] = useState(null);
  useEffect(() => {
    setKeyMap(null);
    if (!game || game.v !== 2 || !iAmTipper) return;
    let alive = true;
    getMySwSecret(game.id).then(r => { if (alive && r?.key) setKeyMap(r.key); });
    return () => { alive = false; };
  }, [game?.id, iAmTipper]);

  const [clue, setClue] = useState('');
  const [num, setNum] = useState(2);
  const [sel, setSel] = useState(null);
  useEffect(() => { setSel(null); setClue(''); setNum(2); }, [turn?.id]);
  useEffect(() => { setSel(null); }, [turn?.guesses?.length]);

  const [limit, setLimit] = useState(8);
  const [local, setLocal] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showTurns, setShowTurns] = useState(false);
  const [showBoard, setShowBoard] = useState(null);

  const resultLine = (g) => {
    const r = g.result;
    if (!r) return null;
    if ((g.teams || []).length === 1) {
      return r.won ? `🎉 Geschafft in ${r.turns} ${r.turns === 1 ? 'Zug' : 'Zügen'}`
        : r.reason === 'trap' ? '💥 In die Falle getappt' : r.reason === 'limit' ? '⌛ Zuglimit erreicht' : 'Abgebrochen';
    }
    if (r.winner) return `🏆 ${teamName(g, r.winner)} gewinnt${r.reason === 'trap' ? ' (die anderen sind in die Falle getappt)' : ''}`;
    return 'Vom Host beendet';
  };

  // ---------- setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        <GameRules id="sw">25 Wörter liegen aus. Jedes Team hat eigene Wörter, dazu gibt es neutrale Wörter und eine <b>Falle</b>. Nur die Tippgeber sehen, was wem gehört. Der Tippgeber gibt <b>ein Wort plus eine Zahl</b> als Hinweis, sein Team tippt bis zu Zahl+1 Wörter an. Eigenes Wort: abgedeckt, weiter. Fremdes oder neutrales Wort: Zug vorbei. Falle: sofort verloren. Wer zuerst alle eigenen Wörter abgedeckt hat, gewinnt.</GameRules>
        {admin ? (
          <>
            <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy} maxTeams={4}
              soloHint={`Zusammen: Einer gibt die Hinweise, ${members.length === 2 ? 'der andere rät' : 'die anderen raten'}. 9 Wörter finden, 2 Fallen meiden, ${limit} Züge Zeit. Zählt nicht für die Rangliste, ideal zu zweit.`}
              onStart={(teams) => {
                if (teams.length > 4) { toast('Höchstens 4 Teams'); return; }
                act('startGame', { teams, turnsPerTeam: limit, local }, 'Partie gestartet 🗝️');
              }} />
            <div className="gg-card">
              <div className="gg-card-head"><b>Wie spielt ihr?</b></div>
              <div className="sw-mode">
                <button className={local ? 'on' : ''} onClick={() => setLocal(true)}>
                  <b>🗣️ Vor Ort</b><span>Alle in einem Raum. Hinweise werden laut gesagt, die App deckt nur die Wörter ab.</span>
                </button>
                <button className={!local ? 'on' : ''} onClick={() => setLocal(false)}>
                  <b>📱 Übers Handy</b><span>Hinweis und Zahl werden eingetippt, jeder rät auf seinem Handy. Klappt auch verteilt.</span>
                </button>
              </div>
            </div>
            <div className="gg-card">
              <div className="gg-card-head"><b>Zuglimit, wenn ihr zusammen spielt</b></div>
              <div className="gg-team-btns">
                {[5, 6, 7, 8, 10, 12].map(n => (
                  <button key={n} className={`ww-mini-btn ${limit === n ? 'active' : ''}`} onClick={() => setLimit(n)}>{n} Züge</button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🗝️</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {finished.length > 0 && (
          <>
            <div className="gg-section">Gespielte Partien</div>
            {finished.slice().reverse().map(g => {
              const gi = games.indexOf(g);
              const v2 = !!g.result;
              const places = g.result?.places || {};
              const ranked = (g.teams || []).slice().sort((a, b) => v2
                ? (places[a.id] || 9) - (places[b.id] || 9)
                : ((g.scores || {})[b.id] || 0) - ((g.scores || {})[a.id] || 0));
              const col = colorFor(g);
              return (
                <div key={g.id} className="gg-card">
                  <div className="gg-card-head">
                    <b>Partie {gi + 1}</b>
                    <span>{(g.turns || []).length} Züge</span>
                    {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${gi + 1} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
                  </div>
                  {v2 && <div className="gg-hint" style={{ color: 'var(--text)' }}>{resultLine(g)}</div>}
                  {ranked.length > 1 && ranked.map(t => (
                    <div key={t.id} className="gg-score-row">
                      <span className="gg-place">{v2 ? places[t.id] : ''}.</span>
                      <span className="gg-team-name" style={{ color: col(t.id) }}>{t.name}</span>
                      <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
                      <b>{v2 ? ((g.out || []).includes(t.id) ? '💥' : `noch ${swRemaining(g, t.id)}`) : (g.scores || {})[t.id] || 0}</b>
                    </div>
                  ))}
                  {v2 && g.key && (showBoard === g.id
                    ? <><SwBoard game={g} colorOf={col} showAll /><button className="gg-link" onClick={() => setShowBoard(null)}>Brett ausblenden</button></>
                    : <button className="gg-link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowBoard(g.id)}>Aufgedecktes Brett zeigen</button>)}
                </div>
              );
            })}
          </>
        )}
        {admin && <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte für die Rangliste</button>}
        {settingsOpen && <GgPointsSettings title="BoizNames · Punkte" gg={sw} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
      </div>
    );
  }

  // ---------- Partie from the first version ----------
  if (game.v !== 2) {
    return (
      <div className="gg">
        <div className="ab-empty"><div className="ab-empty-emoji">🗝️</div><h3>Alte Partie</h3><p>Diese Partie stammt noch aus der ersten Version mit wechselndem Brett.{admin ? ' Beende sie und starte eine neue.' : ' Der Host muss sie beenden.'}</p></div>
        {admin && <button className="ww-big-cta" disabled={busy} onClick={() => act('finishGame', {}, 'Partie beendet')}><span>Alte Partie beenden</span></button>}
      </div>
    );
  }

  // ---------- running ----------
  const coop = (game.teams || []).length === 1;
  const turns = game.turns || [];
  const ended = turns.filter(t => t.endedAt);
  const lastEnded = ended[ended.length - 1];
  const left = team ? swRemaining(game, team.id) : 0;
  const isTipperAny = (game.teams || []).some(t => t.tipper === me.id);
  const inGame = (game.teams || []).some(t => (t.members || []).includes(me.id));
  const canGuess = game.local ? !!turn && ((inGame && !isTipperAny) || admin) : iGuess && !!turn?.clue;
  const maxN = Math.min(9, Math.max(1, left));
  const ownerLabel = (o) => o === 'neutral' ? 'neutral' : o === 'trap' ? 'Falle' : teamName(game, o);
  // Wording: zu zweit there is one guesser ("du"), otherwise "ihr". In co-op
  // the team has no real name ("Wir"), so no "Wir ist dran".
  const soloGuess = !!team && (team.members || []).length === 2;
  const tipsLeft = turn?.clue ? turn.clue.n + 1 - turn.guesses.length : 0;
  const stopMsg = coop ? 'Nächster Zug' : 'Nächstes Team ist dran';

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {(game.teams || []).map(t => (
          <div key={t.id} className={`gg-sb-team ${turn?.team === t.id ? 'sw-active' : ''} ${(game.out || []).includes(t.id) ? 'sw-out' : ''}`} style={{ borderColor: teamColor(t.id) }}>
            <span className="gg-sb-name" style={{ color: teamColor(t.id) }}>{coop ? `👥 Zusammen · Zug ${turns.length} von ${game.turnLimit}` : `${t.name}${turn?.team === t.id ? ' · am Zug' : ''}`}</span>
            <span className="gg-sb-pts">{(game.out || []).includes(t.id) ? '💥' : swRemaining(game, t.id)}<small> {coop ? 'Wörter noch zu finden' : 'übrig'}</small></span>
            <span className="sw-tipper">🗝️ {nm(t.tipper)}{coop ? ' gibt die Hinweise' : ''}</span>
          </div>
        ))}
      </div>

      {lastEnded && (
        <div className="sw-last">
          <span className="sw-last-head">Letzter Zug{coop ? '' : ` · ${teamName(game, lastEnded.team)}`}</span>
          <span>
            {lastEnded.clue ? <>„{lastEnded.clue.word}" · {lastEnded.clue.n}</> : game.local ? (lastEnded.guesses || []).length ? '' : 'ausgesetzt' : 'übersprungen'}
            {lastEnded.clue && (lastEnded.guesses || []).length > 0 && ' → '}
            {(lastEnded.guesses || []).map(g => (
              <i key={g.w} className={`sw-res ${g.res === lastEnded.team ? 'ok' : g.res === 'trap' ? 'trap' : 'bad'}`}>{g.w}{g.res !== lastEnded.team ? ` (${ownerLabel(g.res)})` : ''}</i>
            ))}
          </span>
        </div>
      )}

      {turn && (
        <div className="gg-card gg-live">
          <div className="gg-round-no">{coop ? '' : `${team?.name} · `}Hinweis von {em(turn.tipper)} {nm(turn.tipper)}</div>
          {game.local ? (
            <>
              <div className="gg-category" style={{ fontSize: 22 }}>
                {turn.tipper === me.id ? 'Du gibst den Hinweis'
                  : coop ? (canGuess ? (soloGuess ? 'Du rätst' : 'Ihr ratet') : `${nm(turn.tipper)} gibt den Hinweis`)
                  : myTeam?.id === turn.team ? 'Ihr seid dran' : `${team?.name} ist dran`}
              </div>
              <div className="gg-hint">
                {turn.tipper === me.id
                  ? `Sag deinen Hinweis laut: ein Wort und eine Zahl. Noch ${left} zu finden.`
                  : iAmTipper ? 'Das andere Team ist dran. Pokerface 😶'
                  : canGuess ? (coop
                    ? `${nm(turn.tipper)} sagt den Hinweis laut. ${soloGuess ? 'Deck die Wörter auf, die du meinst' : 'Deckt die Wörter auf, die ihr meint'} (bis Zahl+1).`
                    : `${nm(turn.tipper)} sagt den Hinweis laut. Deckt die Wörter auf, die ${myTeam?.id === turn.team ? 'ihr nennt' : `${team?.name} nennt`} (bis Zahl+1).`)
                  : `${nm(turn.tipper)} sagt den Hinweis laut.`}
              </div>
            </>
          ) : !turn.clue ? (
            iTip ? (
              <form className="gg-answer" onSubmit={e => { e.preventDefault(); if (clue.trim()) act('clue', { word: clue.trim(), n: Math.min(num, maxN) }); }}>
                <div className="gg-hint">{coop ? 'Eure' : 'Deine'} Wörter haben {coop ? 'eure' : 'deine'} Teamfarbe, rot mit ☠️ ist {coop ? 'eine' : 'die'} Falle. Noch {left} zu finden.</div>
                <input className="ww-input" value={clue} onChange={e => setClue(e.target.value.replace(/\s/g, ''))} maxLength={30}
                  placeholder="Ein Wort als Hinweis" autoCapitalize="sentences" autoComplete="off" />
                <div className="sw-num">
                  <span>Wie viele?</span>
                  {Array.from({ length: maxN }, (_, i) => i + 1).map(n => <button type="button" key={n} className={Math.min(num, maxN) === n ? 'on' : ''} onClick={() => setNum(n)}>{n}</button>)}
                </div>
                <button className="ww-big-cta" type="submit" disabled={!clue.trim() || busy}><span>Hinweis geben</span></button>
              </form>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {nm(turn.tipper)} überlegt sich einen Hinweis …</div>
            )
          ) : (
            <>
              <div className="gg-category">„{turn.clue.word}" · {turn.clue.n}</div>
              <div className="gg-hint">
                {iGuess ? `Noch ${tipsLeft} ${tipsLeft === 1 ? 'Wort' : 'Wörter'} aufdecken möglich. Wort antippen, dann bestätigen.`
                  : iTip ? (coop && soloGuess ? `${nm((team.members || []).find(u => u !== me.id))} rät, du darfst nichts sagen 🤐` : 'Dein Team rät, du darfst nichts sagen 🤐')
                  : `${coop ? (team.members || []).filter(u => u !== turn.tipper).map(nm).join(' & ') : team?.name} ${coop && !soloGuess ? 'raten' : 'rät'} · ${turn.guesses.length} von bis zu ${turn.clue.n + 1} aufgedeckt.`}
              </div>
            </>
          )}
        </div>
      )}

      <SwBoard game={game} keyMap={iAmTipper ? keyMap : null} colorOf={teamColor} canGuess={canGuess} sel={sel}
        onSel={(w) => setSel(s => (s === w ? null : w))} busy={busy} />
      {canGuess && sel && (
        <div className="sw-confirm">
          <button className="ww-big-cta" disabled={busy} onClick={async () => {
            const r = await act('guess', { word: sel, turnId: turn.id });
            if (!r?.res) return;
            if (r.res === team.id) toast(game.local && !coop ? `✅ Gehört ${team.name}!` : '✅ Treffer!');
            else if (r.res === 'trap') toast('💥 Falle!');
            else if (r.res === 'neutral') toast(coop ? '😐 Neutral, nächster Zug' : '😐 Neutral, Zug vorbei');
            else toast(`❌ Gehört ${teamName(game, r.res)}, Zug vorbei`);
          }}><span>„{sel}" aufdecken</span></button>
          <button className="gg-link" onClick={() => setSel(null)}>Abbrechen</button>
        </div>
      )}
      {/* Done guessing: always in the same place under the board. Übers Handy
          the rules want at least one word first. */}
      {canGuess && !sel && (game.local || turn.guesses.length > 0) && (
        <button className="ww-big-cta sw-done" disabled={busy} onClick={() => act('stop', { turnId: turn.id }, stopMsg)}>
          <span>✋ Fertig mit Raten</span>
        </button>
      )}
      {canGuess && !sel && !game.local && !turn.guesses.length && (
        <div className="gg-hint" style={{ textAlign: 'center' }}>Deck mindestens ein Wort auf, danach kannst du jederzeit aufhören.</div>
      )}

      {admin && (
        <div className="gg-host-row">
          {turn && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Diesen Zug überspringen?')) act('skip', {}, 'Zug übersprungen'); }}>Zug überspringen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm(coop ? 'Partie beenden?' : 'Partie jetzt beenden? Platzierung nach übrigen Wörtern, danach gibt es Punkte für die Rangliste.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {ended.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowTurns(v => !v)}>Bisherige Züge ({ended.length}) {showTurns ? '▴' : '▾'}</button>
          {showTurns && ended.slice().reverse().map(t => (
            <div key={t.id} className="gg-past sw-past">
              <span className="gg-past-no" style={{ color: teamColor(t.team) }}>{turns.indexOf(t) + 1}</span>
              <span className="gg-past-cat">{t.clue ? `„${t.clue.word}" · ${t.clue.n}` : game.local ? (coop ? `${(t.guesses || []).filter(g => g.res === t.team).length} gefunden` : (game.teams || []).find(x => x.id === t.team)?.name) : 'übersprungen'}<small>{(t.guesses || []).map(g => `${g.res === t.team ? '✓' : g.res === 'trap' ? '💥' : '✗'} ${g.w}`).join('  ')}</small></span>
              <span className="gg-past-pts">{(t.guesses || []).filter(g => g.res === t.team).length}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
