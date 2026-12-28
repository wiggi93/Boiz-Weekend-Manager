import { ChevronRight } from 'lucide-react';
import { MirrorBall } from '../ui.jsx';
import { formatEventDates } from '../lib/format.js';
import { PollCard } from './Polls.jsx';
import { PushHint } from './PushHint.jsx';
import { ScheduleView } from './Schedule.jsx';

// Start page while the host hasn't opened the event yet.
export function WaitingScreen({ event, me, polls = [], pollVotes = [], onVote, schedule, challenges = [], challengeEntries = [], onGo }) {
  const openPolls = polls.filter(p => !p.closed);
  const open = [
    ...challenges.filter(c => !c.group && c.toUser === me.id && c.status !== 'done' && c.status !== 'failed'),
    ...challengeEntries.filter(en => (en.user === me.id || en.partner === me.id) && (en.status || 'pending') === 'pending').map(en => challenges.find(c => c.id === en.challenge)),
  ].filter(Boolean);
  const day = event.date ? new Date(`${String(event.date).slice(0, 10)}T00:00:00`) : null;
  const left = day ? Math.round((day - new Date().setHours(0, 0, 0, 0)) / 86400000) : null;
  return (
    <div className="ab-page wt">
      <div className="wt-hero">
        <MirrorBall size={96} hang />
        {left > 0 ? <><b className="wt-days">{left}</b><span className="wt-unit">{left === 1 ? 'Tag noch' : 'Tage noch'}</span></>
          : <span className="wt-soon">{left === 0 ? 'Heute geht’s los' : 'Bald geht’s los'}</span>}
        <h1 className="ab-title">{event.name}</h1>
        <span className="ab-subtitle">{formatEventDates(event)}</span>
      </div>
      <p className="ab-hint wt-text">Die Spiele öffnen sich, sobald der Host das Event startet. Schreiben und Challenges gehen schon.</p>
      {open.length > 0 && (
        <button className="ab-card accent wt-chal" onClick={() => onGo('challenges', open[0].id)}>
          <span className="ab-card-icon">🎯</span>
          <span className="ab-card-main">
            <span className="ab-card-title">{open.length === 1 ? 'Eine Challenge wartet auf dich' : `${open.length} Challenges warten auf dich`}</span>
            <span className="ab-card-sub">{open[0].text}</span>
          </span>
          <ChevronRight size={18} className="ab-row-chev" />
        </button>
      )}
      <PushHint />
      {Array.isArray(schedule?.entries) && schedule.entries.length > 0 && (
        <>
          <h2 className="ab-section-title">Programm</h2>
          <ScheduleView schedule={schedule} admin={false} onPatch={() => {}} eventStart={event.date} eventEnd={event.endDate} />
        </>
      )}
      {openPolls.length > 0 && (
        <>
          <h2 className="ab-section-title">Umfragen</h2>
          <div className="ab-cards">
            {openPolls.map(p => (
              <PollCard key={p.id} poll={p} me={me} admin={false} members={[]} votes={pollVotes.filter(v => v.poll === p.id)}
                onVote={onVote} onUpdate={() => {}} onDelete={() => {}} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
