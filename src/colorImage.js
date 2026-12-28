// Pixel work for the picture tiles of "Farbgedächtnis" (Jeopardy). Pure
// functions on RGBA arrays, no DOM.
//
// A picture is the original plus a mask (0–255 per pixel: the area whose
// colour is missing) and the target colour. Filling keeps the shading: every
// masked pixel takes the new colour, darkened or lightened by how much darker
// or lighter it was than the target colour.

export const hexToRgb = (hex) => [0, 2, 4].map(i => parseInt(String(hex).replace('#', '').slice(i, i + 2), 16) || 0);
export const rgbToHex = (rgb) => rgb.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase();
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// Fills the masked area. fill: [r,g,b], or null = grey hatch ("missing").
export function fillMasked(src, mask, w, h, targetHex, fill, out) {
  out.set(src);
  const t = Math.max(24, luma(...hexToRgb(targetHex)));
  const stripe = Math.max(6, Math.round(Math.max(w, h) / 45));
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const m = mask[i];
    if (!m) continue;
    const y = luma(src[p], src[p + 1], src[p + 2]);
    let r, g, b;
    let k = y / t; // < 1 shadow, > 1 highlight
    if (fill) { [r, g, b] = fill; }
    else {
      const x = i % w, yy = (i / w) | 0;
      r = g = b = ((x + yy) / stripe | 0) % 2 ? 150 : 95;
      k = Math.max(0.6, Math.min(1.25, k));
    }
    if (k <= 1) { r *= k; g *= k; b *= k; }
    else { const l = Math.min(1, (y - t) / (255 - t + 1)) * (fill ? 1 : 0.4); r += (255 - r) * l; g += (255 - g) * l; b += (255 - b) * l; }
    const a = m / 255;
    out[p] = src[p] + (r - src[p]) * a;
    out[p + 1] = src[p + 1] + (g - src[p + 1]) * a;
    out[p + 2] = src[p + 2] + (b - src[p + 2]) * a;
  }
  return out;
}

// Lab per pixel (Float32Array, 3 values each).
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function toLab(src) {
  const n = src.length / 4, lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = LIN[src[i * 4]], g = LIN[src[i * 4 + 1]], b = LIN[src[i * 4 + 2]];
    const x = fLab((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = fLab(r * 0.2126 + g * 0.7152 + b * 0.0722), z = fLab((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    lab[i * 3] = 116 * y - 16; lab[i * 3 + 1] = 500 * (x - y); lab[i * 3 + 2] = 200 * (y - z);
  }
  return lab;
}

// Adds the area around (x, y) that has a similar colour to `mask` (in place).
// Brightness counts less than hue, so shadows and folds come along.
// everywhere: every similar pixel of the picture, not just the connected ones.
export function selectSimilar(lab, w, h, x, y, tol, everywhere, mask) {
  let L = 0, A = 0, B = 0, n = 0; // seed = mean of a 3×3 patch
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const i = (py * w + px) * 3; L += lab[i]; A += lab[i + 1]; B += lab[i + 2]; n++;
  }
  L /= n; A /= n; B /= n;
  const t2 = (tol * Math.max(0.35, Math.min(1, L / 55))) ** 2; // dark colours are closer together
  const near = (i) => {
    const l = lab[i * 3], a = lab[i * 3 + 1], b = lab[i * 3 + 2], k = Math.min(1, l / Math.max(1, L)), dl = (l - L) * (l < L ? 0.8 : 0.5);
    // k: a shadow of the same colour is less colourful, too.
    const dc = Math.min((a - A) ** 2 + (b - B) ** 2, (a - A * k) ** 2 + (b - B * k) ** 2);
    return dl * dl + dc <= t2;
  };
  if (everywhere) { for (let i = 0; i < mask.length; i++) if (!mask[i] && near(i)) mask[i] = 255; return mask; }
  const seen = new Uint8Array(w * h), stack = [y * w + x];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop();
    mask[i] = 255;
    const cx = i % w;
    for (const j of [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= seen.length || seen[j]) continue;
      seen[j] = 1;
      if (near(j)) stack.push(j);
    }
  }
  return mask;
}

// Round brush, value 255 = add, 0 = erase (in place).
export function brush(mask, w, h, x, y, r, value) {
  for (let py = Math.max(0, Math.floor(y - r)); py <= Math.min(h - 1, y + r); py++) {
    for (let px = Math.max(0, Math.floor(x - r)); px <= Math.min(w - 1, x + r); px++) {
      if ((px - x) ** 2 + (py - y) ** 2 <= r * r) mask[py * w + px] = value;
    }
  }
}

function morph(mask, w, h, grow) { // 3×3 dilate / erode
  const out = new Uint8Array(mask.length), cmp = grow ? Math.max : Math.min;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = mask[y * w + x];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const px = x + dx, py = y + dy;
      if (px >= 0 && py >= 0 && px < w && py < h) v = cmp(v, mask[py * w + px]);
    }
    out[y * w + x] = v;
  }
  return out;
}

// Closes pinholes, covers the blended rim pixels and softens the edge.
export function finishMask(raw, w, h) {
  let m = morph(raw, w, h, true);
  m = morph(m, w, h, true);
  m = morph(m, w, h, false);
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const px = x + dx, py = y + dy;
      if (px >= 0 && py >= 0 && px < w && py < h) { s += m[py * w + px]; n++; }
    }
    out[y * w + x] = Math.max(raw[y * w + x], Math.round(s / n));
  }
  return out;
}

// The colour people remember: the most common shade of the area, vivid
// and lit shades weigh more than shadows. Returns { hex, share }.
export function dominantColor(src, lab, mask) {
  const S = 6, bins = new Map(), key = (l, a, b) => (l + 64) * 65536 + (a + 128) * 256 + b + 128;
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 128) continue;
    n++;
    const k = key(Math.round(lab[i * 3] / S), Math.round(lab[i * 3 + 1] / S), Math.round(lab[i * 3 + 2] / S));
    bins.set(k, (bins.get(k) || 0) + 1);
  }
  if (!n) return { hex: null, share: 0 };
  let best = null, top = -1;
  for (const k of bins.keys()) {
    const l = Math.floor(k / 65536) - 64, a = (Math.floor(k / 256) % 256) - 128, b = (k % 256) - 128;
    let sum = 0; // neighbours count too, so a soft gradient isn't split up
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) sum += bins.get(key(l + x, a + y, b + z)) || 0;
    const score = sum * (10 + Math.hypot(a, b) * S) ** 1.6 * (30 + l * S);
    if (score > top) { top = score; best = [l * S, a * S, b * S]; }
  }
  let r = 0, g = 0, b = 0, c = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 128) continue;
    if (Math.hypot(lab[i * 3] - best[0], lab[i * 3 + 1] - best[1], lab[i * 3 + 2] - best[2]) > 9) continue;
    r += src[i * 4]; g += src[i * 4 + 1]; b += src[i * 4 + 2]; c++;
  }
  return { hex: rgbToHex([r / c, g / c, b / c]), share: n / mask.length };
}

// Grey, black and white can't be guessed with the sliders in a fun way.
export function isColorful(hex) {
  const [r, g, b] = hexToRgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx >= 55 && (mx - mn) / mx >= 0.22;
}
