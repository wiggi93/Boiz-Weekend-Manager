import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Check, KeyRound, Plus, ChevronDown, ChevronLeft, Bell, LayoutGrid } from 'lucide-react';
import { createPortal } from 'react-dom';
import { GAME_MODULES } from './modules.js';
import { isHost } from './api.js';
import { failText, formatEventDates, statusLabel } from './lib/format.js';
import { NAV_MS, prefersReducedMotion, useSwipeBack } from './ui.jsx';

export function JoinForm({ onSubmit }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr('');
    try { await onSubmit(code); }
    catch (e) { setErr('Diesen Code gibt es nicht. Schau noch mal genau hin.'); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <label className="ww-label"><KeyRound size={12} /> Code vom Host</label>
      <input
        className="ww-input ww-code-input"
        value={code}
        onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
        placeholder="ABC123" maxLength={6}
        autoFocus autoCapitalize="characters" autoComplete="off" enterKeyHint="go"
        onKeyDown={e => { if (e.key === 'Enter' && code.length === 6 && !busy) submit(); }}
      />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${code.length === 6 && !busy ? '' : 'disabled'}`} onClick={submit} disabled={code.length !== 6 || busy}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{busy ? 'Trete bei…' : 'Beitreten'}</span>
      </button>
    </div>
  );
}

export function CreateEventForm({ onSubmit }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [openEnded, setOpenEnded] = useState(false);
  const [modules, setModules] = useState(['jeopardy', 'challenges', 'competitions']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const valid = name.trim().length >= 2;
  const toggle = (id) => setModules(arr => arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);

  // Keep end ≥ start
  const onStartChange = (v) => {
    setDate(v);
    if (endDate && v && endDate < v) setEndDate(v);
  };

  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    const payload = openEnded
      ? { date: '', endDate: '' }
      : { date, endDate: endDate || date };
    try { await onSubmit({ name: name.trim(), ...payload, modules }); }
    catch (e) {
      setErr(failText(e, 'Das Event konnte nicht angelegt werden'));
    } finally { setBusy(false); }
  };
  return (
    <div>
      <label className="ww-label">Name</label>
      <input className="ww-input" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="z. B. Silvester bei uns" />
      <div className="ww-daterange-head">
        <label className="ww-label" style={{ margin: 0 }}>Wann?</label>
        <button
          type="button"
          className={`ww-chip-toggle ${openEnded ? 'on' : ''}`}
          onClick={() => setOpenEnded(v => !v)}
          aria-pressed={openEnded}
        >
          {openEnded ? <Check size={12} /> : null} Ohne festes Datum
        </button>
      </div>
      {openEnded ? (
        <p className="ww-muted" style={{ fontSize: 11, marginTop: 2 }}>
          Das Event läuft einfach weiter, zum Beispiel für eure Stammrunde.
        </p>
      ) : (
        <div className="ww-daterange">
          <div className="ww-daterange-field">
            <span className="ww-daterange-cap">Von</span>
            <input className="ww-input ww-input-date" type="date" value={date} onChange={e => onStartChange(e.target.value)} />
          </div>
          <span className="ww-daterange-sep">→</span>
          <div className="ww-daterange-field">
            <span className="ww-daterange-cap">Bis</span>
            <input className="ww-input ww-input-date" type="date" value={endDate} min={date || undefined} onChange={e => setEndDate(e.target.value)} />
          </div>
        </div>
      )}
      <label className="ww-label">Spiele</label>
      <div className="ww-modules">
        {GAME_MODULES.map(m => (
          <button key={m.id}
            className={`ww-mod-card ${modules.includes(m.id) ? 'sel' : ''} ${m.available ? '' : 'disabled'}`}
            onClick={() => m.available && toggle(m.id)} disabled={!m.available}>
            <div className="ww-mod-icon">{m.icon}</div>
            <div className="ww-mod-name">{m.name}</div>
            {!m.available && <div className="ww-mod-soon">bald</div>}
          </button>
        ))}
      </div>

      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <Plus size={20} />}<span>{busy ? 'Erstelle…' : 'Event erstellen'}</span>
      </button>
    </div>
  );
}

// ============================================================
// App shell: top bar, page header, tab bar
// ============================================================

// Bell and profile, top right on every page (in and outside of an event). The
// profile with all personal settings is only reachable from here.
export function TopActions({ me, notifUnread = 0, onOpenNotifs, onOpenProfile }) {
  return (
    <>
      <button className="ab-iconbtn" onClick={onOpenNotifs}
        aria-label={notifUnread ? `${notifUnread} neue Mitteilungen` : 'Mitteilungen'}>
        <Bell size={21} />
        {notifUnread > 0 && <span className="ab-badge">{notifUnread > 9 ? '9+' : notifUnread}</span>}
      </button>
      {onOpenProfile && (
        <button className="ab-iconbtn ab-me" onClick={onOpenProfile} aria-label="Profil und Einstellungen"><span>{me.emoji || '🙂'}</span></button>
      )}
    </>
  );
}

// Top bar. On a tab's root it shows the event (tap → event switcher); on a
// pushed page it turns into an iOS nav bar: back button + page title.
export function TopBar({ event, me, notifUnread = 0, onOpenNotifs, onOpenProfile, onOpenSwitcher, switcherOpen, switcherDot, back, title, onBack, admin, onOpenSettings }) {
  return (
    <header className={`ab-top ${back ? 'nav' : ''}`}>
      {back ? (
        <button key={`b-${back}`} className="ab-top-back" onClick={onBack} aria-label={`Zurück zu ${back}`}>
          <ChevronLeft size={28} strokeWidth={2.4} /><span className="ab-top-back-label">{back}</span>
        </button>
      ) : (
        <button className={`ab-switch ${switcherOpen ? 'open' : ''}`} onClick={onOpenSwitcher}
          aria-haspopup="menu" aria-expanded={!!switcherOpen} aria-label={`${event.name}, Event wechseln`}>
          <span className="ab-switch-name">{event.name}</span>
          <span className="ab-switch-chev-wrap">
            <ChevronDown size={16} className="ab-switch-chev" />
            {switcherDot && <span className="ab-switch-dot" aria-label="Neues in anderen Events" />}
          </span>
        </button>
      )}
      {back && <span key={`t-${title}`} className="ab-top-title">{title}</span>}
      <div className="ab-top-right">
        {event.active === false && admin && !back && <button className="ab-chip pause" onClick={onOpenSettings}>Starten</button>}
        <TopActions me={me} notifUnread={notifUnread} onOpenNotifs={onOpenNotifs} onOpenProfile={onOpenProfile} />
      </div>
    </header>
  );
}

// pages: [{ key, title, node }], root first. Changing the list animates:
// a longer list with the same prefix = push, a shorter one = pop.
export function NavStack({ pages, onPop, scrollMemo, memoPrefix }) {
  const hostRef = useRef(null);
  const els = useRef({});
  const restored = useRef(new Set());
  const [anim, setAnim] = useState(null); // { type: 'push', key } | { type: 'pop', page }
  const skipAnim = useRef(false);
  const keys = pages.map(p => p.key).join('|');
  const prevKeys = useRef(keys);
  const lastPages = useRef(pages);

  useLayoutEffect(() => {
    const before = prevKeys.current.split('|');
    const now = keys.split('|');
    prevKeys.current = keys;
    for (const k of before) if (!now.includes(k)) { delete scrollMemo.current[memoPrefix + k]; restored.current.delete(k); }
    if (skipAnim.current || prefersReducedMotion()) { skipAnim.current = false; setAnim(null); return; }
    if (now.length > before.length && before.every((k, i) => now[i] === k)) setAnim({ type: 'push', key: now[now.length - 1] });
    else if (now.length < before.length && now.every((k, i) => before[i] === k)) {
      const gone = lastPages.current.find(pg => pg.key === before[before.length - 1]);
      setAnim(gone ? { type: 'pop', page: gone } : null);
    } else setAnim(null);
  }, [keys]);
  useLayoutEffect(() => { lastPages.current = pages; });
  useEffect(() => {
    if (!anim) return undefined;
    const t = setTimeout(() => setAnim(null), NAV_MS + 30);
    return () => clearTimeout(t);
  }, [anim]);
  // Restore each page's scroll offset when it (re)mounts, e.g. after a tab switch.
  useLayoutEffect(() => {
    for (const pg of pages) {
      const el = els.current[pg.key];
      if (el && !restored.current.has(pg.key)) {
        restored.current.add(pg.key);
        el.scrollTop = scrollMemo.current[memoPrefix + pg.key] || 0;
      }
    }
  });

  const topIdx = pages.length - 1;
  useSwipeBack(hostRef, {
    enabled: topIdx > 0 && !anim,
    getLayers: () => ({ top: els.current[pages[topIdx]?.key], below: els.current[pages[topIdx - 1]?.key] }),
    onCommit: () => { skipAnim.current = true; onPop(); },
  });

  const layer = (pg, cls) => (
    <div
      key={pg.key}
      ref={(el) => { if (el) els.current[pg.key] = el; else delete els.current[pg.key]; }}
      className={cls}
      onScroll={(e) => { scrollMemo.current[memoPrefix + pg.key] = e.currentTarget.scrollTop; }}
    >
      {pg.node}
    </div>
  );
  const out = pages.map((pg, i) => {
    let cls = `nv-layer${i > 0 ? ' nv-pushed' : ''}`;
    if (i === topIdx) cls += ' nv-top';
    else if (i === topIdx - 1) cls += ' nv-below';
    else cls += ' nv-hidden';
    if (anim?.type === 'push') {
      if (pg.key === anim.key) cls += ' nv-in';
      else if (i === topIdx - 1) cls += ' nv-under-in';
    }
    if (anim?.type === 'pop' && i === topIdx) cls += ' nv-under-out';
    return layer(pg, cls);
  });
  if (anim?.type === 'pop') out.push(layer(anim.page, 'nv-layer nv-pushed nv-top nv-out'));
  return <main ref={hostRef} className="ww-main nv-host">{out}</main>;
}

// Dropdown under the event name: jump straight into another of your events,
// join one by code or create one — without detouring through the lobby.
export function EventSwitcher({ me, memberships, currentId, unreadByEvent = {}, onPick, onJoin, onCreate, onOverview, onClose }) {
  const [mode, setMode] = useState('list'); // list | join | create
  const events = memberships.map(m => m.expand?.event).filter(Boolean)
    .sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : 0)
      || (Number(!!b.active) - Number(!!a.active))
      || String(b.date || b.created || '').localeCompare(String(a.date || a.created || '')));
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="es-overlay" onClick={onClose}>
      <div className={`es-menu ${mode !== 'list' ? 'form' : ''}`} role="menu" onClick={e => e.stopPropagation()}>
        {mode === 'list' ? (
          <>
            <div className="es-head">Deine Events</div>
            <div className="es-list">
              {events.map(ev => {
                const cur = ev.id === currentId;
                const n = unreadByEvent[ev.id] || 0;
                return (
                  <button key={ev.id} className={`es-item ${cur ? 'current' : ''}`} role="menuitemradio" aria-checked={cur}
                    onClick={() => onPick(ev.id)}>
                    <span className="es-check">{cur && <Check size={18} strokeWidth={2.6} />}</span>
                    <span className="es-main">
                      <span className="es-name">{ev.name}</span>
                      <span className="es-sub">
                        {ev.active ? <span className="es-live">Live</span> : <span>{statusLabel(ev)}</span>}
                        {formatEventDates(ev) ? ` · ${formatEventDates(ev)}` : ''}
                      </span>
                    </span>
                    {n > 0 && !cur && <span className="es-badge">{n > 9 ? '9+' : n}</span>}
                  </button>
                );
              })}
            </div>
            <div className="es-actions">
              <button className="es-action" role="menuitem" onClick={() => setMode('join')}><KeyRound size={18} /><span>Mit Code beitreten</span></button>
              {isHost(me) && <button className="es-action" role="menuitem" onClick={() => setMode('create')}><Plus size={18} /><span>Neues Event</span></button>}
              <button className="es-action muted" role="menuitem" onClick={onOverview}><LayoutGrid size={18} /><span>Event-Übersicht</span></button>
            </div>
          </>
        ) : (
          <div className="es-form">
            <div className="es-form-head">
              <button className="es-form-back" onClick={() => setMode('list')}><ChevronLeft size={22} /><span>Events</span></button>
              <span className="es-form-title">{mode === 'join' ? 'Beitreten' : 'Neues Event'}</span>
              <span />
            </div>
            {mode === 'join' ? <JoinForm onSubmit={onJoin} /> : <CreateEventForm onSubmit={onCreate} />}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function TabBar({ view, onSelect, tabs }) {
  return (
    <nav className="ab-tabbar" aria-label="Navigation">
      {tabs.map(t => (
        <button key={t.k} className={`ab-tab ${view === t.k ? 'active' : ''}`} onClick={() => onSelect(t.k)}
          aria-current={view === t.k ? 'page' : undefined}>
          <span className="ab-tab-icon">
            {t.icon}
            {t.badge > 0 && <span className="ab-tab-badge">{t.badge > 9 ? '9+' : t.badge}</span>}
            {!t.badge && t.dot && view !== t.k && <span className="ab-tab-dot" aria-label="Neu" />}
          </span>
          <span className="ab-tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

// ============================================================
// Mehr tab: crew, tools, invite, event settings (profile: top bar)
// ============================================================

export const MORE_TITLES = {
  crew: 'Crew', schedule: 'Programm', kitty: 'Kassensturz', polls: 'Umfragen',
  team_split: 'Teams auslosen', chessclock: 'Schachuhr', invite: 'Einladen',
  friends: 'Freunde', profile: 'Profil', settings: 'Event-Einstellungen',
};

export const MORE_PAGES = Object.keys(MORE_TITLES);

export const GAME_PAGES = ['competitions', 'jeopardy', 'schnelle_fragen', 'gleich_gedacht', 'stichwort', 'wortzirkus', 'skala', 'imposter'];

export const TAB_TITLES = { start: 'Start', games: 'Spiele', challenges: 'Challenges', chat: 'Chat', more: 'Mehr' };

export const NAV_INIT = { tab: 'start', stacks: { start: [], games: [], challenges: [], chat: [], more: [] } };
