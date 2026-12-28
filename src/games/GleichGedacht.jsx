import { useState, useEffect, useMemo } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { ggAction, getMyGgAnswer, saveGgAnswer } from '../api.js';
import { ggNorm, ggTeamRoundScore, ggGameTotals, ggPlaceOf, ggGroups } from '../lib/points.js';
import { GgTeamSetup, GgPointsSettings } from '../teams.jsx';
import { ENTRANT_PALETTE } from '../ui.jsx';

// ============================================================
// Gleich gedacht — team word association. Everybody writes one word for a
// category; a team scores the size of its biggest group of identical answers
// (2 of 3 wrote "Apfel" → 2). All writes go through /api/gg/action (hooks);
// answers stay private (gg_answers) until the host reveals.
// ============================================================

const GG_CATEGORIES = [
  'Obst', 'Gemüse', 'Haustier', 'Automarke', 'Biersorte', 'Cocktail', 'Schnaps', 'Pizzabelag', 'Eissorte',
  'Käsesorte', 'Süßigkeit', 'Frühstück', 'Gewürz', 'Fast-Food-Kette', 'Supermarkt', 'Getränk auf einer Party',
  'Sportart', 'Olympische Sportart', 'Fußballverein', 'Fußballer', 'Formel-1-Fahrer', 'Musikinstrument', 'Band',
  'Rapper', 'Schlagerstar', 'Superheld', 'Disney-Film', 'Zeichentrickfigur', 'Schauspieler', 'Serie', 'Videospiel',
  'Brettspiel', 'Kartenspiel', 'Saufspiel', 'Märchen', 'Hauptstadt in Europa', 'Deutsche Stadt', 'Bundesland',
  'Urlaubsland', 'Insel', 'Fluss', 'Baum', 'Blume', 'Vogel', 'Fisch', 'Insekt', 'Zootier', 'Dinosaurier', 'Planet',
  'Körperteil', 'Beruf', 'Möbelstück', 'Küchengerät', 'Werkzeug', 'Kleidungsstück', 'Schuhmarke', 'Smartphone-App',
  'Etwas Rotes', 'Etwas Gelbes', 'Etwas, das stinkt', 'Etwas im Kühlschrank', 'Etwas im Badezimmer',
  'Etwas, das man am Strand braucht', 'Etwas, das man beim Camping dabei hat', 'Name für einen Hund',
  'Ausrede fürs Zuspätkommen', 'Typisch deutsch', 'Etwas, das nachts Geräusche macht', 'Weihnachten',
  'Silvester', 'Etwas mit Rädern', 'Etwas Rundes', 'Etwas, das man im Baumarkt kauft', 'Hunderasse',
  'Getreide', 'Nudelsorte', 'Brotsorte', 'Wurstsorte', 'Weinsorte', 'Farbe', 'Wetter', 'Emoji',
];

export function GleichGedachtView({ me, gg, members, admin, event, toast, onRefresh }) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || '?';
  const em = (id) => usersById[id]?.emoji || '🍺';

  const games = Array.isArray(gg?.games) ? gg.games : [];
  const lastGame = games[games.length - 1];
  const game = lastGame && !lastGame.finishedAt ? lastGame : null;
  const rounds = game?.rounds || [];
  const round = rounds[rounds.length - 1] || null;
  const open = !!(round && !round.revealedAt);
  const iPlay = !!game && (game.teams || []).some(t => (t.members || []).includes(me.id));
  const finished = games.filter(g => g.finishedAt);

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

  // --- host: next category ---
  const [cat, setCat] = useState('');
  const usedCats = useMemo(() => new Set(games.flatMap(g => (g.rounds || []).map(r => ggNorm(r.category)))), [games]);
  const rollCat = () => {
    const pool = GG_CATEGORIES.filter(c => !usedCats.has(ggNorm(c)) && c !== cat);
    const from = pool.length ? pool : GG_CATEGORIES;
    setCat(from[Math.floor(Math.random() * from.length)]);
  };
  const startRound = async () => {
    const c = cat.trim();
    if (!c) { rollCat(); return; }
    if (await act('newRound', { category: c })) setCat('');
  };

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showRound, setShowRound] = useState(null); // older round id to expand

  const teamColor = (i) => ENTRANT_PALETTE[i % ENTRANT_PALETTE.length];

  // ---------- no running Partie: setup + history ----------
  if (!game) {
    return (
      <div className="gg">
        <div className="gg-rules">
          <b>So geht's</b>
          <span>Alle bekommen dieselbe Kategorie und schreiben geheim einen Begriff auf. Jedes Team bekommt so viele Punkte, wie Leute aus dem Team <i>dasselbe</i> geschrieben haben. Bei „Obst" mit Apfel, Apfel, Banane gibt's 2 Punkte, ganz allein zählt nichts.</span>
        </div>
        {admin ? (
          <GgTeamSetup members={members} usersById={usersById} event={event} lastGame={lastGame} busy={busy}
            onStart={(teams) => act('startGame', { teams }, 'Partie gestartet 🧠')} />
        ) : (
          <div className="ab-empty"><div className="ab-empty-emoji">🧠</div><h3>Gerade keine Partie</h3><p>Sobald der Host eine startet, geht's hier los.</p></div>
        )}
        {finished.length > 0 && (
          <>
            <div className="gg-section">Gespielte Partien</div>
            {finished.slice().reverse().map(g => {
              const gi = games.indexOf(g);
              const totals = ggGameTotals(g);
              const ranked = (g.teams || []).slice().sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0));
              return (
                <div key={g.id} className="gg-card">
                  <div className="gg-card-head">
                    <b>Partie {gi + 1}</b>
                    <span>{(g.rounds || []).length} Runden</span>
                    {admin && <button className="gg-link danger" onClick={() => { if (confirm(`Partie ${gi + 1} löschen? Die Punkte daraus verschwinden.`)) act('deleteGame', { gameId: g.id }, 'Partie gelöscht'); }}>Löschen</button>}
                  </div>
                  {ranked.length === 1 && (
                    <div className="gg-hint">Zusammen gespielt: {totals[ranked[0].id] || 0} Punkte aus {(g.rounds || []).length} Runden, {(g.rounds || []).filter(r => ggTeamRoundScore(r, ranked[0]) > 0).length}× gleich gedacht</div>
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
            })}
          </>
        )}
        {admin && (
          <button className="gg-link" style={{ alignSelf: 'center' }} onClick={() => setSettingsOpen(true)}>Punkte fürs Leaderboard einstellen</button>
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
          <div className="gg-round-no">Runde {rounds.length}</div>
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
          {!iPlay && <p className="ww-muted" style={{ margin: 0, fontSize: 13 }}>Du spielst in dieser Partie nicht mit, schau einfach zu.</p>}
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
          {admin && (
            <div className="gg-host-row">
              <button className="ww-big-cta" disabled={busy}
                onClick={() => { if (allIn || confirm('Noch nicht alle haben abgegeben. Trotzdem auflösen?')) act('reveal'); }}>
                <span>{allIn ? 'Auflösen' : `Auflösen (${submitted.size}/${teamsSorted.reduce((n, t) => n + (t.members || []).length, 0)})`}</span>
              </button>
              <button className="gg-link danger" disabled={busy} onClick={() => { if (confirm('Runde abbrechen? Die Antworten werden verworfen.')) act('cancelRound', {}, 'Runde abgebrochen'); }}>Runde abbrechen</button>
            </div>
          )}
        </div>
      ) : (
        <>
          {round && <GgRoundResult round={round} no={rounds.length} teams={teamsSorted} admin={admin} nm={nm} em={em} busy={busy} act={act} />}
          {admin ? (
            <div className="gg-card">
              <div className="gg-card-head"><b>{rounds.length ? 'Nächste Kategorie' : 'Erste Kategorie'}</b></div>
              <div className="gg-cat-row">
                <input className="ww-input" value={cat} onChange={e => setCat(e.target.value)} maxLength={60} placeholder="z. B. Obst" />
                <button className="ww-mini-btn" onClick={rollCat} aria-label="Zufällige Kategorie">🎲</button>
              </div>
              <button className="ww-big-cta" disabled={busy} onClick={startRound}><span>{cat.trim() ? 'Runde starten' : 'Zufällige Kategorie'}</span></button>
              <button className="gg-link" disabled={busy} onClick={() => { if (confirm(!rounds.length ? 'Partie ohne gespielte Runde verwerfen?' : (game.teams || []).length < 2 ? 'Partie beenden?' : 'Partie beenden? Die Teams bekommen ihre Leaderboard-Punkte.')) act('finishGame', {}, rounds.length ? 'Partie beendet 🏁' : 'Partie verworfen'); }}>Partie beenden</button>
            </div>
          ) : (
            <div className="gg-wait"><span className="ww-spinner" /> Warte auf die {rounds.length ? 'nächste' : 'erste'} Kategorie …</div>
          )}
        </>
      )}

      {rounds.length > 1 && (
        <>
          <div className="gg-section">Bisherige Runden</div>
          {rounds.slice(0, -1).reverse().filter(r => r.revealedAt).map((r) => {
            const no = rounds.indexOf(r) + 1;
            return showRound === r.id
              ? <GgRoundResult key={r.id} round={r} no={no} teams={teamsSorted} admin={admin} nm={nm} em={em} busy={busy} act={act} onCollapse={() => setShowRound(null)} />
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
