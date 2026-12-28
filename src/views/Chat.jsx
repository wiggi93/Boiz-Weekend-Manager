import { Fragment, useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronLeft, Send } from 'lucide-react';
import { messagePhotoUrl } from '../api.js';
import { chatKeyOf, REACTIONS } from '../lib/chat.js';
import { sameDay, msgTime } from '../lib/format.js';
import { PageHeader, PhotoViewer, prefersReducedMotion, useSwipeBack } from '../ui.jsx';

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

const nameOr = (u, fallback = 'Jemand') => u?.displayName || fallback;

// `event` is empty in the lobby: then there are only direct messages.
export function ChatView({ me, event, members = [], usersById, people, messages, unreadBy, open, onOpen, onBack, onSend, onRetry, onReact, onDelete, onFriends }) {
  const lastBy = {};
  for (const m of messages) lastBy[chatKeyOf(m, me.id)] = m; // messages are oldest → newest
  const preview = (m, group) => {
    if (!m) return 'Schreib was an alle';
    const who = m.sender === me.id ? 'Du' : (group ? nameOr(usersById[m.sender]) : '');
    const text = m.text || '📷 Foto';
    return who ? `${who}: ${text}` : text;
  };
  const dms = Object.keys(lastBy).filter(k => k !== 'all').sort((a, b) => msgTime(lastBy[b]) - msgTime(lastBy[a]));
  // People to start a conversation with: friends first, then this event.
  const quick = [...new Set([...people.friends, ...members.map(m => m.expand?.user?.id)])]
    .filter(id => id && id !== me.id && usersById[id])
    .sort((a, b) => people.friends.includes(b) - people.friends.includes(a) || nameOr(usersById[a]).localeCompare(nameOr(usersById[b])));

  let threadEl = null;
  if (open) {
    const group = open === 'all';
    const partner = group ? null : usersById[open];
    const thread = messages.filter(m => chatKeyOf(m, me.id) === open);
    threadEl = (
      <ChatThread key={open}
        me={me} byId={usersById} partner={partner} group={group}
        title={group ? event?.name : nameOr(partner, 'Unbekannt')}
        subtitle={group ? `${members.length} Leute` : (people.friends.includes(open) ? 'Befreundet' : '')}
        avatar={group ? '👥' : (partner?.emoji || '🙂')}
        messages={thread}
        backBadge={Object.entries(unreadBy).reduce((n, [k, v]) => n + (k === open ? 0 : v), 0)}
        onBack={onBack}
        onSend={(text, photo) => onSend(group ? '' : open, text, photo)}
        onRetry={onRetry} onReact={onReact} onDelete={onDelete}
      />
    );
  }

  const row = ({ k, avatar, title, m, group }) => {
    const unread = unreadBy[k] || 0;
    return (
      <button key={k} className={`cv-row ${unread ? 'unread' : ''}`} onClick={() => onOpen(k)}>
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
      <PageHeader title="Chat" right={<button className="ab-pill-btn" onClick={onFriends}>Freunde{people.incoming.length > 0 && <span className="fr-count">{people.incoming.length}</span>}</button>} />
      {quick.length > 0 && (
        <div className="cv-quick" data-noswipe>
          {quick.map(id => (
            <button key={id} onClick={() => onOpen(id)} aria-label={`${nameOr(usersById[id])} schreiben`}>
              <span className={`cv-quick-av ${unreadBy[id] ? 'unread' : ''}`}>{usersById[id].emoji || '🙂'}</span>
              <span className="cv-quick-name">{nameOr(usersById[id]).split(' ')[0]}</span>
            </button>
          ))}
        </div>
      )}
      {event && (
        <>
          <h2 className="ab-section-title">Event</h2>
          <div className="ab-group">{row({ k: 'all', avatar: '👥', title: event.name, m: lastBy.all, group: true })}</div>
        </>
      )}
      <h2 className="ab-section-title">Direkt</h2>
      {dms.length > 0 ? (
        <div className="ab-group">
          {dms.map(id => row({ k: id, avatar: usersById[id]?.emoji || '🙂', title: nameOr(usersById[id], 'Unbekannt'), m: lastBy[id] }))}
        </div>
      ) : (
        <p className="ab-hint">{quick.length ? 'Tipp oben auf jemanden, um eine Unterhaltung zu starten.' : 'Füg Freunde hinzu, dann könnt ihr euch hier schreiben.'}</p>
      )}
    </div>
  );
}

// A chat photo: protected file, so the address is fetched when it's shown.
function ChatPhoto({ msg, onLoad }) {
  const [src, setSrc] = useState(msg.localPhoto || null);
  const [full, setFull] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (msg.localPhoto || !msg.photo) return undefined;
    let alive = true;
    messagePhotoUrl(msg, '480x0').then(u => { if (alive) setSrc(u); }).catch(() => {});
    return () => { alive = false; };
  }, [msg.id, msg.photo, msg.localPhoto]);
  const show = () => {
    setOpen(true);
    if (msg.photo) messagePhotoUrl(msg).then(setFull).catch(() => {});
  };
  return (
    <>
      <button type="button" className="ct-photo" onClick={show} aria-label="Foto ansehen">
        {src && <img src={src} alt="Foto" onLoad={onLoad} />}
      </button>
      {open && <PhotoViewer src={full || src} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChatThread({ me, byId, partner, group, title, subtitle, avatar, messages, backBadge, onBack, onSend, onRetry, onReact, onDelete }) {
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
    const picked = selected === m.id;
    const reactions = Object.entries(m.reactions || {});
    const byEmoji = reactions.reduce((o, [uid, em]) => { (o[em] ||= []).push(uid); return o; }, {});
    rows.push(
      <div key={m.id} className={`ct-msg ${mine ? 'mine' : 'theirs'} ${joinsPrev ? 'joined' : ''}`}>
        {!mine && group && <span className="ct-avatar">{joinsNext ? '' : (who?.emoji || '🙂')}</span>}
        <div className="ct-col">
          {!mine && group && !joinsPrev && <span className="ct-name">{who?.displayName || 'Jemand'}</span>}
          {picked && !pending && (
            <div className="ct-tools" role="toolbar" aria-label="Nachricht">
              {REACTIONS.map(em => (
                <button key={em} type="button" className={m.reactions?.[me.id] === em ? 'on' : ''} aria-label={`Mit ${em} reagieren`}
                  onClick={() => { setSelected(null); onReact(m, em); }}>{em}</button>
              ))}
            </div>
          )}
          {m.photo || m.localPhoto ? <ChatPhoto msg={m} onLoad={() => { if (atBottomRef.current) toBottom(false); }} /> : null}
          {m.text ? (
            <button type="button" className={`ct-bubble ${joinsNext ? 'tail-off' : ''} ${m.failed ? 'failed' : ''} ${pending ? 'pending' : ''}`}
              aria-expanded={picked} onClick={() => setSelected(picked ? null : m.id)}>
              <Linkified text={m.text} />
            </button>
          ) : null}
          {reactions.length > 0 && (
            <div className="ct-reacts">
              {Object.entries(byEmoji).map(([em, who]) => (
                <button key={em} type="button" className={who.includes(me.id) ? 'mine' : ''} onClick={() => onReact(m, em)}
                  aria-label={`${em} von ${who.map(id => (id === me.id ? 'dir' : nameOr(byId[id]))).join(', ')}`}>{em}{who.length > 1 && <b>{who.length}</b>}</button>
              ))}
            </div>
          )}
          {(picked || !joinsNext || m.failed) && (
            <span className="ct-meta">
              {m.failed ? 'Nicht gesendet' : pending ? 'Wird gesendet …' : new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
              {m.failed && <button type="button" className="ct-act" onClick={() => onRetry(m)}>Nochmal senden</button>}
              {!pending && !m.text && <button type="button" className="ct-act" onClick={() => setSelected(picked ? null : m.id)}>{picked ? 'Fertig' : 'Reagieren'}</button>}
              {picked && m.text && <button type="button" className="ct-act" onClick={() => { navigator.clipboard?.writeText(m.text).catch(() => {}); setSelected(null); }}>Kopieren</button>}
              {mine && (picked || m.failed) && (
                <button type="button" className="ct-del" onClick={() => { setSelected(null); onDelete(m); }}>Löschen</button>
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
            <div>{group ? 'Noch nichts los hier. Sag Hallo!' : `Schreib ${partner?.displayName || 'was'}${partner ? ' was' : ''}. Das seht nur ihr zwei.`}</div>
          </div>
        ) : rows}
      </div>
      <form className={`ct-composer ${kbOpen ? 'kb' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="ct-attach" aria-label="Foto schicken">
          <Camera size={22} />
          <input type="file" accept="image/*" hidden onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f) { atBottomRef.current = true; onSend(text.trim().slice(0, 2000), f); setText(''); }
          }} />
        </label>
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
