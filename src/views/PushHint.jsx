import { useState } from 'react';
import { X } from 'lucide-react';
import { ensurePushSubscription } from '../api.js';

const KEY = 'boiz_push_hint_off';
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// One card until notifications are on: asks for permission, or explains the
// home screen first where the phone needs that (iOS).
export function PushHint({ dismissable = true }) {
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));
  const [off, setOff] = useState(() => { try { return !!localStorage.getItem(KEY); } catch { return false; } });
  if ((off && dismissable) || perm === 'granted' || perm === 'denied') return null;
  const needsInstall = isIos() && !isInstalled();
  if (perm === 'unsupported' && !needsInstall) return null;
  const hide = () => { setOff(true); try { localStorage.setItem(KEY, '1'); } catch { /* no storage */ } };
  const ask = async () => {
    const r = await Notification.requestPermission();
    setPerm(r);
    if (r === 'granted') ensurePushSubscription();
  };
  return (
    <div className="ph-card">
      <span className="ab-card-icon">{needsInstall ? '📲' : '🔔'}</span>
      <span className="ab-card-main">
        <span className="ab-card-title">{needsInstall ? 'Leg Boiz auf den Home-Bildschirm' : 'Nichts verpassen'}</span>
        <span className="ab-card-sub ph-text">{needsInstall
          ? 'Teilen-Symbol antippen, dann „Zum Home-Bildschirm". Erst dort kann dir das iPhone Mitteilungen zeigen.'
          : 'Challenges, Nachrichten und Ansagen direkt aufs Handy.'}</span>
        {!needsInstall && <button className="ab-pill-btn solid" onClick={ask}>Mitteilungen einschalten</button>}
      </span>
      {dismissable && <button className="ph-x" onClick={hide} aria-label="Ausblenden"><X size={16} /></button>}
    </div>
  );
}
