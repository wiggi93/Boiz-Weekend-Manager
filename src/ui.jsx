import { mirrorBallTiles } from './lib/mirrorball.js';
import { useState, useEffect, useRef } from 'react';
import { flushSync, createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Settings, X, ArrowLeft } from 'lucide-react';

// ---- Confirm singleton (no prop drilling) ----
// All components call appConfirm() directly; the root App wires up the setState.
let _confirmSetState = null;

export function _initConfirm(fn) { _confirmSetState = fn; }

export function appConfirm(msg, opts = {}) {
  if (!_confirmSetState) return Promise.resolve(false);
  return new Promise(resolve => {
    _confirmSetState({ msg, title: opts.title || 'Bist du sicher?', destructive: opts.destructive !== false, okLabel: opts.okLabel, resolve });
  });
}

export const EMOJI_AVATARS = [
  // Originals first so existing users keep their pick near the top
  '🦁','🐻','🐺','🦊','🐯','🦅','🦍','🐂','🐉','🦈','⚔️','🔥','💪','🍺','🎸','🏍️','⚡','💀','🍻','🐗','🐲','🥃','🎯','🤘',
  // More beasts
  '🐸','🦖','🦕','🦏','🐊','🦂','🐙','🦉','🦇','🐍','🐢','🦦','🦡','🐘','🦒','🦬','🐅','🦌','🐎',  // Characters / party
  '👑','🛡️','🏆','🚀','🛸','👽','🤖','👾','🧙','🥷','🧛','🦸','🦹','🤠','🎃','🤡','👻','🌟','💥','🌈',
  // Vibes / genuss
  '🍷','🥂','🍾','🥁','🎮','🃏','🎲','🎺','🌶️','🧨',
];

// Avatar grid that collapses to a first row or two, with a "mehr/weniger"
// toggle so the long list doesn't dominate the form. Auto-expands if the
// current pick lives in the hidden tail.
const AVATAR_COLLAPSED = 18;

export function EmojiAvatarPicker({ value, onPick }) {
  const [expanded, setExpanded] = useState(false);
  // Collapsed, the current pick always stays visible.
  const first = EMOJI_AVATARS.slice(0, AVATAR_COLLAPSED);
  const shown = expanded ? EMOJI_AVATARS : (!value || first.includes(value) ? first : [value, ...first.slice(0, -1)]);
  return (
    <>
      <div className="ww-emoji-grid">
        {shown.map(e => (
          <button key={e} type="button" className={`ww-emoji-btn ${value === e ? 'sel' : ''}`} onClick={() => onPick(e)}>{e}</button>
        ))}
      </div>
      {EMOJI_AVATARS.length > AVATAR_COLLAPSED && (
        <button type="button" className="ww-text-btn" style={{ marginTop: 4 }} onClick={() => setExpanded(x => !x)}>
          {expanded ? 'Weniger anzeigen' : 'Alle Avatare anzeigen'}
        </button>
      )}
    </>
  );
}

export function BootScreen() {
  return (
    <div className="ww-boot">
      <div className="ww-boot-inner">
        <MirrorBall size={112} />
        <div className="ww-boot-text">Boiz</div>
      </div>
    </div>
  );
}

// ============================================================
// iOS-style navigation: one stack of pages per tab. Pages slide in from the
// right; swipe right anywhere on a page to go back (the page underneath
// follows with the usual parallax). Every page is its own scroller, so going
// back lands exactly where you left off.
// ============================================================

export const NAV_MS = 300;

export const prefersReducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A touch starting here should keep its normal meaning: text fields, sliders,
// drawing surfaces, and horizontal scrollers that can still scroll back to the left.
function swipeBlocked(el, stop) {
  for (let n = el; n && n !== stop && n.nodeType === 1; n = n.parentElement) {
    if (n.matches('input, textarea, select, canvas, [contenteditable="true"], [data-noswipe]')) return true;
    if (n.scrollLeft > 0 && n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

// "Swipe right to go back" on `hostRef`. getLayers() returns the element
// that follows the finger (`top`) and optionally the one revealed under it
// (`below`, moved with parallax). onCommit runs once the page has slid out.
export function useSwipeBack(hostRef, { enabled, getLayers, onCommit }) {
  const opts = useRef(null);
  opts.current = { enabled, getLayers, onCommit };
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let st = null;
    let busy = false;
    const paint = (s, d) => {
      s.top.style.transform = `translate3d(${d}px,0,0)`;
      if (s.below) s.below.style.transform = `translate3d(${(d / s.w - 1) * 30}%,0,0)`;
    };
    const onStart = (e) => {
      st = null;
      if (busy || !opts.current.enabled || e.touches.length !== 1) return;
      if (swipeBlocked(e.target, host)) return;
      const t = e.touches[0];
      st = { x0: t.clientX, y0: t.clientY, dx: 0, lock: false, lx: t.clientX, lt: e.timeStamp, v: 0 };
    };
    const onMove = (e) => {
      if (!st) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x0;
      const dy = t.clientY - st.y0;
      if (!st.lock) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (dx <= 0 || Math.abs(dx) < Math.abs(dy) * 1.3) { st = null; return; }
        const layers = opts.current.getLayers();
        if (!layers?.top) { st = null; return; }
        Object.assign(st, layers, { lock: true, w: host.clientWidth || window.innerWidth });
        host.classList.add('nv-dragging');
        st.top.style.transition = 'none';
        if (st.below) st.below.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      st.dx = Math.max(0, dx);
      const dt = e.timeStamp - st.lt;
      if (dt > 0) { st.v = (t.clientX - st.lx) / dt; st.lx = t.clientX; st.lt = e.timeStamp; }
      paint(st, st.dx);
    };
    const onEnd = () => {
      const s = st;
      st = null;
      if (!s || !s.lock) return;
      const commit = s.dx > s.w * 0.4 || (s.v > 0.35 && s.dx > 24);
      const ms = prefersReducedMotion() ? 0 : 240;
      const ease = `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
      s.top.style.transition = ease;
      if (s.below) s.below.style.transition = ease;
      paint(s, commit ? s.w : 0);
      busy = true;
      setTimeout(() => {
        busy = false;
        if (commit) flushSync(() => opts.current.onCommit());
        host.classList.remove('nv-dragging');
        for (const el of [s.top, s.below]) if (el && el.isConnected) { el.style.transition = ''; el.style.transform = ''; }
      }, ms + 20);
    };
    host.addEventListener('touchstart', onStart, { passive: true });
    host.addEventListener('touchmove', onMove, { passive: false });
    host.addEventListener('touchend', onEnd);
    host.addEventListener('touchcancel', onEnd);
    return () => {
      host.removeEventListener('touchstart', onStart);
      host.removeEventListener('touchmove', onMove);
      host.removeEventListener('touchend', onEnd);
      host.removeEventListener('touchcancel', onEnd);
    };
  }, [hostRef]);
}

// iOS-style large title, with an optional back link above it.
// The mirror ball. `hang` puts it on a string at the top right of a page.
const BALL = mirrorBallTiles(9);
export function MirrorBall({ size = 64, still, hang }) {
  const ball = (
    <svg className={`mb ${still ? 'still' : ''}`} width={size} height={size} viewBox="-101 -101 202 202" aria-hidden="true">
      <circle r="100" fill="#1a1014" />
      {BALL.map((t, i) => <path key={i} d={t.d} fill={t.fill} className={t.spark ? 'spark' : undefined} style={t.spark ? { '--f': t.fill } : undefined} />)}
    </svg>
  );
  return hang ? <div className="mb-hang">{ball}</div> : ball;
}

export function PageHeader({ title, subtitle, back, onBack, right }) {
  return (
    <div className="ab-page-head">
      {back && (
        <button className="ab-back" onClick={onBack}><ChevronLeft size={22} /><span>{back}</span></button>
      )}
      <div className="ab-page-row">
        <h1 className="ab-title">{title}</h1>
        {right}
      </div>
      {subtitle && <div className="ab-subtitle">{subtitle}</div>}
    </div>
  );
}

// Rules of a game: open the first time, afterwards folded away.
export function GameRules({ id, children }) {
  const key = `boiz_rules_${id}`;
  const [open] = useState(() => { try { return !localStorage.getItem(key); } catch (_) { return true; } });
  useEffect(() => { try { localStorage.setItem(key, '1'); } catch (_) {} }, [key]);
  return (
    <details className="gg-rules" open={open}>
      <summary>So geht’s <ChevronDown size={18} /></summary>
      <div>{children}</div>
    </details>
  );
}

// A row in an iOS-style grouped list.
export function ListRow({ icon, title, sub, value, onClick, danger, dot, chevron = true }) {
  return (
    <button className={`ab-row ${danger ? 'danger' : ''}`} onClick={onClick}>
      {icon && <span className="ab-row-icon">{icon}</span>}
      <span className="ab-row-main">
        <span className="ab-row-title">{title}</span>
        {sub && <span className="ab-row-sub">{sub}</span>}
      </span>
      {value != null && <span className="ab-row-value">{value}</span>}
      {dot && <span className="ab-row-dot" aria-label="Neu" />}
      {chevron && <ChevronRight size={18} className="ab-row-chev" />}
    </button>
  );
}

// ============================================================
// Module header (title + gear for host)
// ============================================================

export function ModuleHeader({ title, admin, onOpenSettings }) {
  return (
    <div className="ww-mod-header">
      <h3 className="ww-mod-header-title">{title}</h3>
      {admin && (
        <button className="ww-icon-btn ww-icon-btn-sm" onClick={onOpenSettings} aria-label="Live Settings">
          <Settings size={14} />
        </button>
      )}
    </div>
  );
}

export function StatPill({ label, value, accent }) {
  return (
    <div className={`ww-stat ${accent ? 'accent' : ''}`}>
      <div className="ww-stat-val">{value}</div>
      <div className="ww-stat-lbl">{label}</div>
    </div>
  );
}

export function rankBadge(i) {
  if (i === 0) return '🥇';
  if (i === 1) return '🥈';
  if (i === 2) return '🥉';
  return `${i + 1}.`;
}

// ============================================================
// Shared palette (team split etc.)
// ============================================================

export const ENTRANT_PALETTE = ['#ff5f95', '#3ddc84', '#4cc9f0', '#ffc24b', '#b58cff', '#ff7a3d', '#d7e34a', '#8fb3ff'];

// ============================================================
// Live settings drawer
// ============================================================

export function ModuleSettingsDrawer({ title, onClose, children }) {
  // `position: fixed` is relative to the LAYOUT viewport, which iOS does not
  // shrink for the keyboard — so a bottom-anchored drawer keeps extending
  // behind it. Earlier attempts guessed a keyboard height and forced
  // window.scrollTo(0,0) to undo iOS's page-translate; that fought the browser
  // (and broke badly when stepping through fields with the keyboard's ‹ › bar).
  //
  // Instead: anchor the drawer to the VISUAL viewport. offsetTop/height
  // describe exactly the area the user can actually see, translation and
  // keyboard included, so the drawer simply follows it. Nothing is guessed and
  // iOS is never fought.
  const [vp, setVp] = useState(null); // { top, height, kb }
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
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);
  // >20px filters out the address-bar shuffle; only a real keyboard counts.
  const kbOpen = !!vp && vp.kb > 20;

  // Lifting the drawer above the keyboard isn't enough on its own: a field far
  // down the form is then simply below the (now much shorter) drawer, so you
  // type blind. Remember whatever has focus and scroll it into the visible part
  // of the body — once on focus, and again when the keyboard height actually
  // arrives (visualViewport reports it *after* the focus event).
  const bodyRef = useRef(null);
  const focusedRef = useRef(null);
  // Deterministic instead of scrollIntoView: park the field a third of the way
  // down the *currently visible* body. scrollIntoView('center') kept leaving it
  // flush against the bottom edge, where iOS's autofill bar covers it.
  const revealFocused = () => {
    const body = bodyRef.current;
    const el = focusedRef.current;
    if (!body || !el || !document.contains(el)) return;
    const bodyRect = body.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const wanted = bodyRect.top + Math.min(bodyRect.height * 0.33, 160);
    const delta = elRect.top - wanted;
    if (Math.abs(delta) > 4) body.scrollTo({ top: body.scrollTop + delta, behavior: 'smooth' });
  };
  // iOS animates the keyboard in and reports the size in steps, so nudge the
  // field into place a few times rather than betting on a single moment.
  const revealSoon = () => [60, 250, 500].forEach(ms => setTimeout(revealFocused, ms));
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const onFocusIn = (e) => {
      if (!e.target?.matches?.('input, textarea, select, [contenteditable]')) return;
      focusedRef.current = e.target;
      revealSoon();
    };
    const onFocusOut = () => { focusedRef.current = null; };
    body.addEventListener('focusin', onFocusIn);
    body.addEventListener('focusout', onFocusOut);
    return () => {
      body.removeEventListener('focusin', onFocusIn);
      body.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  useEffect(() => { if (kbOpen) revealSoon(); }, [kbOpen, vp?.height]);

  // Portal to <body> so the drawer escapes any ancestor positioning
  // context (.ww-app's flex/overflow:hidden was clipping fixed children
  // on iOS Safari). With the portal it's a direct child of <body>,
  // position: fixed works as expected, and we can fill the viewport
  // safely.
  return createPortal(
    <>
      <div className="ww-drawer-backdrop" onClick={onClose} />
      <div
        className="ww-drawer"
        role="dialog"
        aria-modal="true"
        // While the keyboard is up the drawer stops being bottom-anchored and
        // instead covers exactly the visible viewport rectangle. top/height
        // come straight from visualViewport, so page-translate and keyboard are
        // both already accounted for — no guessed offsets. min-height/height
        // from the stylesheet must be cleared, since min-height beats
        // max-height in CSS and would stop it from shrinking.
        style={kbOpen ? {
          top: vp.top + 8,
          height: vp.height - 8,
          bottom: 'auto',
          minHeight: 0,
          maxHeight: 'none',
        } : undefined}
      >
        <div className="ww-drawer-head">
          <h3>{title}</h3>
          <button className="ww-icon-btn" onClick={onClose} aria-label="Schließen"><X size={16} /></button>
        </div>
        {/* Room to scroll the LAST field up into the reading position, plus
            slack for the keyboard's accessory bar if it overlaps us. */}
        <div
          className="ww-drawer-body"
          ref={bodyRef}
          style={kbOpen ? { paddingBottom: Math.round(vp.height * 0.7) } : undefined}
        >
          {children}
        </div>
      </div>
    </>,
    document.body
  );
}

export function DetailRow({ label, count, pts, bold }) {
  return (
    <div className={`ww-detail-row ${bold ? 'bold' : ''}`}>
      <span className="ww-detail-label">{label}</span>
      {count != null && <span className="ww-detail-count">×{count}</span>}
      <span className="ww-detail-pts">{pts} Pkt</span>
    </div>
  );
}

export function NotAllowed({ onBack }) {
  return (
    <div className="ww-form-wrap">
      <h2 className="ww-display ww-title-big">Nur für Hosts</h2>
      <p className="ww-muted">Diese Seite können nur die Hosts des Events öffnen.</p>
      {onBack && <button className="ww-big-cta" onClick={onBack}><ArrowLeft size={20} /><span>Zurück</span></button>}
    </div>
  );
}

export function ConfirmDialog({ msg, title, destructive, okLabel, resolve }) {
  const yes = () => { _confirmSetState(null); resolve(true); };
  const no = () => { _confirmSetState(null); resolve(false); };
  // Dismiss on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') no(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="ww-confirm-overlay" onClick={no}>
      <div
        className="ww-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ww-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="ww-confirm-title" className="ww-confirm-title">{title}</div>
        <div className="ww-confirm-msg">{msg}</div>
        <div className="ww-confirm-btns">
          <button className="ww-confirm-cancel" onClick={no}>Abbrechen</button>
          <button className={`ww-confirm-ok ${destructive ? '' : 'amber'}`} onClick={yes}>
            {okLabel || (destructive ? 'Löschen' : 'OK')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function Toast({ toast }) { return <div className="ww-toast" key={toast.id}>{toast.msg}</div>; }

// Photo over the whole screen; tap anywhere to close.
export function PhotoViewer({ src, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="pv" role="dialog" aria-label="Foto" onClick={onClose}>
      {src && <img src={src} alt="Foto" />}
      <button className="pv-close" onClick={onClose} aria-label="Schließen"><X size={22} /></button>
    </div>,
    document.body
  );
}
