import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Play, Hourglass } from 'lucide-react';

function fmtClock(ms) {
  if (ms <= 0) return '0:00';
  const totalSec = ms / 1000;
  if (totalSec < 10) return totalSec.toFixed(1);
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Classic two-player chess clock. Pure local timer — nothing is persisted.
// Two stacked tap-zones (top one rotated 180° for the player sitting
// opposite). You tap your own side when you're done → the opponent's clock
// starts counting down.
export function ChessClockView() {
  const [phase, setPhase] = useState('setup'); // 'setup' | 'play'
  const [minutes, setMinutes] = useState(5);
  const [increment, setIncrement] = useState(0); // Fischer increment (sec/move)
  const [topMs, setTopMs] = useState(0);
  const [bottomMs, setBottomMs] = useState(0);
  const [active, setActive] = useState(null); // 'top' | 'bottom' | null (not started)
  const [paused, setPaused] = useState(false);
  const lastRef = useRef(0);

  const flagged = topMs <= 0 ? 'top' : bottomMs <= 0 ? 'bottom' : null;
  const running = phase === 'play' && !!active && !paused && !flagged;

  useEffect(() => {
    if (!running) return;
    lastRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = now - lastRef.current;
      lastRef.current = now;
      if (active === 'top') setTopMs(v => Math.max(0, v - dt));
      else if (active === 'bottom') setBottomMs(v => Math.max(0, v - dt));
    }, 100);
    return () => clearInterval(id);
  }, [running, active]);

  const start = () => {
    const ms = Math.max(1, Number(minutes) || 1) * 60000;
    setTopMs(ms); setBottomMs(ms);
    setActive(null); setPaused(false);
    setPhase('play');
  };

  const tap = (side) => {
    if (phase !== 'play' || flagged || paused) return;
    if (active && active !== side) return; // not your turn
    const inc = (Number(increment) || 0) * 1000;
    if (inc > 0) {
      if (side === 'top') setTopMs(v => v + inc);
      else setBottomMs(v => v + inc);
    }
    setActive(side === 'top' ? 'bottom' : 'top');
  };

  const reset = () => { setPhase('setup'); setActive(null); setPaused(false); };
  const restart = () => {
    const ms = Math.max(1, Number(minutes) || 1) * 60000;
    setTopMs(ms); setBottomMs(ms); setActive(null); setPaused(false);
  };

  if (phase === 'setup') {
    const presets = [1, 3, 5, 10, 15, 30];
    return (
      <div className="ww-chess-setup">
        <p className="ww-muted" style={{ fontSize: 13, marginTop: -4 }}>
          Legt das Handy zwischen euch. Wer gezogen hat, tippt auf die eigene Seite, dann läuft die andere Uhr.
        </p>
        <label className="ww-label">Minuten pro Person</label>
        <input className="ww-input" type="number" inputMode="numeric" min={1} max={180}
          value={minutes} onChange={e => setMinutes(e.target.value)} />
        <div className="ww-chess-presets">
          {presets.map(p => (
            <button key={p} type="button"
              className={`ww-mini-btn ${Number(minutes) === p ? 'active' : ''}`}
              onClick={() => setMinutes(p)}>{p} min</button>
          ))}
        </div>
        <label className="ww-label" style={{ marginTop: 14 }}>Bonus-Sekunden pro Zug (optional)</label>
        <input className="ww-input" type="number" inputMode="numeric" min={0} max={60}
          value={increment} onChange={e => setIncrement(e.target.value)} />
        <button className="ww-big-cta green" onClick={start} style={{ marginTop: 18 }}>
          <Play size={20} /><span>Schachuhr starten</span>
        </button>
      </div>
    );
  }

  // Play phase = a fixed full-screen layer (portal to body) so it fits the
  // viewport exactly and never scrolls — like a real chess-clock app.
  return createPortal(
    <div className="ww-chess-fs">
      <button
        className={`ww-chess-zone top ${active === 'top' ? 'active' : ''} ${flagged === 'top' ? 'flag' : ''}`}
        onClick={() => tap('top')}
        disabled={!!flagged}
      >
        <span className="ww-chess-time">{fmtClock(topMs)}</span>
        {flagged === 'top' && <span className="ww-chess-lost">Zeit abgelaufen</span>}
        {!flagged && active === 'top' && <span className="ww-chess-hint">Du bist dran. Tipp, wenn du gezogen hast</span>}
      </button>

      <div className="ww-chess-controls">
        <button className="ww-mini-btn" onClick={() => setPaused(p => !p)} disabled={!active || !!flagged}>
          {paused ? <Play size={13} /> : <Hourglass size={13} />} {paused ? 'Weiter' : 'Pause'}
        </button>
        <button className="ww-mini-btn" onClick={restart}>↺ Neu</button>
        <button className="ww-mini-btn red" onClick={reset}><X size={12} /> Beenden</button>
      </div>

      <button
        className={`ww-chess-zone bottom ${active === 'bottom' ? 'active' : ''} ${flagged === 'bottom' ? 'flag' : ''}`}
        onClick={() => tap('bottom')}
        disabled={!!flagged}
      >
        <span className="ww-chess-time">{fmtClock(bottomMs)}</span>
        {flagged === 'bottom' && <span className="ww-chess-lost">Zeit abgelaufen</span>}
        {!flagged && active === 'bottom' && <span className="ww-chess-hint">Du bist dran. Tipp, wenn du gezogen hast</span>}
        {!flagged && active === null && <span className="ww-chess-hint">Warte auf den Zug gegenüber</span>}
      </button>
    </div>,
    document.body
  );
}
