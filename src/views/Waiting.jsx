import { useState } from 'react';
import { X, Hourglass, Bell } from 'lucide-react';
import { ensurePushSubscription } from '../api.js';
import { PollCard } from './Polls.jsx';
import { ScheduleView } from './Schedule.jsx';

export function WaitingScreen({ event, onLeave, me, polls = [], pollVotes = [], onVote, schedule, scheduleOn }) {
  const [notifPerm, setNotifPerm] = useState(() =>
    'Notification' in window ? Notification.permission : 'unsupported'
  );
  const requestPermission = async () => {
    const result = await Notification.requestPermission();
    setNotifPerm(result);
    if (result === 'granted') ensurePushSubscription();
  };
  const openPolls = (polls || []).filter(p => !p.closed);
  return (
    <div className="ww-waiting">
      <Hourglass size={64} className="ww-waiting-icon" />
      <h2 className="ww-display ww-title-big">Noch nicht gestartet</h2>
      <p className="ww-muted">
        Der Host hat <b>{event.name}</b> noch nicht aktiv gesetzt.<br />
        Sobald es losgeht, aktualisiert sich die App automatisch.
      </p>
      {notifPerm === 'default' && (
        <div className="ww-notif-banner">
          <button className="ww-big-cta" style={{ marginTop: 0, maxWidth: 300 }} onClick={requestPermission}>
            <Bell size={18} /><span>Benachrichtigung erlauben</span>
          </button>
          <div className="ww-muted" style={{ fontSize: 11, textAlign: 'center' }}>
            Einmalige Erlaubnis — wir schicken nur wenn das Event startet.
          </div>
        </div>
      )}
      {notifPerm === 'granted' && (
        <div className="ww-notif-banner-ok">
          <Bell size={13} /><span>Benachrichtigung aktiv — du kriegst Bescheid wenn es losgeht.</span>
        </div>
      )}
      {scheduleOn && Array.isArray(schedule?.entries) && schedule.entries.length > 0 && (
        <div className="ww-waiting-polls">
          <div className="ww-section-head"><span>🗓️</span><h3>Programm</h3></div>
          <ScheduleView schedule={schedule} admin={false} onPatch={() => {}} eventStart={event.date} eventEnd={event.endDate} />
        </div>
      )}
      {openPolls.length > 0 && onVote && (
        <div className="ww-waiting-polls">
          <div className="ww-section-head"><span>📊</span><h3>Umfragen</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {openPolls.map(p => (
              <PollCard
                key={p.id} poll={p} me={me} admin={false} members={[]}
                votes={pollVotes.filter(v => v.poll === p.id)}
                onVote={onVote} onUpdate={() => {}} onDelete={() => {}}
              />
            ))}
          </div>
        </div>
      )}
      <button className="ww-text-btn" onClick={onLeave}><X size={14} /> Event verlassen</button>
    </div>
  );
}
