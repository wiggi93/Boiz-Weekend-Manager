// ============================================================
// Chat — group chat of the event + direct messages
// ============================================================

// Which conversation a message belongs to, seen from `meId`.
export function chatKeyOf(m, meId) {
  if (!m.to) return 'all';
  return m.sender === meId ? m.to : m.sender;
}
