// ============================================================
// Chat — group chat of an event + direct messages across all events
// ============================================================

export const REACTIONS = ['❤️', '😂', '👍', '🔥', '🎉', '😮', '🕺'];

// Which conversation a message belongs to, seen from `meId`.
export function chatKeyOf(m, meId) {
  if (!m.to) return 'all';
  return m.sender === meId ? m.to : m.sender;
}

export const NO_PEOPLE = { users: {}, friends: [], incoming: [], outgoing: [], known: {} };

// What has been read, per device: the group chat per event, direct messages
// for the whole app (older versions kept those per event → merged once).
const groupKey = (eventId, meId) => `boiz_chatread_${eventId}_${meId}`;
const dmKey = (meId) => `boiz_dmread_${meId}`;
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export const loadGroupRead = (eventId, meId) => Number(load(groupKey(eventId, meId))?.all) || 0;
export const saveGroupRead = (eventId, meId, at) => save(groupKey(eventId, meId), { all: at });
export function loadDmRead(meId) {
  const have = load(dmKey(meId));
  if (have) return have;
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith('boiz_chatread_') || !k.endsWith(`_${meId}`)) continue;
      for (const [who, at] of Object.entries(load(k) || {})) if (who !== 'all') out[who] = Math.max(out[who] || 0, Number(at) || 0);
    }
  } catch { /* no storage */ }
  save(dmKey(meId), out);
  return out;
}
export const saveDmRead = (meId, map) => save(dmKey(meId), map);

// Links people share (join code, friend request) have to survive signing up,
// confirming the mail and waiting for approval, so they are parked here.
const PENDING = 'boiz_pending_link';
export function stashSharedLink() {
  try {
    const q = new URLSearchParams(window.location.search);
    const code = (q.get('code') || '').toUpperCase(); const friend = q.get('freund') || '';
    if (/^[A-Z0-9]{4,8}$/.test(code) || /^[a-z0-9]{15}$/.test(friend)) {
      save(PENDING, { code, friend, at: Date.now() });
      window.history.replaceState({}, '', window.location.pathname);
    }
  } catch { /* odd URL */ }
}
export function takeSharedLink() {
  const v = load(PENDING);
  if (!v) return null;
  try { localStorage.removeItem(PENDING); } catch { /* no storage */ }
  return Date.now() - v.at < 14 * 86400000 ? v : null;
}
