import { useState, useEffect, useMemo } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { ggAction, getMyGgAnswer, saveGgAnswer } from '../api.js';
import { ggTeamRoundScore, ggGameTotals, ggPlaceOf, ggGroups } from '../lib/points.js';
import { GgTeamSetup, GgPointsSettings } from '../teams.jsx';
import { ENTRANT_PALETTE, GameRules } from '../ui.jsx';

// ============================================================
// Gleich gedacht — team word association. Everybody writes one word for a
// category; a team scores the size of its biggest group of identical answers
// (2 of 3 wrote "Apfel" → 2). All writes go through /api/gg/action (hooks);
// answers stay private (gg_answers) until the reveal.
//
// The server draws the categories (gg_cats.js) for a fixed number of rounds.
// Only a Partie with a host (`game.host`, doesn't play) has them picked or
// typed by that person.
// ============================================================

export function GleichGedachtView({ me, gg, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🙂';

  const games = Array.isArray(gg?.games) ? gg.games : [];
  const lastGame = games[games.length - 1];
  const game = lastGame && !lastGame.finishedAt ? lastGame : null;
  const rounds = game?.rounds || [];
  const round = rounds[rounds.length - 1] || null;
  const open = !!(round && !round.revealedAt);
  const iPlay = !!game && (game.teams || []).some(t => (t.members || []).includes(me.id));
  const finished = games.filter(g => g.finishedAt);
  const lastDone = finished[finished.length - 1];
  const fresh = !game && lastDone && Date.now() - Date.parse(lastDone.finishedAt) < 3600e3 ? lastDone : null;
  const older = finished.filter(g => g !== fresh).reverse();

  const [busy, setBusy] = useState(false);
  const act = async (action, args = {}, okMsg) => {
    setBusy(true);
    try {
      await ggAction(event.id, action, args);
      if (okMsg) toast(okMsg);
      onRefresh?.();
      return true;
    } catch (e) {
      toast(`⚠️ ${e.message || 'Fehler'}`);
      return false;
    } finally { setBusy(false); }
  };

  // --- my answer for the open round ---
  const [mine, setMine] = useState(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setMine(null); setDraft(''); setEditing(false);
    if (!open || !iPlay) return;
    let alive = true;
    getMyGgAnswer(round.id).then(r => { if (alive) setMine(r); });
    return () => { alive = false; };
  }, [round?.id, open, iPlay]);
  const submit = async () => {
    const t = draft.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      const rec = await saveGgAnswer(event.id, round.id, t, mine?.id);
      setMine(rec); setEditing(false);
    } catch (e) {
      toast(`⚠️ ${e?.response?.message || e.message || 'Konnte nicht speichern'}`);
    } finally { setSending(false); }
  };

  // --- a Partie with a host: the next category ---
  const [cat, setCat] = useState('');
  const rollCat = async () => {
    try { const res = await ggAction(event.id, 'rollCategory', { category: cat }); if (res.category) setCat(res.category); }
    catch (e) { toast(`⚠️ ${e.message || 'Fehler'}`); }
  };
  const nextRound = async (category = '') => {
    if (await act('newRound', { after: round?.id || '', category })) setCat('');
  };

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showRound, setShowRound] = useState(null); // older round id to expand

  const teamColor = (i) => ENTRANT_PALETTE[i % ENTRANT_PALETTE.length];

  // ---------- no running Partie: setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        {fresh && <GgGameCard g={fresh} title="Endstand" admin={admin} act={act} em={em} no={games.indexOf(fresh) + 1} />}
        <GameRules id="gg">Alle bekommen dieselbe Kategorie und schreiben geheim einen Begriff auf. Jedes Team bekommt so viele Punkte, wie Leute aus dem Team <i>dasselbe</i> geschrieben haben. Bei „Obst" mit Apfel, Apfel, Banane gibt's 2 Punkte, ganz allein zählt nichts. Die Kategorien kommen zufällig, bis alle Runden gespielt sind.</GameRules>
        {admin ? (
          <GgSetup me={me} members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy}
            onStart={(args) => act('startGame', args, 'Partie gestartet 🧠')} />
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🧠</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {older.length > 0 && <div className="gg-section">Gespielte Partien</div>}
        {older.map(g => <GgGameCard key={g.id} g={g} no={games.indexOf(g) + 1} admin={admin} act={act} em={em} />)}
        {admin && (
          <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte für die Rangliste</button>
        )}
        {settingsOpen && <GgPointsSettings gg={gg} onClose={() => setSettingsOpen(false)} onSave={(arr) => act('setPoints', { pointsPerPosition: arr }, 'Gespeichert')} />}
      </div>
    );
  }

  // ---------- running Partie ----------
  const totals = ggGameTotals(game);
  const teamsSorted = (game.teams || []).map((t, i) => ({ ...t, color: teamColor(i) }));
  const submitted = new Set(round?.submitted || []);
  const allIn = open && teamsSorted.every(t => (t.members || []).every(u => submitted.has(u)));
  const missing = teamsSorted.flatMap(t => t.members || []).filter(u => !submitted.has(u));
  const hosted = !!game.host;
  const iHost = game.host === me.id;
  const over = !!game.total && rounds.length >= game.total && !open; // all rounds played
  const canMerge = iHost || admin;
  const canReveal = hosted ? iHost : (admin || (iPlay && allIn));
  const canMove = hosted ? iHost : (admin || iPlay);
  const roundLabel = (n) => `Runde ${n}${game.total ? ` von ${game.total}` : ''}`;
  const finish = () => act('finishGame', { gameId: game.id }, rounds.length ? 'Partie beendet 🏁' : 'Partie verworfen');
  const stopLink = (iHost || admin) && !over && (
    <button className="gg-link" disabled={busy} style={{ alignSelf: 'center' }}
      onClick={() => { if (confirm(!rounds.some(r => r.revealedAt) ? 'Partie ohne gespielte Runde verwerfen?' : (game.teams || []).length < 2 ? 'Partie jetzt beenden?' : 'Partie jetzt beenden? Die Teams bekommen ihre Punkte für die Rangliste.')) finish(); }}>Partie beenden</button>
  );

  return (
    <div className="gg">
      <div className="gg-scoreboard">
        {teamsSorted.map(t => (
          <div key={t.id} className="gg-sb-team" style={{ borderColor: t.color }}>
            <span className="gg-sb-name" style={{ color: t.color }}>{t.name}</span>
            <span className="gg-sb-pts">{totals[t.id] || 0}</span>
            <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
          </div>
        ))}
      </div>

      {open ? (
        <div className="gg-card gg-live">
          <div className="gg-round-no">{roundLabel(rounds.length)}</div>
          <div className="gg-category">{round.category}</div>
          {iPlay && (mine && !editing ? (
            <div className="gg-mine">
              <span>Dein Begriff</span>
              <b>{mine.text}</b>
              <button className="gg-link" onClick={() => { setDraft(mine.text); setEditing(true); }}>Ändern</button>
            </div>
          ) : (
            <form className="gg-answer" onSubmit={e => { e.preventDefault(); submit(); }}>
              <input className="ww-input" value={draft} onChange={e => setDraft(e.target.value)} maxLength={60}
                placeholder="Dein Begriff …" autoCapitalize="sentences" autoComplete="off" enterKeyHint="send" />
              <button className="ww-big-cta" type="submit" disabled={!draft.trim() || sending}>
                {sending ? <span className="ww-spinner" /> : <Check size={18} />}<span>{mine ? 'Ändern' : 'Abgeben'}</span>
              </button>
            </form>
          ))}
          {!iPlay && <p className="ww-muted" style={{ margin: 0, fontSize: 13 }}>{iHost ? 'Du bist der Host. Löse auf, sobald alle abgegeben haben.' : 'Du spielst in dieser Partie nicht mit, schau einfach zu.'}</p>}
          <div className="gg-progress">
            {teamsSorted.map(t => (
              <div key={t.id} className="gg-progress-team">
                <span style={{ color: t.color }}>{t.name}</span>
                {(t.members || []).map(u => (
                  <span key={u} className={`gg-person ${submitted.has(u) ? 'done' : ''}`}>{em(u)} {nm(u)}{submitted.has(u) ? ' ✓' : ''}</span>
                ))}
              </div>
            ))}
          </div>
          {(canReveal || admin) && (
            <div className="gg-host-row">
              {canReveal && (allIn
                ? <button className="ww-big-cta" disabled={busy} onClick={() => act('reveal', { roundId: round.id })}><span>Auflösen</span></button>
                : <button className="gg-link" disabled={busy} onClick={() => { if (confirm(`${missing.map(nm).join(', ')}: noch nichts abgegeben. Trotzdem auflösen?`)) act('reveal', { roundId: round.id }); }}>Nicht länger warten und auflösen</button>
              )}
              {(iHost || admin) && <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm('Runde abbrechen? Die Antworten werden verworfen.')) act('cancelRound', {}, 'Runde abgebrochen'); }}>Runde abbrechen</button>}
            </div>
          )}
        </div>
      ) : (
        <>
          {round && <GgRoundResult round={round} no={rounds.length} teams={teamsSorted} admin={canMerge} nm={nm} em={em} busy={busy} act={act} />}
          {over ? (
            canMove ? <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={finish}><span>Zum Endstand</span></button>
              : <div className="gg-wait">Das war die letzte Runde. Gleich kommt der Endstand.</div>
          ) : iHost ? (
            <div className="gg-card">
              <div className="gg-card-head"><b>{roundLabel(rounds.length + 1)}</b><span>Deine Kategorie</span></div>
              <div className="gg-cat-row">
                <input className="ww-input" value={cat} onChange={e => setCat(e.target.value)} maxLength={60} placeholder="z. B. Obst" />
                <button className="ww-mini-btn gg-dice" onClick={rollCat} aria-label="Zufällige Kategorie">🎲</button>
              </div>
              <button className="ww-big-cta" disabled={busy || !cat.trim()} onClick={() => nextRound(cat.trim())}><span>Runde starten</span></button>
            </div>
          ) : hosted ? (
            <div className="gg-wait"><span className="ww-spinner" /> {nm(game.host)} sucht die {rounds.length ? 'nächste' : 'erste'} Kategorie aus …</div>
          ) : canMove ? (
            <button className="ww-big-cta" style={{ margin: 0 }} disabled={busy} onClick={() => nextRound()}>
              <span>{rounds.length ? 'Nächste Runde' : 'Erste Runde'}{game.total ? ` (${rounds.length + 1} von ${game.total})` : ''}</span>
            </button>
          ) : (
            <div className="gg-wait"><span className="ww-spinner" /> Gleich geht’s weiter …</div>
          )}
          {stopLink}
        </>
      )}

      {rounds.length > 1 && (
        <>
          <div className="gg-section">Bisherige Runden</div>
          {rounds.slice(0, -1).reverse().filter(r => r.revealedAt).map((r) => {
            const no = rounds.indexOf(r) + 1;
            return showRound === r.id
              ? <GgRoundResult key={r.id} round={r} no={no} teams={teamsSorted} admin={canMerge} nm={nm} em={em} busy={busy} act={act} onCollapse={() => setShowRound(null)} />
              : (
                <button key={r.id} className="gg-past" onClick={() => setShowRound(r.id)}>
                  <span className="gg-past-no">{no}</span>
                  <span className="gg-past-cat">{r.category}</span>
                  <span className="gg-past-pts">{teamsSorted.map(t => ggTeamRoundScore(r, t)).join(' : ')}</span>
                  <ChevronRight size={16} />
                </button>
              );
          })}
        </>
      )}
    </div>
  );
}

const GG_ROUNDS = [5, 10, 15, 20];

// Rounds and where the categories come from, then the teams.
function GgSetup({ me, members, usersById, event, lastGame, busy, onStart }) {
  const ids = members.map(m => m.expand?.user?.id).filter(Boolean);
  const canHost = ids.length >= 3; // the host doesn't play, two others have to
  const before = lastGame?.host && ids.includes(lastGame.host) ? lastGame.host : '';
  const [hostId, setHostId] = useState(before);
  const [total, setTotal] = useState(GG_ROUNDS.includes(lastGame?.total) ? lastGame.total : before && !lastGame.total ? 0 : 10); // 0 = open end
  const host = canHost ? hostId : '';
  const rounds = !host && !total ? 10 : total;
  const players = members.filter(m => m.expand?.user?.id !== host);
  // Last teams only if nobody would sit out or be alone because of the host.
  const keep = lastGame && (!lastGame.host || lastGame.host === host)
    && (lastGame.teams || []).every(t => (t.members || []).filter(u => u !== host).length >= 2);
  return (
    <>
      <div className="gg-card">
        <div className="gg-card-head"><b>Runden</b></div>
        <div className="gg-seg">
          {[...GG_ROUNDS, ...(host ? [0] : [])].map(n => <button key={n} className={rounds === n ? 'on' : ''} onClick={() => setTotal(n)}>{n || 'Offen'}</button>)}
        </div>
        <div className="gg-card-head"><b>Kategorien</b></div>
        <div className="gg-seg">
          <button className={host ? '' : 'on'} onClick={() => setHostId('')}>Zufällig</button>
          <button className={host ? 'on' : ''} disabled={!canHost} onClick={() => setHostId(host || me.id)}>Mit Host</button>
        </div>
        <div className="gg-hint">
          {host ? 'Der Host sucht die Kategorien aus oder schreibt eigene und spielt deshalb nicht mit.'
            : `Niemand kennt die Kategorien vorher, alle spielen mit.${canHost ? '' : ' Für einen Host braucht es mindestens 3 Leute.'}`}
        </div>
        {host && (
          <div className="gg-setup-people">
            {members.map(m => m.expand?.user).filter(Boolean).map(u => (
              <button key={u.id} className={`gg-setup-person ${host === u.id ? 'picked' : ''}`} onClick={() => setHostId(u.id)}>{u.emoji || '🙂'} {u.displayName || '?'}</button>
            ))}
          </div>
        )}
      </div>
      <GgTeamSetup key={host} members={players} usersById={usersById} event={event} lastGame={keep ? lastGame : null} busy={busy}
        onStart={(teams) => onStart({ teams, total: rounds, host })} />
    </>
  );
}

// A finished Partie with its standing.
function GgGameCard({ g, no, title, admin, act, em }) {
  const totals = ggGameTotals(g);
  const ranked = (g.teams || []).slice().sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0));
  const n = (g.rounds || []).length;
  const firsts = ranked.filter(t => ggPlaceOf(totals, t.id) === 1);
  return (
    <div className="gg-card">
      <div className="gg-card-head">
        <b>{title || `Partie ${no}`}</b>
        <span>{n} {n === 1 ? 'Runde' : 'Runden'}</span>
        {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${no} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
      </div>
      {title && ranked.length > 1 && firsts.length === 1 && <div className="gg-hint" style={{ color: 'var(--text)' }}>🏆 {firsts[0].name} gewinnt</div>}
      {ranked.length === 1 && (
        <div className="gg-hint">Zusammen gespielt: {totals[ranked[0].id] || 0} Punkte, {(g.rounds || []).filter(r => ggTeamRoundScore(r, ranked[0]) > 0).length}× gleich gedacht</div>
      )}
      {ranked.map(t => (
        <div key={t.id} className="gg-score-row">
          <span className="gg-place">{ggPlaceOf(totals, t.id)}.</span>
          <span className="gg-team-name">{t.name}</span>
          <span className="gg-emojis">{(t.members || []).map(em).join('')}</span>
          <b>{totals[t.id] || 0}</b>
        </div>
      ))}
    </div>
  );
}

function GgRoundResult({ round, no, teams, admin, nm, em, busy, act, onCollapse }) {
  const [sel, setSel] = useState({ team: null, keys: [] });
  const toggle = (teamId, key) => setSel(s => {
    if (s.team !== teamId) return { team: teamId, keys: [key] };
    return { team: teamId, keys: s.keys.includes(key) ? s.keys.filter(k => k !== key) : [...s.keys, key] };
  });
  const merges = round.merges || {};
  return (
    <div className="gg-card">
      <div className="gg-card-head" onClick={onCollapse} style={onCollapse ? { cursor: 'pointer' } : undefined}>
        <b>Runde {no}: {round.category}</b>
      </div>
      {teams.map(t => {
        const groups = ggGroups(round, t.members || []);
        const pts = ggTeamRoundScore(round, t);
        const missing = (t.members || []).filter(u => !(round.answers || {})[u]);
        const selGroups = sel.team === t.id ? groups.filter(g => sel.keys.includes(g.key)) : [];
        const selMerged = selGroups.length === 1 && selGroups[0].uids.some(u => merges[u]);
        return (
          <div key={t.id} className="gg-res-team">
            <div className="gg-res-head"><span style={{ color: t.color }}>{t.name}</span><b className={pts ? 'gg-plus' : ''}>+{pts}</b></div>
            <div className="gg-groups">
              {groups.map((g, gi) => {
                const on = sel.team === t.id && sel.keys.includes(g.key);
                const scoring = gi === 0 && g.uids.length >= 2;
                return (
                  <button key={g.key} className={`gg-group ${scoring ? 'win' : ''} ${on ? 'sel' : ''}`} disabled={!admin}
                    onClick={() => admin && toggle(t.id, g.key)}>
                    <span className="gg-group-word">{g.texts.join(' / ')}{g.uids.length > 1 ? <i> ×{g.uids.length}</i> : null}</span>
                    <span className="gg-group-who">{g.uids.map(u => `${em(u)} ${nm(u)}`).join(', ')}</span>
                  </button>
                );
              })}
              {missing.length > 0 && <span className="gg-missing">Keine Antwort: {missing.map(nm).join(', ')}</span>}
            </div>
            {admin && selGroups.length >= 2 && (
              <button className="ww-mini-btn" disabled={busy} onClick={async () => {
                if (await act('merge', { roundId: round.id, uids: selGroups.flatMap(g => g.uids), key: selGroups[0].key }, 'Zählt jetzt als gleich')) setSel({ team: null, keys: [] });
              }}>Als gleich werten</button>
            )}
            {admin && selMerged && (
              <button className="ww-mini-btn" disabled={busy} onClick={async () => {
                if (await act('merge', { roundId: round.id, uids: selGroups[0].uids, key: '' })) setSel({ team: null, keys: [] });
              }}>Wieder trennen</button>
            )}
          </div>
        );
      })}
      {admin && <div className="gg-hint">Tipp: Zwei Antworten antippen, die dasselbe meinen (z. B. „Auto" und „PKW"), dann „Als gleich werten".</div>}
    </div>
  );
}
