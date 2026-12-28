import { useState, useMemo } from 'react';
import { Plus, X, Check } from 'lucide-react';
import { localISODay, formatScheduleDay } from '../lib/format.js';
import { appConfirm, ModuleSettingsDrawer } from '../ui.jsx';

// ============================================================
// Programm / Zeitplan
// ============================================================

// Cross-platform maps link: opens the maps app on mobile, web map on desktop.
function mapsUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

// Enumerate ISO days (YYYY-MM-DD) from start to end inclusive. Open-ended
// (no start) → []. End missing → just the single start day.
function enumerateDays(start, end) {
  if (!start) return [];
  const out = [];
  const s = new Date(start + 'T00:00:00');
  if (isNaN(s.getTime())) return [];
  const e = end ? new Date(end + 'T00:00:00') : s;
  if (isNaN(e.getTime()) || e < s) return [start];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    out.push(localISODay(d));
    if (out.length > 60) break; // safety
  }
  return out;
}

export function ScheduleView({ schedule, admin, onPatch, eventStart, eventEnd }) {
  const [editing, setEditing] = useState(null); // entry being edited, or {} for new
  const eventDays = useMemo(() => enumerateDays(eventStart, eventEnd), [eventStart, eventEnd]);
  const openEnded = !eventStart && !eventEnd;

  const entries = useMemo(() => {
    const list = Array.isArray(schedule?.entries) ? [...schedule.entries] : [];
    list.sort((a, b) => (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || ''));
    return list;
  }, [schedule]);

  // group by day; for fixed-range events pre-seed every event day so the plan
  // mirrors the event's timeframe (empty days show a hint).
  const groups = useMemo(() => {
    const m = new Map();
    for (const d of eventDays) m.set(d, []);
    for (const e of entries) {
      const k = e.day || '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(e);
    }
    return [...m.entries()].sort((a, b) => (a[0] || '').localeCompare(b[0] || ''));
  }, [entries, eventDays]);

  const saveEntry = (entry) => {
    const list = Array.isArray(schedule?.entries) ? [...schedule.entries] : [];
    if (entry.id) {
      const idx = list.findIndex(x => x.id === entry.id);
      if (idx >= 0) list[idx] = entry; else list.push(entry);
    } else {
      list.push({ ...entry, id: String(Date.now()) });
    }
    onPatch({ entries: list });
    setEditing(null);
  };
  const deleteEntry = async (id) => {
    if (!await appConfirm('Programmpunkt löschen?')) return;
    const list = (schedule?.entries || []).filter(x => x.id !== id);
    onPatch({ entries: list });
  };

  return (
    <div className="ww-sched">
      {admin && (
        <button className="ww-big-cta" style={{ marginTop: 0 }} onClick={() => setEditing({ day: eventDays[0] || '' })}>
          <Plus size={18} /><span>Programmpunkt</span>
        </button>
      )}

      {entries.length === 0 && eventDays.length === 0 && (
        <div className="ww-empty" style={{ marginTop: 14 }}>
          {admin ? 'Noch nichts geplant — füge den ersten Programmpunkt hinzu.' : 'Der Host hat noch kein Programm eingetragen.'}
        </div>
      )}

      {groups.map(([day, items]) => (
        <div key={day || 'none'} className="ww-sched-day">
          <div className="ww-sched-day-head">{formatScheduleDay(day)}</div>
          {items.length === 0 && (
            <div className="ww-sched-empty">{admin ? 'Noch nichts geplant für diesen Tag.' : 'Nichts geplant.'}</div>
          )}
          <div className="ww-sched-list">
            {items.map(e => (
              <div key={e.id} className="ww-sched-item">
                <div className="ww-sched-time">{e.time || '—'}</div>
                <div className="ww-sched-body">
                  <div className="ww-sched-title">{e.title}</div>
                  {e.location && <div className="ww-sched-loc">📍 {e.location}</div>}
                  {e.address && (
                    <a className="ww-sched-addr" href={mapsUrl(e.address)} target="_blank" rel="noopener noreferrer">
                      🗺️ {e.address}
                    </a>
                  )}
                  {e.note && <div className="ww-sched-note">{e.note}</div>}
                </div>
                {admin && (
                  <div className="ww-sched-actions">
                    <button className="ww-mini-btn" onClick={() => setEditing(e)}>✎</button>
                    <button className="ww-mini-btn red" onClick={() => deleteEntry(e.id)}><X size={12} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      {editing && admin && (
        <ScheduleEntryDrawer entry={editing} onSave={saveEntry} onClose={() => setEditing(null)} eventDays={eventDays} openEnded={openEnded} />
      )}
    </div>
  );
}

function ScheduleEntryDrawer({ entry, onSave, onClose, eventDays = [], openEnded = false }) {
  const [day, setDay] = useState(entry.day || eventDays[0] || '');
  const [time, setTime] = useState(entry.time || '');
  const [title, setTitle] = useState(entry.title || '');
  const [location, setLocation] = useState(entry.location || '');
  const [address, setAddress] = useState(entry.address || '');
  const [note, setNote] = useState(entry.note || '');
  const valid = title.trim().length >= 2;
  // Fixed-range events: pick from the event's days. Open-ended: free date input.
  const useDropdown = eventDays.length > 0;
  // Ensure the currently-edited day is selectable even if it's outside the range.
  const dayOptions = useDropdown && day && !eventDays.includes(day) ? [day, ...eventDays] : eventDays;
  return (
    <ModuleSettingsDrawer title={entry.id ? '🗓️ Programmpunkt bearbeiten' : '🗓️ Neuer Programmpunkt'} onClose={onClose}>
      <label className="ww-label">Titel</label>
      <input className="ww-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="z.B. Abendessen im Restaurant" />
      <div className="ww-grid2">
        <div>
          <label className="ww-label">TAG</label>
          {useDropdown ? (
            <select className="ww-input" value={day} onChange={e => setDay(e.target.value)}>
              {dayOptions.map(d => <option key={d} value={d}>{formatScheduleDay(d)}</option>)}
            </select>
          ) : (
            <input className="ww-input" type="date" value={day} onChange={e => setDay(e.target.value)} />
          )}
        </div>
        <div>
          <label className="ww-label">Uhrzeit</label>
          <input className="ww-input" type="time" value={time} onChange={e => setTime(e.target.value)} />
        </div>
      </div>
      <label className="ww-label">Ort</label>
      <input className="ww-input" value={location} onChange={e => setLocation(e.target.value)} maxLength={80} placeholder="z.B. Trattoria Bella" />
      <label className="ww-label">Adresse (öffnet die Karten-App)</label>
      <input className="ww-input" value={address} onChange={e => setAddress(e.target.value)} maxLength={160} placeholder="z.B. Hauptstr. 1, 79100 Freiburg" />
      <label className="ww-label">Notiz (optional)</label>
      <textarea className="ww-textarea" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="z.B. Tisch auf Disco reserviert, Dresscode leger" />
      <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid}
        onClick={() => onSave({ ...entry, day, time, title: title.trim(), location: location.trim(), address: address.trim(), note: note.trim() })}>
        <Check size={18} /><span>Speichern</span>
      </button>
    </ModuleSettingsDrawer>
  );
}
