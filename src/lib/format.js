export const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Noch wach';
  if (h < 11) return 'Moin';
  if (h < 18) return 'Servus';
  return 'Na';
};

export const fmtEur = (n) => `${(Math.round(n * 100) / 100).toFixed(2).replace('.', ',')} €`;

// Cross-platform maps link: opens the maps app on mobile, web map on desktop.
export const mapsUrl = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export const sortProgram = (entries) => (Array.isArray(entries) ? [...entries] : [])
  .sort((a, b) => (a.day || '9999').localeCompare(b.day || '9999') || (a.time || '99').localeCompare(b.time || '99'));

const entryStart = (e) => new Date(`${e.day}T${e.time || '00:00'}:00`);

// What is on right now (started within the last 3 hours, nothing newer began)
// and everything still ahead. Entries without a time count for their whole
// day, entries without a day always count as still ahead.
export function programNow(schedule, now = new Date()) {
  const list = sortProgram(schedule?.entries);
  const today = localISODay(now);
  const upcoming = list.filter(e => !e.day || (e.time ? entryStart(e) > now : e.day >= today));
  // Something with a time in the next hours beats today's entries without one.
  const soon = upcoming.findIndex(e => e.day && e.time && entryStart(e) - now < 12 * 3600000);
  if (soon > 0) upcoming.unshift(...upcoming.splice(soon, 1));
  const last = list.filter(e => e.day && e.time && entryStart(e) <= now).pop();
  return { current: last && now - entryStart(last) < 3 * 3600000 ? last : null, upcoming };
}

// "in 20 Min", "heute, 19:00 Uhr", "heute Nacht, 00:00 Uhr", "Do., 31. Dez., 19:00 Uhr"
export function programWhen(e, now = new Date(), short = false) {
  const clock = e.time ? (short ? e.time : `${e.time} Uhr`) : '';
  if (!e.day) return clock || 'Zeit offen';
  if (e.time && !short) {
    const min = Math.ceil((entryStart(e) - now) / 60000);
    if (min > 0 && min <= 60) return `in ${min} Min`;
  }
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  let day;
  if (e.day === localISODay(now)) day = short && clock ? '' : 'heute';
  else if (e.day === localISODay(tomorrow)) day = e.time && e.time < '05:00' ? (short ? '' : 'heute Nacht') : 'morgen';
  else day = entryStart(e).toLocaleDateString('de-DE', short ? { weekday: 'short' } : { weekday: 'short', day: 'numeric', month: 'short' });
  return [day, clock].filter(Boolean).join(short ? ' ' : ', ');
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
