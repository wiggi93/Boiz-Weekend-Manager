export const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Noch wach';
  if (h < 11) return 'Moin';
  if (h < 18) return 'Servus';
  return 'Na';
};

export const fmtEur = (n) => `${(Math.round(n * 100) / 100).toFixed(2).replace('.', ',')} €`;

// Next upcoming schedule entry (today or later), or null.
export function nextScheduleEntry(schedule) {
  const list = Array.isArray(schedule?.entries) ? schedule.entries : [];
  const now = new Date();
  const today = localISODay(now);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return list
    .filter(e => e.day && (e.day > today || (e.day === today && (!e.time || e.time >= hhmm))))
    .sort((a, b) => (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || ''))[0] || null;
}

export function msgTime(m) {
  const t = Date.parse(String(m?.created || '').replace(' ', 'T'));
  return Number.isFinite(t) ? t : 0;
}

export const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

export function formatNotifTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'));
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'gerade eben';
    if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min`;
    if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std`;
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

export function formatScheduleDay(day) {
  if (!day) return 'Ohne Datum';
  try {
    const d = new Date(day + 'T00:00:00');
    if (isNaN(d.getTime())) return day;
    return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' });
  } catch { return day; }
}

// Format a Date as a local ISO day (YYYY-MM-DD). Avoids toISOString(), which
// converts to UTC and can shift the date by ±1 in non-UTC timezones.
export function localISODay(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const fmtRelTime = (iso) => {
  if (!iso) return '';
  const d = new Date(String(iso).replace(' ', 'T'));
  if (isNaN(d)) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'gerade eben';
  if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std.`;
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' · ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
};

function formatDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return iso; }
}

// Compact date used inside a range (no weekday/year noise).
function formatDateShort(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  } catch { return iso; }
}

// Human label for an event's timeframe. 
export function formatEventDates(ev) {
  if (!ev) return '';
  const { date, endDate } = ev;
  if (!date && !endDate) return 'Ohne festes Datum';
  if (date && endDate && endDate !== date) {
    return `${formatDateShort(date)} – ${formatDateShort(endDate)}`;
  }
  return formatDate(date || endDate);
}

// What went wrong, for a toast: no status codes, our own (German) server
// messages as they are.
export function failText(e, what = 'Das hat nicht geklappt') {
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || e?.status === 0) return 'Keine Verbindung. Versuch es gleich noch mal.';
  const msg = e?.response?.message || '';
  if (e?.status === 400 && msg && !/^(failed|something|the re|an error|only|missing|invalid)/i.test(msg)) return msg;
  if (e?.status === 403) return 'Das darfst du hier nicht.';
  if (e?.status === 413) return 'Die Datei ist zu groß.';
  return `${what}. Versuch es noch mal.`;
}

export function statusLabel(ev) {
  if (ev?.active) return 'Live';
  const last = String(ev?.endDate || ev?.date || '').slice(0, 10);
  if (!last) return 'Pausiert';
  return last < localISODay(new Date()) ? 'Vorbei' : String(ev.date || last).slice(0, 10) > localISODay(new Date()) ? 'Geplant' : 'Pausiert';
}
