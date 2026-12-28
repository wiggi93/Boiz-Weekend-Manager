import { useState, useEffect, useMemo } from 'react';
import { usePartyAct, usePartySecret, PartyLobby } from './party.jsx';
import { partyInfo, usersMap } from '../lib/points.js';

// ============================================================
// Imposter — everybody gets the same secret word, the imposter doesn't.
// Describe in turn, vote in secret, a caught imposter may guess the word.
// ============================================================

// Own card, face down by default (people sit next to each other).
function ImCard({ card, imposters }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => setOpen(false), 6000);
    return () => clearTimeout(id);
  }, [open]);
  return (
    <button type="button" className={`im-card ${open ? 'open' : ''}`} disabled={!card} onClick={() => setOpen(v => !v)}>
      {!open ? <><b>🤫 Deine Karte</b><span>{card ? 'Antippen zum Ansehen, keiner darf mitgucken' : 'Wird geladen …'}</span></>
        : card.imp ? <><span>Du bist der</span><b>🕵️ Imposter</b><span>Kategorie: <strong>{card.cat || '?'}</strong></span><span>Lass dir nichts anmerken!{imposters > 1 ? ` Es gibt ${imposters} Imposter.` : ''}</span></>
        : <><span>{card.cat}</span><b>{card.word}</b><span>Verrat es nicht zu deutlich!</span></>}
    </button>
  );
}

export function ImposterView({ me, row, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => usersMap(members), [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';
  const list = (ids) => (ids || []).map(nm).join(' & ');
  const { game } = partyInfo(row);
  const [act, busy] = usePartyAct(event.id, 'imposter', toast, onRefresh);
  const round = game?.rounds?.[game.rounds.length - 1] || null;
  const plays = !!game && game.players.includes(me.id);
  const card = usePartySecret(plays && round.phase !== 'done' ? round.id : '');

  // setup
  const everyone = members.map(m => m.expand?.user?.id).filter(Boolean);
  const [out, setOut] = useState([]);
  const [imposters, setImposters] = useState(1);
  const [max, setMax] = useState(5);

  const [picks, setPicks] = useState([]);
  const [changing, setChanging] = useState(false);
  const [guess, setGuess] = useState('');
  const [showRounds, setShowRounds] = useState(false);
  useEffect(() => { setPicks([]); setGuess(''); setChanging(false); }, [round?.id]);

  if (!game) {
    const players = everyone.filter(u => !out.includes(u));
    const maxImp = Math.max(1, Math.min(3, Math.floor((players.length - 1) / 2)));
    const imps = Math.min(imposters, maxImp);
    return (
      <PartyLobby row={row} kind="imposter" usersById={usersById} admin={admin} act={act}
        rules={<>Alle bekommen heimlich dasselbe Wort, nur der <b>Imposter</b> nicht: Er sieht bloß die Oberkategorie. Reihum sagt jeder etwas zu seinem Wort: deutlich genug, um nicht verdächtig zu sein, aber nicht so deutlich, dass der Imposter es errät. Dann stimmt ihr geheim ab. <b>Bleibt der Imposter unentdeckt: 3 Punkte. Erwischt, aber das Wort erraten: 2.</b> Für alle anderen: 1 Punkt für die richtige Stimme, noch einer, wenn er auffliegt und das Wort nicht errät.</>}>
        <div className="gg-card">
          <div className="gg-card-head"><b>Wer spielt mit?</b><span>{players.length} {players.length === 1 ? 'Person' : 'Leute'}</span></div>
          <div className="gg-setup-people">
            {everyone.map(u => (
              <button key={u} className={`gg-setup-person ${out.includes(u) ? 'im-out' : ''}`} aria-pressed={!out.includes(u)} style={{ borderColor: out.includes(u) ? undefined : 'var(--amber)' }}
                onClick={() => setOut(o => o.includes(u) ? o.filter(x => x !== u) : [...o, u])}>{em(u)} {nm(u)}</button>
            ))}
          </div>
          {maxImp > 1 && (
            <>
              <div className="gg-card-head"><b>Anzahl Imposter</b></div>
              <div className="gg-team-btns">
                {Array.from({ length: maxImp }, (_, i) => i + 1).map(n => <button key={n} className={`ww-mini-btn ${imps === n ? 'active' : ''}`} onClick={() => setImposters(n)}>{n}</button>)}
              </div>
            </>
          )}
          <div className="gg-card-head"><b>Runden</b></div>
          <div className="gg-team-btns">
            {[3, 5, 8, 0].map(n => <button key={n} className={`ww-mini-btn ${max === n ? 'active' : ''}`} onClick={() => setMax(n)}>{n || 'offen'}</button>)}
          </div>
          <div className="gg-hint">{players.length < 3 ? <span className="gg-setup-problem">⚠️ Es braucht mindestens 3 Leute.</span> : players.length === 3 ? 'Zu dritt geht es, ab 4 Leuten macht es mehr Spaß.' : 'Am Ende gibt es Punkte für die Rangliste, je nach Platz.'}</div>
          <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || players.length < 3} onClick={() => act('startGame', { players, imposters: imps, rounds: max }, 'Partie gestartet 🕵️')}><span>Partie starten</span></button>
        </div>
      </PartyLobby>
    );
  }

  const k = game.imposters;
  const args = { roundId: round.id };
  const voted = round.voted.includes(me.id);
  const missing = game.players.filter(u => !round.voted.includes(u));
  const caught = (round.imps || []).filter(u => (round.accused || []).includes(u));
  const iAmCaught = caught.includes(me.id);
  const lastOne = !!game.max && game.rounds.length >= game.max;
  const ranked = game.players.slice().sort((a, b) => game.scores[b] - game.scores[a]);
  const done = game.rounds.filter(r => r.phase === 'done');
  const toggle = (u) => setPicks(p => p.includes(u) ? p.filter(x => x !== u) : k === 1 ? [u] : p.length < k ? [...p, u] : p);

  const votesTable = round.votes && (
    <div className="im-votes">
      {game.players.map(u => (
        <div key={u}>
          <span>{em(u)} {nm(u)}{round.imps.includes(u) ? ' 🕵️' : ''}</span>
          <span>{round.votes[u] ? `→ ${list(round.votes[u])}` : 'nicht abgestimmt'}</span>
          {round.pts && <b className={round.pts[u] ? 'gg-plus' : ''}>+{round.pts[u] || 0}</b>}
        </div>
      ))}
    </div>
  );

  return (
    <div className="gg">
      <div className="gg-card gg-live">
        <div className="gg-round-no">Runde {game.rounds.length}{game.max ? `/${game.max}` : ''}{k > 1 ? ` · ${k} Imposter` : ''}</div>

        {round.phase === 'talk' && (
          <>
            {plays ? <ImCard key={round.id} card={card} imposters={k} /> : <div className="gg-hint">Du setzt diese Partie aus.</div>}
            <div className="gg-hint"><b style={{ color: 'var(--text)' }}>{nm(round.order[0])} fängt an.</b> Jeder sagt reihum ein Wort oder einen kurzen Satz zu seiner Karte. Macht so viele Durchgänge, wie ihr wollt.</div>
            <div className="im-order">{round.order.map((u, i) => <span key={u}><b>{i + 1}</b>{em(u)} {nm(u)}</span>)}</div>
            <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => { if (confirm('Sind alle fertig mit Beschreiben? Dann wird abgestimmt.')) act('toVote', args); }}><span>Zur Abstimmung</span></button>
          </>
        )}

        {round.phase === 'vote' && (
          <>
            <div className="gg-category" style={{ fontSize: 22 }}>{k === 1 ? 'Wer ist der Imposter?' : `Wer sind die ${k} Imposter?`}</div>
            {plays && (!voted || changing) && (
              <>
                <div className="im-picks">
                  {game.players.filter(u => u !== me.id).map(u => (
                    <button key={u} className={picks.includes(u) ? 'on' : ''} aria-pressed={picks.includes(u)} onClick={() => toggle(u)}><span>{em(u)}</span>{nm(u)}</button>
                  ))}
                </div>
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || picks.length !== k}
                  onClick={() => act('vote', { ...args, picks }, 'Stimme abgegeben').then(ok => ok && setChanging(false))}>
                  <span>{picks.length === k ? `Für ${list(picks)} stimmen` : k === 1 ? 'Person antippen' : `${k} Leute antippen`}</span>
                </button>
              </>
            )}
            {(!plays || (voted && !changing)) && (
              <div className="gg-wait"><span className="ww-spinner" /> Es fehlt noch: {missing.map(nm).join(', ')}</div>
            )}
            {plays && voted && !changing && <button className="gg-link" onClick={() => setChanging(true)}>Stimme ändern</button>}
            {plays && (!voted || changing) && <div className="gg-hint" style={{ textAlign: 'center' }}>{round.voted.length} von {game.players.length} haben abgestimmt</div>}
          </>
        )}

        {round.phase === 'guess' && (
          <>
            <div className="sk-result p3"><b>Erwischt: {list(caught)}</b><span>{round.imps.length > 1 ? `Imposter: ${list(round.imps)}` : 'Aber das Wort kann alles noch drehen.'}</span></div>
            {iAmCaught ? (
              <>
                <div className="gg-hint">Letzte Chance! Errätst du das Wort der anderen, kriegst du 2 Punkte.</div>
                <input className="ww-input" value={guess} maxLength={60} placeholder="Welches Wort hatten die anderen?" onChange={e => setGuess(e.target.value)} />
                <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy || !guess.trim()} onClick={() => act('guess', { ...args, text: guess })}><span>Raten</span></button>
                <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Aufgeben, ohne zu raten?')) act('guess', { ...args, text: '' }); }}>Keine Ahnung</button>
              </>
            ) : (
              <div className="gg-wait"><span className="ww-spinner" /> {list(caught)} {caught.length > 1 ? 'dürfen' : 'darf'} das Wort raten. Nichts verraten!</div>
            )}
            {votesTable}
          </>
        )}

        {round.phase === 'done' && (
          <>
            <div className="im-word"><span>{round.cat}</span><b>{round.word}</b></div>
            <div className={`sk-result ${caught.length ? 'p3' : 'p0'}`}>
              <b>{!caught.length ? `${list(round.imps)} ${round.imps.length > 1 ? 'sind' : 'ist'} davongekommen!` : caught.length < round.imps.length ? `Nur ${list(caught)} erwischt` : `${list(caught)} erwischt!`}</b>
              <span>Imposter: {list(round.imps)}{round.guess ? ` · ${round.guess.text ? `geraten: „${round.guess.text}" ${round.guess.ok ? '✓' : '✗'}` : 'nicht geraten'}` : ''}</span>
            </div>
            {admin && round.guess?.text && <button className="gg-link" disabled={busy} onClick={() => act('judge', { ...args, ok: !round.guess.ok }, 'Gewertet')}>{round.guess.ok ? 'Doch nicht gelten lassen' : 'Als richtig gelten lassen'}</button>}
            {votesTable}
            {(plays || admin) && <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => act('next', args, lastOne ? 'Partie beendet 🏁' : undefined)}><span>{lastOne ? 'Zum Endstand' : 'Nächste Runde'}</span></button>}
          </>
        )}
      </div>

      {done.length > 0 && (
        <div className="gg-card">
          <div className="gg-card-head"><b>Punkte</b></div>
          {ranked.map(u => (
            <div key={u} className="gg-score-row">
              <span className="gg-place">{1 + ranked.filter(o => game.scores[o] > game.scores[u]).length}.</span>
              <span className="gg-team-name">{nm(u)}</span><span className="gg-emojis">{em(u)}</span><b>{game.scores[u]}</b>
            </div>
          ))}
        </div>
      )}

      {admin && (
        <div className="gg-host-row">
          {round.phase === 'vote' && round.voted.length > 0 && <button className="gg-link" disabled={busy} onClick={() => { if (confirm(`Auflösen ohne ${missing.map(nm).join(', ')}?`)) act('closeVote', args); }}>Abstimmung jetzt auflösen</button>}
          {round.phase === 'guess' && !iAmCaught && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Auflösen, ohne dass geraten wird?')) act('guess', { ...args, text: '' }); }}>Ohne Raten auflösen</button>}
          {round.phase !== 'done' && <button className="gg-link" disabled={busy} onClick={() => { if (confirm('Runde abbrechen und neue Wörter verteilen?')) act('cancelRound', args, 'Neue Wörter verteilt'); }}>Neue Wörter verteilen</button>}
          <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm('Partie jetzt beenden? Platzierung nach Punkten, danach gibt es Punkte für die Rangliste.')) act('finishGame', {}, 'Partie beendet 🏁'); }}>Partie beenden</button>
        </div>
      )}

      {done.length > 0 && (
        <>
          <button className="gg-section sw-toggle" onClick={() => setShowRounds(v => !v)}>Bisherige Runden ({done.length}) {showRounds ? '▴' : '▾'}</button>
          {showRounds && done.slice().reverse().map(r => (
            <div key={r.id} className="gg-past sw-past">
              <span className="gg-past-no">{game.rounds.indexOf(r) + 1}</span>
              <span className="gg-past-cat">{r.word}<small>🕵️ {list(r.imps)} · {r.imps.some(u => r.accused.includes(u)) ? (r.guess?.ok ? 'erwischt, Wort erraten' : 'erwischt') : 'davongekommen'}</small></span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
