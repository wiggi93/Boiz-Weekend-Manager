import { useState, useEffect, useRef, useMemo, useId, useCallback } from 'react';
import { Check, Plus, Trash2, Sparkles } from 'lucide-react';
import {
  jeoColorImageUrls, addJeoColorImage, pb, listJeoColorImages, deleteJeoColorImage, jeoColorGuess, jeoColorReveal,
  getMyJeoColorGuess, jeoColorLive, listJeoColorLive, subscribeJeoColorLive,
} from '../api.js';
import {
  hexToRgb, fillMasked, toLab, selectSimilar, brush, finishMask, dominantColor, isColorful,
} from '../colorImage.js';
import { qPoints } from '../lib/points.js';
import { ModuleSettingsDrawer, appConfirm } from '../ui.jsx';

const hsbToHex = (h, s, b) => {
  s /= 100; b /= 100;
  const f = (n) => { const k = (n + h / 60) % 6; return b - b * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
};

const JEO_COLOR_KIND = { flag: 'Flagge', logo: 'Logo', photo: 'Bild' };

// Picture tiles: original + mask, decoded once per size. Built-in photos are
// static files (public/jeo), uploads come from jeo_color_images.
const jeoPicCache = new Map();

function loadJeoPic(color, max) {
  const key = `${color.id}@${max}`;
  if (!jeoPicCache.has(key)) {
    const p = (async () => {
      const urls = color.rec ? await jeoColorImageUrls(color.rec, [color.image, color.mask])
        : [`${color.src}.webp?v=2`, `${color.src}-mask.webp?v=2`].map(f => `${import.meta.env.BASE_URL}${f}`);
      const [img, msk] = await Promise.all(urls.map(async (u) => {
        const r = await fetch(u);
        if (!r.ok) throw new Error(`Bild ${r.status}`);
        return createImageBitmap(await r.blob());
      }));
      const f = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * f), h = Math.round(img.height * f);
      const px = (bmp) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(bmp, 0, 0, w, h);
        return x.getImageData(0, 0, w, h).data;
      };
      const m = px(msk), mask = new Uint8Array(w * h);
      for (let i = 0; i < mask.length; i++) mask[i] = m[i * 4];
      return { w, h, src: px(img), mask };
    })();
    p.catch(() => jeoPicCache.delete(key));
    jeoPicCache.set(key, p);
  }
  return jeoPicCache.get(key);
}

function JeoColorPhoto({ color, fill, small, original }) {
  const ref = useRef(null);
  const [pic, setPic] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    setErr(false);
    loadJeoPic(color, small ? 240 : 640).then(p => { if (alive) setPic(p); }, () => { if (alive) setErr(true); });
    return () => { alive = false; };
  }, [color.id, small]);
  useEffect(() => {
    const c = ref.current;
    if (!pic || !c) return undefined;
    const raf = requestAnimationFrame(() => {
      if (c.width !== pic.w || c.height !== pic.h) { c.width = pic.w; c.height = pic.h; }
      const out = new ImageData(pic.w, pic.h);
      if (original) out.data.set(pic.src);
      else fillMasked(pic.src, pic.mask, pic.w, pic.h, color.hex, fill ? hexToRgb(fill) : null, out.data);
      c.getContext('2d').putImageData(out, 0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [pic, fill, original, color.hex]);
  return (
    <div className={`jc-art photo ${small ? 'small' : ''}`}>
      {pic ? <canvas ref={ref} width={pic.w} height={pic.h} /> : <span className="jc-photo-wait">{err ? 'Bild nicht verfügbar' : 'Bild lädt …'}</span>}
    </div>
  );
}

// fill: a hex (guess or original) or null = hatched "missing". original: show
// the untouched picture (same as fill = the target colour for logos / flags).
function JeoColorArt(props) {
  return props.color?.kind === 'photo' ? <JeoColorPhoto {...props} /> : <JeoColorSvg {...props} />;
}

function JeoColorSvg({ color, fill, small }) {
  const pid = useId().replace(/:/g, '');
  const html = useMemo(() => {
    const svg = String(color?.svg || '');
    const vb = (svg.match(/viewBox="[\d.\s-]*?([\d.]+)\s+[\d.]+"/) || [])[1];
    const w = (Number(vb) || 24) / 10;
    const defs = `<defs><pattern id="jc${pid}" patternUnits="userSpaceOnUse" width="${w}" height="${w}" patternTransform="rotate(45)"><rect width="${w}" height="${w}" fill="#a1a1aa"/><rect width="${w / 2}" height="${w}" fill="#52525b"/></pattern></defs>`;
    const paint = fill ? `#${String(fill).replace('#', '')}` : `url(#jc${pid})`;
    return svg.replace(/\{C\}/g, paint).replace(/^(<svg[^>]*>)/, `$1${defs}`);
  }, [color?.svg, fill, pid]);
  return <div className={`jc-art ${color?.kind === 'flag' ? 'flag' : 'logo'} ${small ? 'small' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Host: turn an own picture into a colour tile. Tap the colour that should be
// missing, fix the edges with brush / eraser, name it, done.
const JEO_PIC_MAX = 900;

function JeoPicEditor({ eventId, file, onDone, onClose }) {
  const canvasRef = useRef(null);
  const st = useRef(null); // { w, h, src, lab, raw, undo: [masks], seed }
  const drag = useRef(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState('fill'); // fill | add | erase | pick
  const [tol, setTol] = useState(30);
  const [everywhere, setEverywhere] = useState(false);
  const [size, setSize] = useState(4); // brush, % of the width
  const [test, setTest] = useState(null); // preview colour, null = hatch
  const [hex, setHex] = useState(null);
  const [picked, setPicked] = useState(false); // hex chosen by hand
  const [share, setShare] = useState(0);
  const [undoN, setUndoN] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const testRef = useRef(null); testRef.current = test;
  const hexRef = useRef(null); hexRef.current = hex;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const bmp = await createImageBitmap(file);
        const f = Math.min(1, JEO_PIC_MAX / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * f)), h = Math.max(1, Math.round(bmp.height * f));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.fillStyle = '#e4e4e7'; x.fillRect(0, 0, w, h); // transparent PNGs
        x.drawImage(bmp, 0, 0, w, h);
        const src = x.getImageData(0, 0, w, h).data;
        if (!alive) return;
        st.current = { w, h, src, lab: toLab(src), raw: new Uint8Array(w * h), undo: [], seed: null, canvas: c };
        setReady(true);
      } catch { if (alive) setErr('Das Bild lässt sich nicht öffnen. Nimm ein JPG, PNG oder WebP.'); }
    })();
    return () => { alive = false; };
  }, [file]);

  const paint = useCallback((quick) => {
    const s = st.current, c = canvasRef.current;
    if (!s || !c) return;
    const out = new ImageData(s.w, s.h);
    fillMasked(s.src, quick ? s.raw : finishMask(s.raw, s.w, s.h), s.w, s.h, hexRef.current || '808080', testRef.current ? hexToRgb(testRef.current) : null, out.data);
    c.getContext('2d').putImageData(out, 0, 0);
  }, []);
  // After every change of the area: new target colour, share, repaint.
  const settle = useCallback((keepHex) => {
    const s = st.current;
    const d = dominantColor(s.src, s.lab, s.raw);
    if (!keepHex || !d.hex) { hexRef.current = d.hex; setHex(d.hex); setPicked(false); }
    setShare(d.share); setUndoN(s.undo.length);
    paint();
  }, [paint]);
  useEffect(() => { if (ready) paint(); }, [ready, test, hex, paint]);

  const push = () => { const s = st.current; s.undo.push(s.raw.slice()); if (s.undo.length > 15) s.undo.shift(); };
  const applySeed = (t, all) => {
    const s = st.current;
    if (!s?.seed) return;
    s.raw = s.undo[s.undo.length - 1].slice();
    selectSimilar(s.lab, s.w, s.h, s.seed.x, s.seed.y, t, all, s.raw);
    settle();
  };
  const pos = (e) => {
    const r = canvasRef.current.getBoundingClientRect(), s = st.current;
    return { x: Math.max(0, Math.min(s.w - 1, Math.round((e.clientX - r.left) / r.width * s.w))), y: Math.max(0, Math.min(s.h - 1, Math.round((e.clientY - r.top) / r.height * s.h))) };
  };
  const down = (e) => {
    const s = st.current;
    if (!s || e.button > 0) return;
    const p = pos(e);
    setErr('');
    if (mode === 'pick') {
      const i = (p.y * s.w + p.x) * 4;
      const h = [s.src[i], s.src[i + 1], s.src[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
      setHex(h); setPicked(true);
      return;
    }
    push();
    if (mode === 'fill') { s.seed = p; applySeed(tol, everywhere); return; }
    s.seed = null;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = p;
    brush(s.raw, s.w, s.h, p.x, p.y, size / 100 * s.w / 2, mode === 'add' ? 255 : 0);
    paint(true);
  };
  const move = (e) => {
    if (!drag.current) return;
    const s = st.current, p = pos(e), a = drag.current, r = size / 100 * s.w / 2;
    const n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / Math.max(1, r / 2)));
    for (let i = 1; i <= n; i++) brush(s.raw, s.w, s.h, a.x + (p.x - a.x) * i / n, a.y + (p.y - a.y) * i / n, r, mode === 'add' ? 255 : 0);
    drag.current = p;
    paint(true);
  };
  const up = () => { if (drag.current) { drag.current = null; settle(picked); } };
  const undo = () => { const s = st.current; if (!s?.undo.length) return; s.raw = s.undo.pop(); s.seed = null; settle(); };

  const problem = !share ? 'Tippe im Bild auf die Farbe, die fehlen soll.'
    : share < 0.01 ? 'Die Fläche ist zu klein, man erkennt sie kaum.'
    : !isColorful(hex) ? 'Schwarz, Weiß und Grau lassen sich schlecht erraten. Nimm eine kräftigere Farbe.'
    : name.trim().length < 2 ? 'Gib dem Bild noch einen Namen.' : '';
  const save = async () => {
    const s = st.current;
    setBusy(true); setErr('');
    try {
      const blob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('Bild konnte nicht gespeichert werden'))), type, q));
      const mask = finishMask(s.raw, s.w, s.h), id = new ImageData(s.w, s.h);
      for (let i = 0; i < mask.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = mask[i]; id.data[i * 4 + 3] = 255; }
      const mc = document.createElement('canvas'); mc.width = s.w; mc.height = s.h; mc.getContext('2d').putImageData(id, 0, 0);
      await addJeoColorImage(eventId, { name: name.trim(), hex, image: await blob(s.canvas, 'image/jpeg', 0.88), mask: await blob(mc, 'image/png') });
      onDone();
    } catch (e) { setErr(e?.status === 403 || e?.status === 400 ? 'Speichern nicht möglich. Bilder hochladen dürfen nur Hosts dieses Events.' : (e.message || 'Fehler beim Speichern')); setBusy(false); }
  };

  const modes = [['fill', '🪄', 'Fläche'], ['add', '🖌️', 'Pinsel'], ['erase', '🧽', 'Radierer'], ['pick', '💧', 'Pipette']];
  const hint = { fill: 'Antippen wählt die zusammenhängende Fläche aus. Nochmal tippen nimmt weitere dazu.', add: 'Mal Stellen dazu, die noch fehlen. Übrige Farbreste verraten die Lösung.', erase: 'Nimm weg, was nicht dazugehört.', pick: 'Tippe auf den Farbton, den man genau treffen soll.' }[mode];
  return (
    <ModuleSettingsDrawer title="🎨 Neues Bild" onClose={onClose}>
      <div className="jp-editor" data-noswipe>
        <div className="jp-stage">{ready
          ? <canvas ref={canvasRef} width={st.current.w} height={st.current.h} className={mode === 'add' || mode === 'erase' ? 'draw' : ''}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          : <div className="jc-photo-wait" style={{ padding: 40 }}>{err ? '' : 'Bild lädt …'}</div>}</div>
        <div className="jp-modes">
          {modes.map(([k, ic, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}><i>{ic}</i>{l}</button>)}
        </div>
        <div className="gg-hint">{hint}</div>
        {mode === 'fill' && (
          <>
            <label className="jp-range"><span>Wie großzügig?</span>
              <input type="range" min={6} max={80} value={tol} onChange={e => { const v = Number(e.target.value); setTol(v); applySeed(v, everywhere); }} />
            </label>
            <button type="button" className={`wz-switch ${everywhere ? 'on' : ''}`} onClick={() => { setEverywhere(!everywhere); applySeed(tol, !everywhere); }}>
              <i /><span><b>Überall im Bild</b><small>Nimmt diese Farbe auch an anderen Stellen dazu.</small></span>
            </button>
          </>
        )}
        {(mode === 'add' || mode === 'erase') && (
          <label className="jp-range"><span>Pinselgröße</span><input type="range" min={1} max={15} value={size} onChange={e => setSize(Number(e.target.value))} /></label>
        )}
        <div className="jp-actions">
          <button type="button" className="gg-link" disabled={!undoN} onClick={undo}>↩︎ Rückgängig</button>
          <button type="button" className="gg-link" disabled={!share} onClick={() => setTest(test ? null : hsbToHex(Math.floor(Math.random() * 360), 80, 85))}>{test ? 'Testfarbe aus' : '🎲 Testfarbe'}</button>
          <span className="jp-target">{hex ? <><i style={{ background: `#${hex}` }} /> gesucht</> : null}</span>
        </div>
        <label className="ww-label" style={{ margin: 0 }}>Was ist zu sehen?</label>
        <input className="ww-input" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="z. B. Unser alter Bulli" />
        {(err || problem) && <div className="gg-hint" style={{ textAlign: 'center' }}>{err ? <span className="gg-setup-problem">⚠️ {err}</span> : problem}</div>}
        <button className="ww-big-cta green" disabled={busy || !!problem} onClick={save}><Check size={20} /><span>{busy ? 'Speichere …' : 'In den Katalog'}</span></button>
        <p className="ww-muted jc-note">Das Bild sehen nur eingeloggte Mitglieder. Lade nur Bilder hoch, die du verwenden darfst.</p>
      </div>
    </ModuleSettingsDrawer>
  );
}

// Settings card: own pictures for Farbgedächtnis. They land in the general
// catalog; the event they were uploaded for draws them first.
export function JeoPicturesCard({ eventId }) {
  const me = pb.authStore.record;
  const [list, setList] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [file, setFile] = useState(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const l = await listJeoColorImages();
      setList(l); setErr('');
    } catch { setList([]); setErr('Bilder konnten nicht geladen werden.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!open || !list?.length) return undefined;
    let alive = true;
    const missing = list.filter(r => !thumbs[r.id]);
    Promise.all(missing.map(async r => [r.id, (await jeoColorImageUrls(r.id, [r.image], '240x240f'))[0]])).then(x => { if (alive && x.length) setThumbs(t => ({ ...t, ...Object.fromEntries(x) })); }, () => {});
    return () => { alive = false; };
  }, [open, list]);
  const del = async (r) => {
    if (!await appConfirm(`„${r.name}" aus dem Katalog löschen? Das Bild ist dann für alle Events weg.`, { title: 'Bild löschen?', okLabel: 'Löschen', destructive: true })) return;
    try { await deleteJeoColorImage(r.id); setList(l => l.filter(x => x.id !== r.id)); } catch { setErr('Löschen hat nicht geklappt.'); }
  };
  const mineN = (list || []).filter(r => r.event === eventId).length;
  return (
    <div className="gg-card">
      <div className="gg-card-head"><b>🎨 Bilder fürs Farbgedächtnis</b>{!!list?.length && <button className="gg-link" onClick={() => setOpen(!open)}>{open ? 'Zuklappen' : `Alle ansehen (${list.length})`}</button>}</div>
      <div className="gg-hint">Lade eigene Bilder hoch und such dir aus, welche Farbe fehlt. In diesem Event kommen sie zuerst dran{mineN ? ` (bisher ${mineN})` : ''}, danach bleiben sie für alle Events im Katalog.</div>
      <label className="jp-upload">
        <Plus size={18} /> Bild hinzufügen
        {/* Explicit types: iOS then hands over HEIC photos as JPEG. */}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f); }} />
      </label>
      {err && <div className="gg-hint"><span className="gg-setup-problem">⚠️ {err}</span></div>}
      {open && !!list?.length && (
        <div className="jp-grid">
          {list.map(r => (
            <div key={r.id} className="jp-cell">
              {thumbs[r.id] ? <img src={thumbs[r.id]} alt="" loading="lazy" /> : <div className="jp-ph" />}
              <div className="jp-cell-name"><i style={{ background: `#${r.hex}` }} />{r.name}</div>
              <small>{r.event === eventId ? 'dieses Event' : (r.expand?.by?.displayName || '')}</small>
              {(r.by === me?.id || me?.role === 'admin') && <button type="button" onClick={() => del(r)} aria-label="Löschen"><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
      )}
      {file && <JeoPicEditor eventId={eventId} file={file} onClose={() => setFile(null)} onDone={() => { setFile(null); setOpen(true); load(); }} />}
    </div>
  );
}

function JeoColorSliders({ value, onChange }) {
  const { h, s, b } = value;
  const full = `#${hsbToHex(h, 100, 100)}`;
  const rows = [
    { k: 'h', label: 'Farbton', max: 360, bg: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' },
    { k: 's', label: 'Sättigung', max: 100, bg: `linear-gradient(90deg,#${hsbToHex(h, 0, b)},#${hsbToHex(h, 100, b)})` },
    { k: 'b', label: 'Helligkeit', max: 100, bg: `linear-gradient(90deg,#000,#${hsbToHex(h, s, 100)})` },
  ];
  return (
    <div className="jc-sliders" style={{ '--jc-full': full }}>
      {rows.map(r => (
        <label key={r.k} className="jc-slider-row">
          <span>{r.label}</span>
          <input type="range" min={0} max={r.max} step={1} value={value[r.k]} className="jc-slider" style={{ background: r.bg }}
            onChange={e => onChange({ ...value, [r.k]: Number(e.target.value) })} />
        </label>
      ))}
    </div>
  );
}

// Result: the original next to every guess, best first; team averages.
export function JeoColorResult({ q, teams, usersById, me }) {
  const res = q?.color?.result;
  if (!res) return null;
  const nm = (u) => usersById[u]?.displayName || usersById[u]?.email?.split('@')[0] || '?';
  const em = (u) => usersById[u]?.emoji || '🍺';
  const teamOf = (u) => teams.find(t => (t.members || []).includes(u));
  const winTeams = res.winTeams || [];
  const pts = qPoints(q);
  const winnerLine = teams.length
    ? (winTeams.length ? `🏆 ${winTeams.map(id => teams.find(t => t.id === id)?.name || '?').join(' & ')} +${pts}` : 'Keiner hat abgegeben')
    : ((q.winners || []).length ? `🏆 ${(q.winners || []).map(u => `${em(u)} ${nm(u)}`).join(' & ')} +${pts}` : 'Keiner hat abgegeben');
  return (
    <div className="jc-result">
      <div className="jc-result-art">
        <JeoColorArt color={q.color} fill={q.color.hex} original />
        <div className="jc-target"><i style={{ background: `#${q.color.hex}` }} /> Original</div>
      </div>
      <div className="jc-winner">{winnerLine}</div>
      {teams.length > 0 && res.teamAvg && (
        <div className="jc-teams">
          {teams.filter(t => res.teamAvg[t.id] != null).sort((a, b) => res.teamAvg[b.id] - res.teamAvg[a.id]).map(t => (
            <span key={t.id} className={winTeams.includes(t.id) ? 'win' : ''}>{t.name}: Ø {Number(res.teamAvg[t.id]).toLocaleString('de-DE')} %</span>
          ))}
        </div>
      )}
      <div className="jc-guesses">
        {(res.guesses || []).map(g => (
          <div key={g.u} className={`jc-guess ${g.u === me.id ? 'me' : ''}`}>
            <i style={{ background: `#${g.hex}` }} />
            <span className="jc-guess-name">{em(g.u)} {nm(g.u)}{teams.length && teamOf(g.u) ? <small> · {teamOf(g.u).name}</small> : null}</span>
            <b>{g.score} %</b>
          </div>
        ))}
      </div>
    </div>
  );
}

// While others may be watching: send the colour I'm dialing, at most four
// times a second and only when it changed.
function useColorBroadcast(active, val, send) {
  const ref = useRef(null);
  ref.current = { val, send };
  useEffect(() => {
    if (!active) return undefined;
    let busy = false, sent = '', pauseUntil = 0;
    const tick = async () => {
      const { val: v, send: post } = ref.current;
      const key = `${v.h}/${v.s}/${v.b}`;
      if (busy || key === sent || Date.now() < pauseUntil) return;
      busy = true;
      try { await post(v); sent = key; } catch { pauseUntil = Date.now() + 2000; } finally { busy = false; }
    };
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [active]);
}

// I'm done (or don't play): watch what the others are dialing.
function JeoColorWatch({ q, qkey, players, done, me, mine, usersById, teams }) {
  const [live, setLive] = useState({}); // userId → record
  useEffect(() => {
    let alive = true, unsub = null;
    const put = (r) => setLive(m => (m[r.user] && m[r.user].updated > r.updated ? m : { ...m, [r.user]: r }));
    const load = () => listJeoColorLive(qkey).then(l => { if (alive) l.forEach(put); });
    subscribeJeoColorLive(qkey, (r) => { if (alive) put(r); }).then(u => { if (alive) { unsub = u; load(); } else u(); });
    // Updates sent while the phone was locked are gone: read the current state.
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { alive = false; document.removeEventListener('visibilitychange', onShow); unsub?.(); };
  }, [qkey]);
  const nm = (u) => usersById[u]?.displayName || '?';
  const list = [...players].sort((a, b) => (a.id === me.id) - (b.id === me.id) || nm(a.id).localeCompare(nm(b.id)));
  return (
    <div className="jc-shown live">
      {list.map(p => {
        const mineCell = p.id === me.id;
        const ready = mineCell || done.includes(p.id);
        const hex = mineCell ? mine?.hex : live[p.id]?.hex;
        const team = teams.find(t => (t.members || []).includes(p.id));
        return (
          <div key={p.id} className={`jc-shown-cell ${mineCell ? 'me' : ''}`}>
            <JeoColorArt color={q.color} fill={hex || null} small />
            <div className="jc-shown-name">{p.emoji || '🙂'} {mineCell ? 'Du' : nm(p.id)}</div>
            {team && <div className="jc-shown-team">{team.name}</div>}
            <div className={`jc-live-state ${ready ? 'ok' : ''}`}>{ready ? '✓ abgegeben' : 'stellt noch ein'}</div>
          </div>
        );
      })}
    </div>
  );
}

// Open colour tile: everybody guesses on their own phone. Handing in is final;
// from then on you watch the others live until the last one is done. Then all
// colours are shown, and the host reveals the original.
export function JeoColorRound({ q, round, qi, eventId, me, admin, players, teams, usersById, onClose }) {
  const qkey = `${round.id}:${qi}`;
  const done = q.colorDone || [];
  const shown = q.color?.shown || null; // step 2: everybody's colour, no scores yet
  const iPlay = players.some(p => p.id === me.id);
  const [sent, setSent] = useState(false);
  const iDone = sent || done.includes(me.id);
  const [val, setVal] = useState(() => ({ h: Math.floor(Math.random() * 360), s: 60, b: 80 }));
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const nm = (u) => usersById[u]?.displayName || usersById[u]?.email?.split('@')[0] || '?';
  useEffect(() => {
    if (!iDone || shown) return;
    setErr('');
    let alive = true;
    getMyJeoColorGuess(qkey).then(r => { if (alive && r?.color) setMine(r.color); });
    return () => { alive = false; };
  }, [qkey, iDone, shown]);
  const submit = async () => {
    setBusy(true); setErr('');
    try { await jeoColorGuess(eventId, round.id, qi, val); setMine({ ...val, hex: hsbToHex(val.h, val.s, val.b) }); setSent(true); }
    catch (e) { setErr(e.message || 'Fehler'); }
    finally { setBusy(false); }
  };
  const missing = players.filter(p => !done.includes(p.id) && p.id !== me.id);
  const missingNames = missing.map(p => nm(p.id)).join(', ').replace(/, ([^,]*)$/, ' und $1');
  const step = async (which) => {
    if (which === 'show' && !await appConfirm('Wer noch nicht abgegeben hat, bekommt hier keine Wertung.', { title: `Ohne ${missingNames} weitermachen?`, okLabel: 'Weiter', destructive: true })) return;
    setBusy(true); setErr('');
    try { await jeoColorReveal(eventId, round.id, qi, which); } catch (e) { setErr(e.message || 'Fehler'); } finally { setBusy(false); }
  };
  const guessing = !shown && iPlay && !iDone;
  // Somebody can see my colour: a player who is done, or a member who doesn't play.
  const watched = done.length > 0 || Object.keys(usersById).length > players.length;
  useColorBroadcast(guessing && watched && !busy, val, (v) => jeoColorLive(eventId, round.id, qi, v));
  const hex = hsbToHex(val.h, val.s, val.b);
  const name = q.color?.name || q.a;
  const teamOf = (u) => teams.find(t => (t.members || []).includes(u));
  const shownSorted = shown ? [...shown].sort((a, b) => {
    const ta = teams.indexOf(teamOf(a.u)), tb = teams.indexOf(teamOf(b.u));
    return ta - tb || nm(a.u).localeCompare(nm(b.u));
  }) : [];
  return (
    <ModuleSettingsDrawer title={`🎨 Farbgedächtnis · ${qPoints(q)} Pkt`} onClose={onClose}>
      <div className="jc-head">
        <div className="jc-kind">{JEO_COLOR_KIND[q.color?.kind] || 'Logo'}</div>
        <div className="jc-name">{name}</div>
        <div className="jc-sub">{shown
          ? 'Das haben alle eingestellt. Gleich kommt das Original.'
          : !guessing ? (iDone ? 'Deine Farbe steht. Schau zu, was die anderen einstellen.' : 'Du spielst hier nicht mit, kannst aber live zuschauen.')
          : 'Welche Farbe fehlt? Stell sie aus dem Gedächtnis ein. Alle spielen mit, das Team mit dem besten Schnitt bekommt die Punkte.'}</div>
      </div>
      {shown ? (
        shownSorted.length ? (
          <div className="jc-shown">
            {shownSorted.map(g => (
              <div key={g.u} className={`jc-shown-cell ${g.u === me.id ? 'me' : ''}`}>
                <JeoColorArt color={q.color} fill={g.hex} small />
                <div className="jc-shown-name">{usersById[g.u]?.emoji || '🍺'} {nm(g.u)}</div>
                {teams.length > 0 && teamOf(g.u) && <div className="jc-shown-team">{teamOf(g.u).name}</div>}
              </div>
            ))}
          </div>
        ) : <div className="ww-muted" style={{ fontSize: 13, textAlign: 'center', margin: '10px 0' }}>Keiner hat abgegeben.</div>
      ) : (
        guessing ? <JeoColorArt color={q.color} fill={hex} />
          : <JeoColorWatch q={q} qkey={qkey} players={players} done={done} me={me} mine={iDone ? mine : null} usersById={usersById} teams={teams} />
      )}
      {shown ? null : guessing ? (
        <>
          <JeoColorSliders value={val} onChange={setVal} />
          <button className="ww-big-cta green" disabled={busy} onClick={submit}>
            <Check size={20} /><span>Farbe abgeben</span>
          </button>
          <p className="ww-muted jc-note">Danach kannst du nichts mehr ändern, aber den anderen live zuschauen.</p>
          <p className="ww-muted jc-note">Night Shift oder True Tone verfälschen die Farben. Am besten kurz ausschalten.</p>
        </>
      ) : null}
      {err && <div className="gg-setup-problem" style={{ textAlign: 'center', fontSize: 13 }}>⚠️ {err}</div>}
      {!shown && (
        <div className="jc-progress">
          <span>{done.length} von {players.length} abgegeben</span>
          <div>{players.map(p => <span key={p.id} className={done.includes(p.id) ? 'on' : ''} title={p.displayName}>{p.emoji || '🍺'}</span>)}</div>
        </div>
      )}
      {admin && !shown && !guessing && done.length > 0 && missing.length > 0 && (
        <button className="gg-link jc-skip" disabled={busy} onClick={() => step('show')}>Ohne {missingNames} weitermachen</button>
      )}
      {admin && shown && (
        <button className="ww-big-cta green" disabled={busy} onClick={() => step('reveal')}>
          <Sparkles size={20} /><span>Auflösen</span>
        </button>
      )}
      {!admin && <p className="ww-muted jc-note">{shown ? 'Der Host löst gleich auf.' : 'Wenn alle abgegeben haben, sehen alle die Tipps.'}</p>}
    </ModuleSettingsDrawer>
  );
}
