import { useState } from 'react';
import { Check, LogOut, Bell, BellOff } from 'lucide-react';
import { ensurePushSubscription } from '../api.js';
import { EMOJI_AVATARS, EmojiAvatarPicker } from '../ui.jsx';

// ============================================================
// Profile
// ============================================================

const NOTIF_CATEGORIES = [
  { k: 'message',   icon: '💬', title: 'Direktnachrichten' },
  { k: 'group',     icon: '👥', title: 'Gruppenchat' },
  { k: 'challenge', icon: '🎯', title: 'Challenges', sub: 'Neue Challenges, Abstimmungen, Ergebnisse' },
  { k: 'game',      icon: '🎤', title: 'Spiele', sub: 'Jeopardy-Runden' },
  { k: 'money',     icon: '💸', title: 'Kassensturz', sub: 'Neue Ausgaben mit deinem Anteil' },
  { k: 'event',     icon: '📢', title: 'Event & Ansagen', sub: 'Event startet, Host-Ansagen, Einladungen' },
];

export function ProfileView({ me, onSave, onSavePrefs, onLogout }) {
  const [prefs, setPrefs] = useState(() => (me.notifPrefs && typeof me.notifPrefs === 'object' ? me.notifPrefs : {}));
  const togglePref = (k) => {
    const next = { ...prefs, [k]: prefs[k] === false };
    setPrefs(next);
    onSavePrefs?.(next);
  };
  const [displayName, setDisplayName] = useState(me.displayName || '');
  const [emoji, setEmoji] = useState(me.emoji || EMOJI_AVATARS[0]);
  const [notifPerm, setNotifPerm] = useState(() =>
    'Notification' in window ? Notification.permission : 'unsupported'
  );
  const dirty = displayName !== (me.displayName || '') || emoji !== (me.emoji || '');
  return (
    <div className="ww-form-wrap">
      <h2 className="ww-display ww-title-big">Mein Profil</h2>
      <label className="ww-label">NAME</label>
      <input className="ww-input" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} />
      <label className="ww-label">AVATAR</label>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      <button className={`ww-big-cta ${dirty ? '' : 'disabled'}`} disabled={!dirty} style={{ marginTop: 16 }}
        onClick={() => onSave({ displayName: displayName.trim(), emoji })}>
        <Check size={20} /><span>Speichern</span>
      </button>

      {notifPerm !== 'unsupported' && (
        <>
          <label className="ww-label" style={{ marginTop: 24 }}><Bell size={12} /> PUSH-BENACHRICHTIGUNGEN</label>
          {notifPerm === 'granted' ? (
            <div className="ww-notif-banner-ok" style={{ marginTop: 6 }}>
              <Bell size={13} /><span>Auf diesem Gerät erlaubt.</span>
            </div>
          ) : notifPerm === 'denied' ? (
            <p className="ww-muted" style={{ fontSize: 12 }}>
              <BellOff size={12} style={{ verticalAlign: 'middle' }} /> Blockiert — in den Browser-/System-Einstellungen erlauben.
            </p>
          ) : (
            <button
              className="ww-big-cta"
              style={{ marginTop: 8 }}
              onClick={async () => {
                const r = await Notification.requestPermission();
                setNotifPerm(r);
                if (r === 'granted') ensurePushSubscription();
              }}
            >
              <Bell size={18} /><span>Benachrichtigungen erlauben</span>
            </button>
          )}
        </>
      )}

      <label className="ww-label" style={{ marginTop: 24 }}>PUSH PRO THEMA</label>
      <div className="ab-group" style={{ marginTop: 6, marginBottom: 8 }}>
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
      <p className="ww-muted" style={{ fontSize: 13, margin: '0 4px 8px' }}>
        Ausgeschaltet kommt keine Push mehr — in der Glocke bzw. im Chat landet es trotzdem.
      </p>

      <button className="ww-text-btn" onClick={onLogout}><LogOut size={14} /> Ausloggen</button>
    </div>
  );
}
