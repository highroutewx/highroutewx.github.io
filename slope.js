// Slope angles in colors, from the Terrain Tiles' heights. No page parts here, so that Node can test it
globalThis.slope = (() => {
  // From how many degrees on: red, green, blue. Nearly CalTopo's colors
  const LEVELS = [[27, 250, 240, 120], [30, 250, 205, 50], [32, 245, 140, 40], [35, 228, 48, 48], [46, 150, 70, 200], [51, 60, 90, 220], [60, 25, 25, 30]], SIDE = 256, AROUND = 40075016.7;
  const names = LEVELS.map(([from], i) => LEVELS[i + 1] ? `${from}–${LEVELS[i + 1][0] - 1}°` : `${from}° and steeper`);
  const level = d => { let i = LEVELS.length - 1; while (i >= 0 && d < LEVELS[i][0]) i--; return i };   // -1: gentler
  /** Meters between two heights of a square of the terrain data */
  const apart = (z, y) => AROUND / 2 ** z / SIDE * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))));
  /** Degrees at w by h places from (x0, y0) on, by the eight heights around each (Horn). at(x, y): meters above the sea; m: meters between two */
  function angles(at, x0, y0, w, h, m) {
    const H = new Float32Array((w + 2) * (h + 2)), W = w + 2, out = new Float32Array(w * h); for (let j = 0; j < h + 2; j++) for (let i = 0; i < W; i++) H[j * W + i] = at(x0 + i - 1, y0 + j - 1);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * W + i, b = a + W, c = b + W; out[j * w + i] = Math.atan(Math.hypot(H[a + 2] + 2 * H[b + 2] + H[c + 2] - H[a] - 2 * H[b] - H[c], H[c] + 2 * H[c + 1] + H[c + 2] - H[a] - 2 * H[a + 1] - H[a + 2]) / (8 * m)) * 180 / Math.PI }
    return out;
  }
  /** The picture of a map square, px wide: RGBA. from: the zoom of the terrain data; load(z, x, y) gives a square's 65536 heights */
  async function picture(z, x, y, px, from, load, clear = 140) {
    const f = 2 ** (z - from), X = x / f * SIDE, Y = y / f * SIDE, wide = SIDE / f, n = Math.ceil(wide) + 3, x0 = Math.floor(X) - 1, y0 = Math.floor(Y) - 1, all = 2 ** from, squares = new Map();
    const a = v => Math.floor(v / SIDE), jobs = []; for (let j = a(y0 - 1); j <= a(y0 + n); j++) for (let i = a(x0 - 1); i <= a(x0 + n); i++) if (j >= 0 && j < all) jobs.push(load(from, (i % all + all) % all, j).then(h => squares.set(i + "," + j, h))); await Promise.all(jobs);
    let k = null, now = null; const at = (i, j) => { const u = a(i), v = Math.max(0, Math.min(all - 1, a(j))), q = u + "," + v; if (q !== k) { k = q; now = squares.get(q) } return now[(j - v * SIDE) * SIDE + i - u * SIDE] };
    const g = angles(at, x0, y0, n, n, apart(from, (y + .5) / f)), out = new Uint8ClampedArray(px * px * 4), step = wide / px;
    for (let j = 0; j < px; j++) { const v = Y + (j + .5) * step - .5 - y0, q = Math.floor(v), t = v - q; for (let i = 0; i < px; i++) { const u = X + (i + .5) * step - .5 - x0, p = Math.floor(u), s = u - p, o = q * n + p, l = level((g[o] * (1 - s) + g[o + 1] * s) * (1 - t) + (g[o + n] * (1 - s) + g[o + n + 1] * s) * t); if (l >= 0) { const c = LEVELS[l], k = (j * px + i) * 4; out[k] = c[1]; out[k + 1] = c[2]; out[k + 2] = c[3]; out[k + 3] = clear } } }
    return out;
  }
  return { LEVELS, names, level, apart, angles, picture };
})();
