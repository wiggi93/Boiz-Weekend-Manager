import { useState, useEffect } from 'react';

// The part of the screen the user can actually see. iOS doesn't shrink the
// page for the keyboard: it shrinks the visual viewport and, for a field low
// on the screen, pans it down by up to the full keyboard height. So the
// keyboard is recognised by the height alone. Subtracting offsetTop as well
// makes a fully panned page look as if the keyboard were closed.
export function useVisualViewport() {
  const [vp, setVp] = useState(() => ({ top: 0, height: window.innerHeight, kbOpen: false }));
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const apply = () => {
      const full = Math.max(window.innerHeight, document.documentElement.clientHeight);
      const next = { top: Math.round(vv.offsetTop), height: Math.round(vv.height), kbOpen: full - vv.height > 120 };
      setVp(p => (p.top === next.top && p.height === next.height && p.kbOpen === next.kbOpen ? p : next));
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => { vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }, []);
  return vp;
}
