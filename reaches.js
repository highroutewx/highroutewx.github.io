// How far avalanches run, for the whole map: at each place the smallest one, D1 to D5, from any slope around that gets there. The model of runout.js from every steep cell of a map square at zoom 12.
// The same file is the page's, for the pictures, and that of the helpers beside it, for the work. Node can test it
"use strict";
if (typeof document === "undefined" && typeof importScripts === "function") importScripts("runout.js");
globalThis.reaches = (() => {
  const Z = 12, SIDE = 256, RIM = 3, RAD = Math.PI / 180, LEAST = Math.tan(18 * RAD), USUAL = Math.tan(21 * RAD), NONE = 255;
  const COLORS = [[110, 8, 40], [196, 30, 46], [240, 98, 40], [252, 172, 52], [255, 240, 130]], cellAt = y => 40075016.7 / 2 ** Z / SIDE * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** Z)))), marginAt = y => Math.ceil(runout.LONG / cellAt(y)) + RIM + 2;
  // By the largest avalanche of a path (1.5 to 5) and the angle (18 to 32 degrees): the smallest whole size that gets there
  const MOSTS = 71, ANGLES = 141, KEEP = 32e6; let table = null;   // KEEP: a little under a power of two, as the lists double
  const sizes = () => table ??= Uint8Array.from({ length: MOSTS * ANGLES }, (_, i) => { const most = 1.5 + Math.floor(i / ANGLES) * .05, angle = 18 + i % ANGLES * .1 + 1e-6; for (let s = 1; s < 5; s++) if (angle >= Math.min(runout.angleOf(s), runout.angleOn(s, most))) return s; return 5 });
  /** g: { h, w, n, cell } as in runout.js, with margin cells around the square. Gives a size for each cell of the square and RIM more around it, NONE where nothing gets.
   * keep: how many cells of paths are held at once, 5 bytes each. Around Denali they would be gigabytes: a path beyond that is run a second time */
  function work(g, margin, keep = KEEP) {
    const { h, w, n, cell } = g, faces = runout.starts(g), flow = runout.flows(g), room = runout.rooms(g, faces), THIN = 1 << 30, many = new Uint32Array(w * n), best = new Uint8Array(w * n).fill(NONE), by = sizes(), ends = [], again = [];
    let at = new Int32Array(1 << 20), angle = new Uint8Array(1 << 20), c = 0;   // paths, one after the other. angle: tenths of a degree above 18; 255 for the slope itself
    const more = () => { const a = new Int32Array(at.length * 2), b = new Uint8Array(at.length * 2); a.set(at); b.set(angle); at = a; angle = b }, put = (j, t, f) => { if (c === at.length) more(); at[c] = f ? j : j | THIN; angle[c++] = t === Infinity ? 255 : Math.max(0, Math.min(ANGLES - 1, Math.floor((Math.atan(t) / RAD - 18) * 10 + 1e-6))) };
    for (let i = 0; i < w * n; i++) if (faces[i] >= 0) if (c < keep) { flow.run(i, LEAST, (j, t, f) => { if (f) many[j]++; put(j, t, f) }, room[i]); ends.push(c) } else { flow.run(i, LEAST, (j, t, f) => { if (f) many[j]++ }, room[i]); again.push(i) }
    const size = (from, to) => {
      // How large the path can get: by the slopes that come together in the lowest quarter of its usual run-out, as on the mapped paths
      const top = h[at[from]]; let low = Infinity; for (let k = from; k < to; k++) if (angle[k] >= 30 && at[k] < THIN && h[at[k]] < low) low = h[at[k]];
      const line = low + (top - low) / 4, there = []; for (let k = from; k < to; k++) if (angle[k] >= 30 && at[k] < THIN && h[at[k]] <= line) there.push(many[at[k]]); there.sort((a, b) => a - b);
      const most = there.length ? runout.mostOf(there[there.length >> 1] * cell * cell) : 5, row = Math.round((most - 1.5) / .05) * ANGLES;
      for (let k = from; k < to; k++) { const j = at[k] & THIN - 1, s = Math.max(at[k] < THIN ? 1 : 4, angle[k] === 255 ? 1 : by[row + angle[k]]); if (s < best[j]) best[j] = s }
    };
    let from = 0; for (const to of ends) { size(from, to); from = to } for (const i of again) { c = 0; flow.run(i, LEAST, put, room[i]); size(0, c) }
    const W = SIDE + 2 * RIM, out = new Uint8Array(W * W), off = margin - RIM; for (let y = 0; y < W; y++) out.set(best.subarray((y + off) * w + off, (y + off) * w + off + W), y * W); return out;
  }
  /** The sizes from work() with softer edges: for each of D1 to D5 how much of a cell and those around it is reached, 0 to 255 */
  function soften(got) {
    const W = SIDE + 2 * RIM, n = W * W, out = new Uint8Array(5 * n), one = new Float32Array(n), two = new Float32Array(n), side = .1662, mid = 1 - 2 * side;
    for (let k = 1; k <= 5; k++) { for (let i = 0; i < n; i++) one[i] = got[i] <= k ? 255 : 0; for (let i = 0; i < n; i++) two[i] = one[i] * mid + ((one[i - 1] ?? 0) + (one[i + 1] ?? 0)) * side; for (let i = 0; i < n; i++) out[(k - 1) * n + i] = Math.round(two[i] * mid + ((two[i - W] ?? 0) + (two[i + W] ?? 0)) * side) } return out;
  }
  /** The heights that a square needs, from load(z, x, y): a square's 65536. Fails if one is missing, as the run-out would then look shorter than it is */
  async function ground(x, y, load) {
    const m = marginAt(y + .5), w = SIDE + 2 * m, all = 2 ** Z, h = new Float32Array(w * w), around = [-1, 0, 1]; if (m > SIDE) throw Error("too far north");
    await Promise.all(around.flatMap(b => around.map(async a => { if (y + b < 0 || y + b >= all) return; const got = await load(Z, ((x + a) % all + all) % all, y + b), x0 = Math.max(0, m + a * SIDE), x1 = Math.min(w, m + (a + 1) * SIDE), y0 = Math.max(0, m + b * SIDE), y1 = Math.min(w, m + (b + 1) * SIDE); for (let j = y0; j < y1; j++) { const r = (j - m - b * SIDE) * SIDE - m - a * SIDE; h.set(got.subarray(r + x0, r + x1), j * w + x0) } })));
    return { h, w, n: w, cell: cellAt(y + .5), margin: m };
  }
  /** The picture of a map square of zoom 12 or closer, px wide: RGBA. got: from soften() for the zoom 12 square that it lies in. Each size on its own, so that an edge between far apart ones does not take on the sizes in between */
  function picture(got, z, x, y, px, clear = 165) {
    const f = 2 ** (z - Z), W = SIDE + 2 * RIM, n = W * W, X = (x % f) / f * SIDE + RIM - .5, Y = (y % f) / f * SIDE + RIM - .5, step = SIDE / f / px, out = new Uint8ClampedArray(px * px * 4);
    for (let j = 0; j < px; j++) { const v = Y + (j + .5) * step, q = Math.floor(v), t = v - q; for (let i = 0; i < px; i++) {
      const u = X + (i + .5) * step, p = Math.floor(u), s = u - p, o = q * W + p, at = o + 4 * n; if (!(got[at] | got[at + 1] | got[at + W] | got[at + W + 1])) continue;
      const A = (1 - s) * (1 - t), B = s * (1 - t), C = (1 - s) * t, D = s * t; let k = 1; for (; k < 6; k++) { const m = (k - 1) * n + o; if (got[m] * A + got[m + 1] * B + got[m + W] * C + got[m + W + 1] * D >= 127.5) break } if (k > 5) continue;
      const e = (j * px + i) * 4, [r, g, l] = COLORS[k - 1]; out[e] = r; out[e + 1] = g; out[e + 2] = l; out[e + 3] = clear } }
    return out;
  }
  return { Z, SIDE, RIM, NONE, COLORS, cellAt, marginAt, work, soften, ground, picture };
})();
if (typeof document === "undefined" && typeof importScripts === "function") onmessage = ({ data: { id, g, margin } }) => { try { const out = reaches.soften(reaches.work(g, margin)); postMessage({ id, out }, [out.buffer]) } catch (e) { postMessage({ id, error: String(e.message ?? e) }) } };
