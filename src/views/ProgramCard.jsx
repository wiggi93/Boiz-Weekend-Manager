import { useState, useEffect } from 'react';
import { ChevronRight } from 'lucide-react';
import { mapsUrl, programNow, programWhen } from '../lib/format.js';

// The programme on the start page: what is on, what comes next, what follows.
// Renders nothing while there is no programme (or once it is over).
export function ProgramCard({ schedule, unread, onOpen }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);

  const { current, upcoming } = programNow(schedule, now);
  const main = current || upcoming[0];
  if (!main) return null;
  const rest = current ? upcoming : upcoming.slice(1);
  const shown = rest.slice(0, 3);
  const more = rest.length - shown.length;

  return (
    <section className="ab-section pc">
      <div className="pc-head">
        <h2 className="ab-section-title">Programm{unread && <span className="pc-dot" aria-label="Neu" />}</h2>
        <button className="pc-all" onClick={onOpen}>Alles ansehen</button>
      </div>
      <div className="pc-card">
        <button className="pc-main" onClick={onOpen}>
          <span className="pc-when">{current ? `Seit ${main.time} Uhr` : `Als Nächstes: ${programWhen(main, now)}`}</span>
          <span className="pc-title">{main.title}</span>
          {main.location && <span className="pc-sub">📍 {main.location}</span>}
          {main.note && <span className="pc-sub">{main.note}</span>}
        </button>
        {main.address && (
          <a className="pc-map" href={mapsUrl(main.address)} target="_blank" rel="noopener noreferrer">🗺️ Route öffnen</a>
        )}
        {shown.length > 0 && (
          <button className="pc-rest" onClick={onOpen}>
            {shown.map(e => (
              <span key={e.id} className="pc-row">
                <span className="pc-row-when">{programWhen(e, now, true)}</span>
                <span className="pc-row-title">{e.title}</span>
              </span>
            ))}
            {more > 0 && <span className="pc-more">{more === 1 ? 'und 1 weiterer Punkt' : `und ${more} weitere Punkte`} <ChevronRight size={14} /></span>}
          </button>
        )}
      </div>
    </section>
  );
}
