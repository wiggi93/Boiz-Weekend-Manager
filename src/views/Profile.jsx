import { useState } from 'react';
import { Check, LogOut } from 'lucide-react';
import { EMOJI_AVATARS, EmojiAvatarPicker } from '../ui.jsx';
import { PushHint } from './PushHint.jsx';

const NOTIF_CATEGORIES = [
  { k: 'message',   icon: '💬', title: 'Direktnachrichten' },
  { k: 'group',     icon: '👥', title: 'Gruppenchat' },
  { k: 'friend',    icon: '🤝', title: 'Freundschaftsanfragen' },
  { k: 'challenge', icon: '🎯', title: 'Challenges', sub: 'Neue Aufgaben, Abstimmungen, Ergebnisse' },
  { k: 'game',      icon: '🎲', title: 'Spiele', sub: 'Wenn eine Runde startet oder du dran bist' },
  { k: 'money',     icon: '💸', title: 'Kassensturz', sub: 'Neue Ausgaben mit deinem Anteil' },
  { k: 'event',     icon: '📢', title: 'Event', sub: 'Einladungen, Ansagen und wenn es losgeht' },
];

export function ProfileView({ me, onSave, onSavePrefs, onLogout }) {
  const [prefs, setPrefs] = useState(() => (me.notifPrefs && typeof me.notifPrefs === 'object' ? me.notifPrefs : {}));
  const togglePref = (k) => {
    const next = { ...prefs, [k]: prefs[k] === false };
    setPrefs(next);
    onSavePrefs(next);
  };
  const [displayName, setDisplayName] = useState(me.displayName || '');
  const [emoji, setEmoji] = useState(me.emoji || EMOJI_AVATARS[0]);
  const blocked = 'Notification' in window && Notification.permission === 'denied';
  const dirty = displayName.trim() !== (me.displayName || '') || emoji !== (me.emoji || '');
  const valid = displayName.trim().length >= 2;
  return (
    <div className="pf">
      <h2 className="ab-section-title">Name</h2>
      <input className="ww-input" aria-label="Name" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} autoComplete="nickname" />
      <h2 className="ab-section-title">Avatar</h2>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      {dirty && (
        <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid} onClick={() => onSave({ displayName: displayName.trim(), emoji })}>
          <Check size={20} /><span>Speichern</span>
        </button>
      )}

      <h2 className="ab-section-title">Mitteilungen aufs Handy</h2>
      <PushHint dismissable={false} />
      {blocked && <p className="ab-hint">Mitteilungen sind für Boiz blockiert. Du kannst sie in den Einstellungen deines Handys wieder erlauben.</p>}
      <div className="ab-group">
        {NOTIF_CATEGORIES.map(c => {
          const on = prefs[c.k] !== false;
          return (
            <button key={c.k} className="ab-row" onClick={() => togglePref(c.k)} role="switch" aria-checked={on}>
              <span className="ab-row-icon">{c.icon}</span>
              <span className="ab-row-main">
                <span className="ab-row-title">{c.title}</span>
                {c.sub && <span className="ab-row-sub">{c.sub}</span>}
              </span>
              <span className={`ab-switch-ctl ${on ? 'on' : ''}`} aria-hidden="true"><span /></span>
            </button>
          );
        })}
      </div>
      <p className="ab-hint">Was du ausschaltest, findest du trotzdem in der Glocke oder im Chat.</p>

      <div className="ab-group">
        <button className="ab-row danger" onClick={onLogout}><span className="ab-row-icon"><LogOut size={18} /></span><span className="ab-row-main"><span className="ab-row-title">Abmelden</span></span></button>
      </div>
    </div>
  );
}
