import { useMemo, useState, useContext } from 'react';
import { ChevronRight, Trophy } from 'lucide-react';
import {
  greeting, fmtEur, nextScheduleEntry, formatScheduleDay, localISODay, formatEventDates,
} from '../lib/format.js';
import {
  JEO_GEN_STALE_MS, kittySettlement, swTurnInfo, WZ_MODE, wzTurnInfo, partyInfo, computeTotalPoints,
} from '../lib/points.js';
import { CouplesContext } from '../teams.jsx';
import { PushHint } from './PushHint.jsx';
import { MirrorBall, PageHeader, StatPill, rankBadge } from '../ui.jsx';

// ============================================================
// Start tab: what needs me right now + the standings
// ============================================================

export function StartView({
  me, event, members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party,
  challenges, challengeVotes, challengeEntries, kitty, polls, pollVotes, schedule, modules,
  onGo, onShowUserDetail,
}) {
  const usersById = useMemo(() => {
    const m = {};
    for (const mem of members) if (mem.expand?.user) m[mem.expand.user.id] = mem.expand.user;
    return m;
  }, [members]);
  const nm = (id) => usersById[id]?.displayName || 'Jemand';

  const cards = useMemo(() => {
    const out = [];
    if (modules.includes('challenges')) {
      const mine = challenges.filter(c => !c.group && c.toUser === me.id && c.status !== 'done' && c.status !== 'failed');
      const myEntries = challengeEntries.filter(en => (en.user === me.id || en.partner === me.id) && (en.status || 'pending') === 'pending');
      const n = mine.length + myEntries.length;
      if (n) {
        const first = mine[0];
        out.push({
          key: 'chal-mine', icon: '🎯', tone: 'accent',
          title: n === 1 ? 'Eine Challenge wartet auf dich' : `${n} Challenges warten auf dich`,
          sub: (() => {
            const c = first || challenges.find(x => x.id === myEntries[0]?.challenge);
            return c ? `${nm(c.fromUser)}: ${c.text}` : 'Tippen zum Ansehen';
          })(),
          go: ['challenges', first?.id || myEntries[0]?.challenge],
        });
      }
      const voted = (cid, phase) => challengeVotes.some(v => v.challenge === cid && v.voter === me.id && v.phase === phase);
      const pending = challenges.filter(c => !c.group && !c.secret && c.toUser !== me.id
        && ((c.status === 'voting' && !voted(c.id, 'points')) || (c.status === 'judging' && !voted(c.id, 'done'))));
      if (pending.length) {
        const c = pending[0];
        out.push({
          key: 'chal-vote', icon: '🗳️',
          title: pending.length === 1 ? 'Deine Stimme fehlt' : `${pending.length} Abstimmungen warten`,
          sub: c.status === 'voting' ? `Wie viele Punkte für ${nm(c.toUser)}?` : `Hat ${nm(c.toUser)} es geschafft?`,
          go: ['challenges', c.id],
        });
      }
    }
    if (modules.includes('jeopardy')) {
      const rs = jeopardy?.rounds || [];
      const last = rs[rs.length - 1];
      const gen = jeopardy?.gen;
      if (gen?.status === 'running' && Date.now() - (Date.parse(gen.startedAt || '') || 0) < JEO_GEN_STALE_MS) {
        const done = Object.keys(gen.parts || {}).length;
        out.push({ key: 'jeo-gen', icon: <span className="ww-spinner" style={{ color: 'var(--amber)' }} />, title: 'Jeopardy wird vorbereitet', sub: `Fragen werden geschrieben · ${done}/${(gen.categories || []).length} Kategorien`, go: ['jeopardy'] });
      } else if (last && !last.finishedAt) {
        out.push({ key: 'jeo', icon: '🎤', tone: 'live', title: 'Jeopardy läuft', sub: `Runde ${rs.length} · mitspielen`, go: ['jeopardy'] });
      }
    }
    if (modules.includes('skala')) {
      const { game: g, turn: t, team } = partyInfo(party.skala);
      const mine = !!team && team.members.includes(me.id);
      if (t && t.performer === me.id && t.phase === 'clue') out.push({ key: 'skala', icon: '🌡️', tone: 'live', title: 'Boizometer: Du bist dran', sub: `${t.cat}: nenn ein Beispiel für deine Zahl`, go: ['skala'] });
      else if (t && mine && t.phase === 'guess' && t.performer !== me.id) out.push({ key: 'skala', icon: '🌡️', tone: 'live', title: 'Boizometer: Dein Team rät', sub: t.clue ? `${t.cat}: „${t.clue}"` : t.cat, go: ['skala'] });
      else if (g) out.push({ key: 'skala', icon: '🌡️', title: 'Boizometer läuft', sub: team ? `${team.name} · ${t.cat}` : 'Partie läuft', go: ['skala'] });
    }
    if (modules.includes('imposter')) {
      const { game: g } = partyInfo(party.imposter);
      const r = g?.rounds?.[g.rounds.length - 1];
      if (r) {
        const todo = !g.players.includes(me.id) || r.phase === 'done' ? null
          : r.phase === 'vote' ? (r.voted.includes(me.id) ? null : 'Stimm ab, wer der Imposter ist')
          : r.phase === 'guess' ? (r.imps.includes(me.id) && r.accused.includes(me.id) ? 'Erwischt! Errätst du das Wort?' : null)
          : 'Schau dir heimlich dein Wort an';
        out.push({ key: 'imposter', icon: '🕵️', tone: todo ? 'live' : undefined, title: 'Imposter läuft', sub: todo || `Runde ${g.rounds.length}`, go: ['imposter'] });
      }
    }
    if (modules.includes('wortzirkus')) {
      const { game: g, turn: t, team } = wzTurnInfo(wz);
      if (t && t.performer === me.id) out.push({ key: 'wz', icon: '🎪', tone: 'live', title: 'BoizTivity: Du bist dran', sub: `${WZ_MODE[t.mode]?.icon} ${WZ_MODE[t.mode]?.you}`, go: ['wortzirkus'] });
      else if (g) out.push({ key: 'wz', icon: '🎪', title: 'BoizTivity läuft', sub: team ? `${team.name} ist dran · ${WZ_MODE[t.mode]?.label}` : 'Partie läuft', go: ['wortzirkus'] });
    }
    if (modules.includes('stichwort')) {
      const { game: g, turn: t, iTip, iGuess } = swTurnInfo(sw, me.id);
      if (t && iTip && !t.clue && !g.local) out.push({ key: 'sw', icon: '🗝️', tone: 'live', title: 'BoizNames: Du gibst den Hinweis', sub: 'Dein Team wartet auf den nächsten Hinweis', go: ['stichwort'] });
      else if (t && iGuess && t.clue) out.push({ key: 'sw', icon: '🗝️', tone: 'live', title: `BoizNames: „${t.clue.word}" · ${t.clue.n}`, sub: 'Dein Team rät, tipp die Wörter an', go: ['stichwort'] });
      else if (g) out.push({ key: 'sw', icon: '🗝️', title: 'BoizNames läuft', sub: `Zug ${g.turns.length}`, go: ['stichwort'] });
    }
    if (modules.includes('gleich_gedacht')) {
      const gs = Array.isArray(gg?.games) ? gg.games : [];
      const g = gs[gs.length - 1];
      const rr = g && !g.finishedAt ? (g.rounds || []) : [];
      const r = rr[rr.length - 1];
      if (r && !r.revealedAt) {
        const plays = (g.teams || []).some(t => (t.members || []).includes(me.id));
        const done = (r.submitted || []).includes(me.id);
        out.push(plays && !done
          ? { key: 'gg', icon: '🧠', tone: 'live', title: `Gleich gedacht: „${r.category}"`, sub: 'Schreib deinen Begriff', go: ['gleich_gedacht'] }
          : { key: 'gg', icon: '🧠', title: 'Gleich gedacht läuft', sub: `Runde ${rr.length} · „${r.category}"`, go: ['gleich_gedacht'] });
      }
    }
    const openPolls = polls.filter(p => !p.closed && !pollVotes.some(v => v.poll === p.id && v.user === me.id));
    if (openPolls.length) {
      out.push({
        key: 'poll', icon: '📊',
        title: openPolls.length === 1 ? 'Neue Umfrage' : `${openPolls.length} offene Umfragen`,
        sub: openPolls[0].question, go: ['polls'],
      });
    }
    const users = members.map(m => m.expand?.user).filter(Boolean);
    const ext = (Array.isArray(kitty?.externals) ? kitty.externals : []).map(x => ({ id: x.id }));
    const txs = kittySettlement(kitty?.expenses || [], [...users, ...ext]);
    const owe = txs.filter(t => t.from === me.id).reduce((s, t) => s + t.amount, 0);
    const get = txs.filter(t => t.to === me.id).reduce((s, t) => s + t.amount, 0);
    if (owe > 0.005) out.push({ key: 'kitty', icon: '💸', title: `Du schuldest ${fmtEur(owe)}`, sub: 'Im Kassensturz siehst du, an wen', go: ['kitty'] });
    else if (get > 0.005) out.push({ key: 'kitty', icon: '💰', title: `Du bekommst ${fmtEur(get)}`, sub: 'Im Kassensturz siehst du, von wem', go: ['kitty'] });
    return out;
  }, [me.id, modules, challenges, challengeVotes, challengeEntries, jeopardy, gg, sw, wz, party, polls, pollVotes, kitty, members, usersById]);

  const next = nextScheduleEntry(schedule);

  return (
    <div className="ab-page">
      <MirrorBall size={70} hang />
      <PageHeader title={`${greeting()}, ${(me.displayName || '').split(' ')[0] || 'du'}`} subtitle={formatEventDates(event)} />
      <PushHint />

      {cards.length > 0 && (
        <section className="ab-section">
          <div className="ab-section-title">Für dich</div>
          <div className="ab-cards">
            {cards.map(c => (
              <button key={c.key} className={`ab-card ${c.tone || ''}`} onClick={() => onGo(...c.go)}>
                <span className="ab-card-icon">{c.icon}</span>
                <span className="ab-card-main">
                  <span className="ab-card-title">{c.title}</span>
                  {c.sub && <span className="ab-card-sub">{c.sub}</span>}
                </span>
                <ChevronRight size={18} className="ab-row-chev" />
              </button>
            ))}
          </div>
        </section>
      )}

      {next && (
        <section className="ab-section">
          <div className="ab-section-title">Als Nächstes</div>
          <button className="ab-card" onClick={() => onGo('schedule')}>
            <span className="ab-card-icon time">
              <b>{next.time || '—'}</b>
              <small>{next.day === localISODay(new Date()) ? 'heute' : formatScheduleDay(next.day).split(',')[0]}</small>
            </span>
            <span className="ab-card-main">
              <span className="ab-card-title">{next.title}</span>
              {next.location && <span className="ab-card-sub">📍 {next.location}</span>}
            </span>
            <ChevronRight size={18} className="ab-row-chev" />
          </button>
        </section>
      )}

      <OverviewView me={me} members={members} statsMap={statsMap} competitions={competitions} matches={matches} jeopardy={jeopardy} gg={gg} sw={sw} wz={wz} party={party} challenges={challenges} challengeEntries={challengeEntries} onShowUserDetail={onShowUserDetail} />
    </div>
  );
}

// ============================================================
// Overview (leaderboard / standings)
// ============================================================

function OverviewView({ me, members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, onShowUserDetail }) {
  const leaderboard = useMemo(() => members
    .map(m => {
      const u = m.expand?.user; if (!u) return null;
      const s = statsMap[u.id] || {};
      return { ...u, points: computeTotalPoints(u.id, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party) };
    })
    .filter(Boolean)
    .sort((a, b) => b.points - a.points),
    [members, statsMap, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries]);

  const myEntry = leaderboard.find(u => u.id === me.id);
  const rankOf = (list, x) => list.filter(y => y.points > x.points).length; // ties share a place
  const couples = useContext(CouplesContext);
  const [byCouple, setByCouple] = useState(false);
  const showCouples = byCouple && couples.length > 1;
  const rows = !showCouples ? leaderboard : couples.map(c => {
    const [a, b] = c.map(id => leaderboard.find(u => u.id === id));
    return a && b ? {
      id: c.join('|'), emoji: `${a.emoji || '🍺'}${b.emoji || '🍺'}`, displayName: `${a.displayName} & ${b.displayName}`,
      points: a.points + b.points, mine: c.includes(me.id), couple: true,
    } : null;
  }).filter(Boolean).sort((a, b) => b.points - a.points);
  const maxPoints = Math.max(1, ...rows.map(u => u.points));

  return (
    <>
      <div className="ww-stats-row">
        <StatPill label="Punkte" value={myEntry?.points || 0} accent />
        <StatPill label="Rang" value={myEntry ? `#${rankOf(leaderboard, myEntry) + 1}` : '–'} />
      </div>
      <section className="ww-section">
        <div className="ww-section-head"><Trophy size={16} /><h3>Rangliste</h3></div>
        {couples.length > 1 && (
          <div className="ch-seg" role="tablist" style={{ marginBottom: 10 }}>
            <button role="tab" aria-selected={!showCouples} className={!showCouples ? 'on' : ''} onClick={() => setByCouple(false)}>Einzeln</button>
            <button role="tab" aria-selected={showCouples} className={showCouples ? 'on' : ''} onClick={() => setByCouple(true)}>💞 Pärchen</button>
          </div>
        )}
        <div className="ww-board">
          {rows.map((u) => (
            <button key={u.id} className={`ww-board-row clickable ${u.id === me.id || u.mine ? 'me' : ''} ${u.couple ? 'couple' : ''}`} onClick={() => !u.couple && onShowUserDetail?.(u.id)}>
              <div className="ww-board-rank">{rankBadge(rankOf(rows, u))}</div>
              <div className="ww-board-emoji">{u.emoji || '🍺'}</div>
              <div className="ww-board-name">{u.displayName || u.email}{u.id === me.id && <span className="ww-you">du</span>}</div>
              <div className="ww-board-bar-wrap">
                <div className="ww-board-bar" style={{ width: `${(u.points / maxPoints) * 100}%` }} />
              </div>
              <div className="ww-board-pts">{u.points}<span>Pkt</span></div>
            </button>
          ))}
          {leaderboard.length === 0 && <div className="ww-empty">Noch hat niemand Punkte. Ran an die Spiele!</div>}
        </div>
      </section>
    </>
  );
}
