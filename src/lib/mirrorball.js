// The mirror ball: tiles on a sphere (radius 100, centre 0/0), coloured by the
// light they catch. Used by the app and for the icon files in public/.
const LIGHTS = [
  { at: [-0.5, -0.62, 0.6], rgb: [255, 246, 232], power: 9, gain: 1.15 },
  { at: [0.78, -0.18, 0.6], rgb: [255, 77, 134], power: 5, gain: 1.05 },
  { at: [-0.72, 0.5, 0.48], rgb: [255, 184, 74], power: 6, gain: 0.95 },
  { at: [0.32, 0.8, 0.5], rgb: [94, 214, 205], power: 7, gain: 0.8 },
];
const BASE = [138, 122, 128];

export function mirrorBallTiles(rows = 11) {
  const tiles = [];
  const step = Math.PI / rows;
  const point = (lat, lon) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  for (let r = 0; r < rows; r++) {
    const lat = -Math.PI / 2 + r * step;
    const mid = lat + step / 2;
    const cols = Math.max(3, Math.round((2 * Math.PI * Math.cos(mid)) / step));
    for (let c = 0; c < cols; c++) {
      const lon = -Math.PI + ((c + (r % 2 ? 0.5 : 0)) * 2 * Math.PI) / cols;
      const width = (2 * Math.PI) / cols;
      const centre = point(mid, lon + width / 2);
      if (centre[2] < 0.05) continue; // back of the ball
      const g = 0.07; // joint between the tiles
      const corners = [[g, g], [g, 1 - g], [1 - g, 1 - g], [1 - g, g]]
        .map(([a, b]) => point(lat + a * step, lon + b * width));
      // Every tile sits a little crooked, that makes it sparkle.
      const wobble = Math.sin(r * 12.9898 + c * 78.233) * 43758.5453;
      const jitter = wobble - Math.floor(wobble);
      const shade = 0.55 + 0.45 * centre[2];
      const rgb = BASE.map(v => v * shade * (0.75 + jitter * 0.7));
      for (const l of LIGHTS) {
        const len = Math.hypot(...l.at);
        const hit = Math.max(0, (centre[0] * l.at[0] + centre[1] * l.at[1] + centre[2] * l.at[2]) / len);
        const amount = Math.pow(hit, l.power) * l.gain * (0.45 + jitter * 0.75);
        l.rgb.forEach((v, i) => { rgb[i] += v * amount; });
      }
      tiles.push({
        d: 'M' + corners.map(p => `${(p[0] * 100).toFixed(1)} ${(p[1] * 100).toFixed(1)}`).join('L') + 'Z',
        fill: '#' + rgb.map(v => Math.round(Math.min(255, v)).toString(16).padStart(2, '0')).join(''),
        spark: jitter > 0.72,
      });
    }
  }
  return tiles;
}
