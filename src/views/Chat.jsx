import { Fragment, useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Send, Check, X, CheckCheck } from 'lucide-react';
import { sendAnnouncement } from '../api.js';
import { chatKeyOf } from '../lib/chat.js';
import { sameDay, msgTime, formatNotifTime } from '../lib/format.js';
import { PageHeader, prefersReducedMotion, useSwipeBack } from '../ui.jsx';

function chatListTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  if (sameDay(ms, Date.now())) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(ms, Date.now() - 86400000)) return 'Gestern';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

function chatDayLabel(ms) {
  if (sameDay(ms, Date.now())) return 'Heute';
  if (sameDay(ms, Date.now() - 86400000)) return 'Gestern';
  return new Date(ms).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Plain text with tappable links — nothing else is interpreted.
function Linkified({ text }) {
  const parts = String(text || '').split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a>
    : <Fragment key={i}>{p}</Fragment>);
}

// The area the user can actually see (keyboard and iOS page-shift included).
function useVisualViewport() {
  const [vp, setVp] = useState(() => ({ top: 0, height: window.innerHeight, kb: 0 }));
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp({
        top: Math.round(vv.offsetTop),
        height: Math.round(vv.height),
        kb: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)),
      }));
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => { cancelAnimationFrame(raf); vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }, []);
  return vp;
}

export function ChatView({ me, event, members, messages, unreadBy, open, onOpen, onBack, onSend, onDelete }) {
  const setOpen = onOpen;
  const people = members.map(m => m.expand?.user).filter(u => u && u.id !== me.id);
  const byId = Object.fromEntries(members.map(m => m.expand?.user).filter(Boolean).map(u => [u.id, u]));
  const lastBy = {};
  for (const m of messages) lastBy[chatKeyOf(m, me.id)] = m; // messages are oldest → newest
  const preview = (m, group) => {
    if (!m) return group ? 'Schreib was an alle' : 'Noch keine Nachrichten';
    const who = m.sender === me.id ? 'Du' : (group ? (byId[m.sender]?.displayName || 'Jemand') : '');
    return who ? `${who}: ${m.text}` : m.text;
  };
  const dms = [...people].sort((a, b) =>
    (msgTime(lastBy[b.id]) - msgTime(lastBy[a.id])) || (a.displayName || '').localeCompare(b.displayName || ''));

  let threadEl = null;
  if (open) {
    const partner = open === 'all' ? null : byId[open];
    const thread = messages.filter(m => chatKeyOf(m, me.id) === open);
    threadEl = (
      <ChatThread key={open}
        me={me} byId={byId} partner={partner} group={open === 'all'}
        title={open === 'all' ? event.name : (partner ? partner.displayName : 'Unbekannt')}
        subtitle={open === 'all' ? `${members.length} Leute` : ''}
        avatar={open === 'all' ? '👥' : (partner?.emoji || '🙂')}
        messages={thread}
        backBadge={Object.entries(unreadBy).reduce((n, [k, v]) => n + (k === open ? 0 : v), 0)}
        onBack={onBack}
        onSend={(text) => onSend(open === 'all' ? '' : open, text)}
        onDelete={onDelete}
      />
    );
  }

  const Row = ({ k, avatar, title, m, group }) => {
    const unread = unreadBy[k] || 0;
    return (
      <button className={`cv-row ${unread ? 'unread' : ''}`} onClick={() => setOpen(k)}>
        <span className="cv-avatar">{avatar}</span>
        <span className="cv-main">
          <span className="cv-top">
            <span className="cv-title">{title}</span>
            <span className="cv-time">{chatListTime(msgTime(m))}</span>
          </span>
          <span className="cv-bottom">
            <span className="cv-preview">{preview(m, group)}</span>
            {unread > 0 && <span className="cv-badge">{unread > 99 ? '99+' : unread}</span>}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="ab-page">
      {threadEl}
      <PageHeader title="Chat" />
      <div className="ab-group">
        <Row k="all" avatar="👥" title={`Alle · ${event.name}`} m={lastBy.all} group />
      </div>
      {dms.length > 0 && (
        <>
          <h2 className="ab-section-title">Direkt</h2>
          <div className="ab-group">
            {dms.map(u => <Row key={u.id} k={u.id} avatar={u.emoji || '🙂'} title={u.displayName || 'Unbekannt'} m={lastBy[u.id]} />)}
          </div>
        </>
      )}
    </div>
  );
}

function ChatThread({ me, byId, partner, group, title, subtitle, avatar, messages, backBadge, onBack, onSend, onDelete }) {
  const vp = useVisualViewport();
  const screenRef = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const goBack = () => {
    if (leaving) return;
    if (prefersReducedMotion()) { onBack(); return; }
    inputRef.current?.blur();
    setLeaving(true);
    setTimeout(onBack, 260);
  };
  useSwipeBack(screenRef, {
    enabled: !leaving,
    getLayers: () => ({ top: screenRef.current }),
    onCommit: onBack,
  });
  const kbOpen = vp.kb > 20;
  const [text, setText] = useState('');
  const [selected, setSelected] = useState(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const atBottomRef = useRef(true);
  const lastCountRef = useRef(0);

  const toBottom = (smooth) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Open at the newest message; follow new ones if you're at the bottom (or
  // they're your own); stay put if you scrolled up to read.
  useEffect(() => {
    const first = lastCountRef.current === 0;
    const mineLast = messages[messages.length - 1]?.sender === me.id;
    if (first || atBottomRef.current || mineLast) toBottom(!first);
    lastCountRef.current = messages.length;
  }, [messages.length]);
  // Keyboard in/out changes the visible height — keep the latest in view.
  useEffect(() => { if (atBottomRef.current) toBottom(false); }, [vp.height]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const autosize = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  };
  useEffect(autosize, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onSend(t.slice(0, 2000));
    setText('');
    atBottomRef.current = true;
  };

  const rows = [];
  messages.forEach((m, i) => {
    const t = msgTime(m);
    const prev = messages[i - 1];
    const next = messages[i + 1];
    if (!prev || !sameDay(msgTime(prev), t)) rows.push(<div key={`d-${m.id}`} className="ct-day">{chatDayLabel(t)}</div>);
    const joinsPrev = prev && prev.sender === m.sender && t - msgTime(prev) < 5 * 60000 && sameDay(msgTime(prev), t);
    const joinsNext = next && next.sender === m.sender && msgTime(next) - t < 5 * 60000 && sameDay(msgTime(next), t);
    const mine = m.sender === me.id;
    const who = byId[m.sender];
    const pending = String(m.id).startsWith('tmp-');
    rows.push(
      <div key={m.id} className={`ct-msg ${mine ? 'mine' : 'theirs'} ${joinsPrev ? 'joined' : ''}`}>
        {!mine && group && <span className="ct-avatar">{joinsNext ? '' : (who?.emoji || '🙂')}</span>}
        <div className="ct-col">
          {!mine && group && !joinsPrev && <span className="ct-name">{who?.displayName || 'Jemand'}</span>}
          <button type="button" className={`ct-bubble ${joinsNext ? 'tail-off' : ''} ${m.failed ? 'failed' : ''} ${pending ? 'pending' : ''}`}
            onClick={() => setSelected(selected === m.id ? null : m.id)}>
            <Linkified text={m.text} />
          </button>
          {(selected === m.id || !joinsNext || m.failed) && (
            <span className="ct-meta">
              {m.failed ? 'Nicht gesendet' : pending ? 'Wird gesendet …' : new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
              {mine && selected === m.id && (
                <button type="button" className="ct-del" onClick={() => { setSelected(null); onDelete(m.id); }}>Löschen</button>
              )}
            </span>
          )}
        </div>
      </div>
    );
  });

  return createPortal(
    <div ref={screenRef} className={`ct-screen ${leaving ? 'leaving' : ''}`} style={{ top: vp.top, height: vp.height }}>
      <header className="ct-head">
        <button className="ct-back" onClick={goBack} aria-label="Zurück zu den Chats">
          <ChevronLeft size={26} />
          {backBadge > 0 ? <span className="ct-back-badge">{backBadge > 99 ? '99+' : backBadge}</span> : <span>Chats</span>}
        </button>
        <div className="ct-head-mid">
          <span className="ct-head-avatar">{avatar}</span>
          <span className="ct-head-title">{title}</span>
          {subtitle && <span className="ct-head-sub">{subtitle}</span>}
        </div>
        <span className="ct-head-spacer" />
      </header>
      <div className="ct-list" ref={listRef} onScroll={onScroll} onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
        {messages.length === 0 ? (
          <div className="ct-empty">
            <div className="ct-empty-emoji">{group ? '👋' : (partner?.emoji || '💬')}</div>
            <div>{group ? 'Noch nichts los hier. Sag Hallo!' : `Schreib ${partner?.displayName || 'ihm'} was — nur ihr zwei seht das.`}</div>
          </div>
        ) : rows}
      </div>
      <form className={`ct-composer ${kbOpen ? 'kb' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <textarea
          ref={inputRef} className="ct-input" rows={1} value={text} maxLength={2000}
          placeholder={group ? 'Nachricht an alle' : 'Nachricht'}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
        />
        {/* pointerdown preventDefault keeps the keyboard up after sending */}
        <button type="submit" className="ct-send" disabled={!text.trim()} aria-label="Senden"
          onPointerDown={(e) => e.preventDefault()}>
          <Send size={18} />
        </button>
      </form>
    </div>,
    document.body
  );
}

// Bell: personal inbox across all events + host announcement composer.
export function InboxPanel({ items, fresh, usersById, eventNames, currentEventId, admin, onClose, onOpen, onDelete }) {
  const [composeOpen, setComposeOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const sorted = [...items].sort((a, b) => msgTime(b) - msgTime(a));
  const isNew = (n) => fresh.has(n.id);
  const newOnes = sorted.filter(isNew);
  const older = sorted.filter(n => !isNew(n));

  const send = async () => {
    if (text.trim().length < 2) return;
    setBusy(true);
    try { await sendAnnouncement(currentEventId, text.trim()); setText(''); setSent(true); setTimeout(() => { setSent(false); setComposeOpen(false); }, 1800); }
    catch (_) { /* best-effort */ }
    finally { setBusy(false); }
  };

  const Item = ({ n }) => {
    const who = n.actor ? usersById?.[n.actor] : null;
    const otherEvent = n.event && n.event !== currentEventId ? eventNames?.[n.event] : null;
    return (
      <div className={`ib-item ${isNew(n) ? 'new' : ''}`}>
        <button className="ib-main" onClick={() => onOpen(n)}>
          <span className="ib-title">{n.title}</span>
          {n.body && <span className="ib-body">{n.body}</span>}
          <span className="ib-meta">
            {otherEvent && <span className="ib-event">{otherEvent}</span>}
            {who ? `${who.emoji || ''} ${who.displayName} · ` : ''}{formatNotifTime(n.created)}
          </span>
        </button>
        <button className="ib-del" onClick={() => onDelete(n.id)} aria-label="Entfernen"><X size={15} /></button>
      </div>
    );
  };

  return createPortal(
    <div className="ww-sheet-overlay" onClick={onClose}>
      <div className="ww-sheet ib-sheet" onClick={e => e.stopPropagation()}>
        <div className="ib-head">
          <h3>Mitteilungen</h3>
          <button className="ww-icon-btn" onClick={onClose} aria-label="Schließen"><X size={18} /></button>
        </div>

        {admin && (composeOpen ? (
          <div className="ib-compose">
            <textarea className="ww-textarea" rows={2} maxLength={400} value={text} autoFocus
              onChange={e => setText(e.target.value)} placeholder="z.B. Abendessen um 20 Uhr im Garten 🍝" />
            <div className="ib-compose-actions">
              <button className="ww-text-btn" onClick={() => setComposeOpen(false)}>Abbrechen</button>
              <button className={`ab-pill-btn ${sent ? 'ok' : ''}`} disabled={text.trim().length < 2 || busy} onClick={send}>
                {sent ? <><Check size={15} /> Verschickt</> : busy ? 'Sendet …' : 'An alle senden'}
              </button>
            </div>
          </div>
        ) : (
          <button className="ib-compose-open" onClick={() => setComposeOpen(true)}>📢 Ansage an alle schicken</button>
        ))}

        <div className="ib-list">
          {sorted.length === 0 && (
            <div className="ib-empty">
              <CheckCheck size={30} />
              <div>Alles erledigt</div>
              <small>Challenges, Spiele, Ausgaben und Ansagen landen hier. Nachrichten findest du im Chat.</small>
            </div>
          )}
          {newOnes.length > 0 && <div className="ib-section">Neu</div>}
          {newOnes.map(n => <Item key={n.id} n={n} />)}
          {older.length > 0 && newOnes.length > 0 && <div className="ib-section">Früher</div>}
          {older.map(n => <Item key={n.id} n={n} />)}
        </div>
      </div>
    </div>,
    document.body
  );
}
