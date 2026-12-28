import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCheck, Settings2, X } from 'lucide-react';
import { broadcastEmail, sendAnnouncement } from '../api.js';
import { msgTime, formatNotifTime } from '../lib/format.js';

// Host → everybody in the event: push + bell, optionally a mail as well.
export function AnnounceForm({ event, onDone }) {
  const [text, setText] = useState('');
  const [mail, setMail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }
  const valid = text.trim().length >= 2;
  const send = async () => {
    if (!valid || busy) return;
    setBusy(true); setMsg(null);
    try {
      if (mail) {
        const r = await broadcastEmail(event.id, 'Neues vom Host', text.trim());
        setMsg({ ok: !r.failed, text: r.failed ? `Verschickt, aber ${r.failed} ${r.failed === 1 ? 'Mail kam' : 'Mails kamen'} nicht an.` : 'Verschickt, auch per Mail.' });
      } else {
        await sendAnnouncement(event.id, text.trim());
        setMsg({ ok: true, text: 'Verschickt.' });
      }
      setText('');
      if (onDone) setTimeout(onDone, 1500);
    } catch {
      setMsg({ ok: false, text: 'Das hat nicht geklappt. Versuch es gleich noch mal.' });
    } finally { setBusy(false); }
  };
  return (
    <div className="ib-compose">
      <textarea className="ww-textarea" rows={3} maxLength={600} value={text} aria-label="Ansage"
        onChange={e => setText(e.target.value)} placeholder="z.B. Abendessen um 20 Uhr im Garten 🍝" />
      <button type="button" className="ib-mail" role="switch" aria-checked={mail} onClick={() => setMail(m => !m)}>
        <span>Zusätzlich per Mail</span>
        <span className={`ab-switch-ctl ${mail ? 'on' : ''}`} aria-hidden="true"><span /></span>
      </button>
      {msg && <div className={msg.ok ? 'ww-notif-banner-ok' : 'ww-err'}>{msg.ok && <Check size={14} />}<span>{msg.text}</span></div>}
      <div className="ib-compose-actions">
        {onDone && <button type="button" className="ww-text-btn" onClick={onDone}>Abbrechen</button>}
        <button type="button" className="ab-pill-btn solid" disabled={!valid || busy} onClick={send}>{busy ? 'Sendet …' : 'An alle senden'}</button>
      </div>
    </div>
  );
}

// The bell: personal inbox across all events. Invitations and friend requests
// can be answered right here.
export function InboxPanel({
  items, fresh, usersById, eventNames, currentEvent, admin, invites = [], incoming = [],
  onClose, onOpen, onDelete, onClear, onAcceptInvite, onDeclineInvite, onFriend, onSettings,
}) {
  const [composeOpen, setComposeOpen] = useState(false);
  const sorted = [...items].sort((a, b) => msgTime(b) - msgTime(a));
  const isNew = (n) => fresh.has(n.id);
  const newOnes = sorted.filter(isNew);
  const older = sorted.filter(n => !isNew(n));

  const item = (n) => {
    const who = n.actor ? usersById?.[n.actor] : null;
    const otherEvent = n.event && n.event !== currentEvent?.id ? eventNames?.[n.event] : null;
    const invite = invites.find(i => n.url === `/?invite=${i.id}`);
    const asks = n.category === 'friend' && n.url === '/?goto=friends' && incoming.includes(n.actor);
    return (
      <div key={n.id} className={`ib-item ${isNew(n) ? 'new' : ''}`}>
        <div className="ib-col">
          <button className="ib-main" onClick={() => onOpen(n)}>
            <span className="ib-title">{n.title}</span>
            {n.body && <span className="ib-body">{n.body}</span>}
            <span className="ib-meta">
              {otherEvent && <span className="ib-event">{otherEvent}</span>}
              {who ? `${who.emoji || ''} ${who.displayName} · ` : ''}{formatNotifTime(n.created)}
            </span>
          </button>
          {invite && (
            <div className="ib-actions">
              <button className="ab-pill-btn solid" onClick={() => { onClose(); onAcceptInvite(invite); }}>Zusagen</button>
              <button className="ab-pill-btn quiet" onClick={() => onDeclineInvite(invite.id)}>Absagen</button>
            </div>
          )}
          {asks && (
            <div className="ib-actions">
              <button className="ab-pill-btn solid" onClick={() => onFriend('accept', n.actor)}>Annehmen</button>
              <button className="ab-pill-btn quiet" onClick={() => onFriend('remove', n.actor)}>Ablehnen</button>
            </div>
          )}
        </div>
        <button className="ib-del" onClick={() => onDelete(n.id)} aria-label="Mitteilung entfernen"><X size={15} /></button>
      </div>
    );
  };

  return createPortal(
    <div className="ww-sheet-overlay" onClick={onClose}>
      <div className="ww-sheet ib-sheet" role="dialog" aria-label="Mitteilungen" onClick={e => e.stopPropagation()}>
        <div className="ib-head">
          <h3>Mitteilungen</h3>
          <span className="ib-head-btns">
            <button className="ab-iconbtn" onClick={onSettings} aria-label="Mitteilungen einstellen"><Settings2 size={19} /></button>
            <button className="ab-iconbtn" onClick={onClose} aria-label="Schließen"><X size={20} /></button>
          </span>
        </div>

        {admin && (composeOpen
          ? <AnnounceForm event={currentEvent} onDone={() => setComposeOpen(false)} />
          : <button className="ib-compose-open" onClick={() => setComposeOpen(true)}>📢 Ansage an alle schicken</button>)}

        <div className="ib-list">
          {sorted.length === 0 && (
            <div className="ib-empty">
              <CheckCheck size={30} />
              <div>Nichts Neues</div>
              <small>Challenges, Spiele, Ausgaben und Ansagen landen hier. Nachrichten findest du im Chat.</small>
            </div>
          )}
          {newOnes.length > 0 && <div className="ib-section">Neu</div>}
          {newOnes.map(item)}
          {older.length > 0 && newOnes.length > 0 && <div className="ib-section">Früher</div>}
          {older.map(item)}
          {sorted.length > 1 && <button className="ww-text-btn ib-clear" onClick={onClear}>Alle entfernen</button>}
        </div>
      </div>
    </div>,
    document.body
  );
}
