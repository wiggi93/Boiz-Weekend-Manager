import { useState, useEffect } from 'react';
import { RotateCcw, ArrowLeft, ChevronRight } from 'lucide-react';
import { appConfirm } from '../ui.jsx';

// ============================================================
// 5 Schnelle Fragen (Gemischtes Hack — Tool, non-competitive)
// Every event member can navigate. Backend keeps `qIds` (shuffled
// indices into the static SCHNELLE_FRAGEN bank) + `currentIdx` so all
// participants see the exact same question simultaneously.
// ============================================================

// Mulberry32 — small deterministic PRNG used to seed-shuffle the
// question bank so a fresh deck order is stable for everyone.
function seededShuffle(arr, seed) {
  const a = [...arr];
  let s = seed >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(r * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The question bank is ~260 KB — loaded on first use of the game instead of
// with the app, so opening the app stays fast.
let schnelleBank = null;

let schnelleBankPromise = null;

function useSchnelleBank() {
  const [bank, setBank] = useState(schnelleBank);
  useEffect(() => {
    if (bank) return;
    if (!schnelleBankPromise) {
      schnelleBankPromise = import('../schnelleFragenBank.js')
        .then(m => { schnelleBank = m.SCHNELLE_FRAGEN; return schnelleBank; })
        .catch(err => { schnelleBankPromise = null; throw err; });
    }
    let alive = true;
    schnelleBankPromise.then(b => { if (alive) setBank(b); }).catch(() => {});
    return () => { alive = false; };
  }, [bank]);
  return bank;
}

// Pick N distinct random question indices from the full bank.
function pickFive(SCHNELLE_FRAGEN, n = 5) {
  const ids = SCHNELLE_FRAGEN.map((_, i) => i);
  const shuffled = seededShuffle(ids, (Date.now() ^ 0x9e3779b9) & 0xffffffff);
  return shuffled.slice(0, Math.min(n, shuffled.length));
}

export function SchnelleFragenView(props) {
  const bank = useSchnelleBank();
  if (!bank) return <div className="ww-empty" style={{ padding: 40 }}><span className="ww-spinner" /></div>;
  return <SchnelleFragenGame {...props} SCHNELLE_FRAGEN={bank} />;
}

function SchnelleFragenGame({ state, onPatch, SCHNELLE_FRAGEN }) {
  // A round is exactly 5 questions. qIds holds those 5 bank indices.
  const qIds = Array.isArray(state?.qIds) && state.qIds.length ? state.qIds : null;
  const currentIdx = Math.max(0, Number(state?.currentIdx) || 0);

  const ensureDeck = () => {
    if (qIds) return qIds;
    const five = pickFive(SCHNELLE_FRAGEN);
    onPatch({ qIds: five, currentIdx: 0 });
    return five;
  };

  const deck = qIds || pickFive(SCHNELLE_FRAGEN);
  const safeIdx = Math.min(currentIdx, deck.length - 1);
  const currentQ = SCHNELLE_FRAGEN[deck[safeIdx]] || SCHNELLE_FRAGEN[0];
  const total = deck.length;
  const isLast = safeIdx >= total - 1;
  // Backwards-compat: bank entries used to be plain strings; now objects.
  const q = typeof currentQ === 'string' ? { q: currentQ } : (currentQ || {});

  const goPrev = () => {
    const d = ensureDeck();
    const next = Math.max(0, safeIdx - 1);
    onPatch({ qIds: d, currentIdx: next });
  };
  const goNext = () => {
    const d = ensureDeck();
    if (safeIdx >= d.length - 1) return; // stop at the 5th — use "neu" to restart
    onPatch({ qIds: d, currentIdx: safeIdx + 1 });
  };
  const reshuffle = async () => {
    if (!await appConfirm('5 neue Fragen ziehen?', { title: 'Neue Runde?', destructive: false, okLabel: 'Neue Fragen' })) return;
    onPatch({ qIds: pickFive(SCHNELLE_FRAGEN), currentIdx: 0 });
  };

  return (
    <div className="ww-schnelle">
      <p className="ww-muted" style={{ fontSize: 12, marginTop: 0 }}>
        5 Fragen pro Runde. Alle sehen dieselben, diskutiert sie aus. Danach „Neue 5" für die nächste Runde.
      </p>

      <div className="ww-schnelle-card">
        <div className="ww-schnelle-counter">
          <span className="ww-schnelle-counter-num">{safeIdx + 1}</span>
          <span className="ww-schnelle-counter-total">/ {total}</span>
        </div>
        <div className="ww-schnelle-question">{q.q}</div>
        {(q.ep || q.year || q.author || q.link) && (
          <div className="ww-schnelle-meta">
            {q.author && <span className="ww-schnelle-chip">{q.author}</span>}
            {q.ep && <span className="ww-schnelle-chip">Folge {q.ep}</span>}
            {q.year && <span className="ww-schnelle-chip">{q.year}</span>}
            {q.link && (
              <a
                className="ww-schnelle-spotify"
                href={q.link}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="ww-schnelle-spotify-dot" /> Spotify{q.ts ? ` · ${q.ts}` : ''}
              </a>
            )}
          </div>
        )}
      </div>

      <div className="ww-schnelle-nav">
        <button className="ww-schnelle-nav-btn" onClick={goPrev} disabled={safeIdx === 0} aria-label="Vorherige Frage">
          <ArrowLeft size={20} />
        </button>
        {isLast ? (
          <button className="ww-schnelle-nav-btn primary" onClick={reshuffle} aria-label="Neue 5 Fragen">
            <RotateCcw size={18} />
            <span>Neue 5</span>
          </button>
        ) : (
          <button className="ww-schnelle-nav-btn primary" onClick={goNext} aria-label="Nächste Frage">
            <span>Nächste</span>
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {!isLast && (
        <button className="ww-text-btn" onClick={reshuffle} style={{ marginTop: 16 }}>
          <RotateCcw size={14} /> Neue 5 ziehen
        </button>
      )}
    </div>
  );
}
