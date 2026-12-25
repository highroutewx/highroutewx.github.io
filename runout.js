// How far avalanches can run: from each slope steep enough to release, the snow is led down over the terrain, cell by cell, as in Flow-Py (D'Amboise and others, 2022; written anew here).
// It stops where the line from its start falls below the stopping angle, spreads out on open ground, stays together in gullies, and can run on over flat ground or a low rise with the height it has left.
const runout = (() => {
  const RAD = Math.PI / 180, STEEP = Math.tan(30 * RAD), CLIFF = Math.tan(62 * RAD);
  const TOP = 270, WHOLE = cell => .012 * (cell / 29.5) ** 2;   // how much it keeps together, and the most height (speed) it can have left, in meters: Parks Canada's settings for its maps of avalanche terrain. WHOLE: the share that still counts, by the size of the cells. At 29.5 m this marks the same ground on the mapped paths as Parks Canada's .003 at 15 m, in a sixth of the time
  const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1], FAR = DX.map((x, k) => Math.hypot(x, DY[k]));
  /** g: { h: Float32Array of heights in meters (NaN where not known), w, n: columns and rows, cell: meters }. need: the least energy height at each cell that still matters (see needs), or nothing. Gives { run(start, tan, visit) }: visit(cell, angle, full) for each cell reached, with the tangent of the steepest stopping angle that still gets there. room: how much wider than one cell the slab can be (see rooms): its snow can spread that much thinner. full: whether one cell's snow gets there too; if not, only large avalanches do, D4 or D5 */
  function flows(g, need) {
    const { h, w, n, cell } = g, whole = WHOLE(cell), size = w * n, seen = new Uint32Array(size), flux = new Float32Array(size), left = new Float32Array(size), long = new Float32Array(size), angle = new Float32Array(size), push = new Float32Array(size * 8), from = new Uint8Array(size), done = new Uint8Array(size), queue = new Int32Array(size), full = new Uint8Array(size), step = DX.map((x, k) => x + DY[k] * w), away = FAR.map(f => f * cell); let turn = 0;
    const share = new Float64Array(8), rest = new Float64Array(8);
    const open = i => { seen[i] = turn; flux[i] = left[i] = angle[i] = 0; long[i] = Infinity; from[i] = done[i] = full[i] = 0; push.fill(0, i * 8, i * 8 + 8) };
    function run(start, tan, visit, room = 1) {
      const least = whole / room; turn++; let head = 0, tail = 0; const h0 = h[start]; if (!(h0 === h0)) return; open(start); full[start] = 1; flux[start] = 1; long[start] = 0; angle[start] = Infinity; push.fill(1, start * 8, start * 8 + 8); queue[tail++] = start;
      while (head < tail) {
        const i = queue[head++], x = i % w, y = (i - x) / w; done[i] = 1; visit(i, angle[i], full[i]); if (x < 1 || y < 1 || x >= w - 1 || y >= n - 1) continue;
        let all = 0; for (let k = 0; k < 8; k++) {
          share[k] = 0; const p = push[i * 8 + k]; if (p <= 0 || from[i] >> k & 1) continue; const down = h[i] - h[i + step[k]], z = left[i] + down - away[k] * tan; if (!(z > 0)) continue;
          rest[k] = Math.min(z, TOP); const s = down / away[k], t = s + Math.sqrt(s * s + 1), t2 = t * t, t4 = t2 * t2; all += share[k] = p * t4 * t4;   // the tangent of half of (slope + 90 degrees), to the power of 8, as at Parks Canada
        }
        if (!all) continue; let lost = 0, kept = 0; for (let k = 0; k < 8; k++) if (share[k]) { share[k] = share[k] / all * flux[i]; if (share[k] < least) { lost += share[k]; share[k] = 0 } else kept++ }
        if (!kept) continue; lost /= kept;
        for (let k = 0; k < 8; k++) if (share[k]) {
          const j = i + step[k]; if (need && h[j] + rest[k] < need[j]) continue;   // it cannot get to the route from there any more
          if (seen[j] !== turn) { open(j); queue[tail++] = j } else if (done[j]) continue;
          if (full[i] && share[k] >= whole) full[j] = 1; flux[j] += share[k] + lost; if (rest[k] > left[j]) left[j] = rest[k]; from[j] |= 1 << (k + 4 & 7); const m = long[i] + away[k]; if (m < long[j]) long[j] = m;
          angle[j] = Math.max(angle[j], Math.min(angle[i], (h0 - h[j]) / m));
          const z = rest[k], at = j * 8; push[at + k] += z; push[at + (k + 1 & 7)] += .7071 * z; push[at + (k + 7 & 7)] += .7071 * z;
        }
      }
    }
    return { run };
  }
  /** Slopes that can release: for each cell the direction it faces in degrees, or -1 */
  function starts(g) {
    const { h, w, n, cell } = g, out = new Float32Array(w * n).fill(-1);
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, ex = (h[i + 1] - h[i - 1]) / 2 / cell, ey = (h[i + w] - h[i - w]) / 2 / cell, t = Math.hypot(ex, ey); if (t >= STEEP && t < CLIFF) out[i] = (Math.atan2(-ex, ey) / RAD + 360) % 360 }
    return out;
  }
  /** How much wider than one cell a large slab can be at each of the slopes that can release, 1 to 4: by the ground within 100 m that is as steep and faces about the same way */
  function rooms(g, faces) {
    const { w, n, cell } = g, r = Math.max(1, Math.round(90 / cell)), out = new Float32Array(w * n).fill(1), per = 7000 / cell / cell, all = []; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r + 1) all.push(b * w + a);
    for (let y = r; y < n - r; y++) for (let x = r; x < w - r; x++) { const i = y * w + x; if (faces[i] < 0) continue; let c = 0; for (const s of all) { const f = faces[i + s]; if (f >= 0 && Math.abs((f - faces[i] + 540) % 360 - 180) <= 45) c++ } out[i] = Math.max(1, Math.min(4, c / per)) }
    return out;
  }
  /** For each cell, the height that snow there has to have, with what its speed is worth, to get to one of some cells at a stopping angle: a cone up from each of them, in steps from cell to cell */
  function needs(g, cells, tan) {
    const { h, w, n, cell } = g, a = cell * tan, b = a * Math.SQRT2, out = new Float32Array(w * n).fill(Infinity); for (const i of cells) if (h[i] < out[i]) out[i] = h[i];
    const pass = (i, x, back) => { let v = out[i]; const s = back ? 1 : -1; if (x + s >= 0 && x + s < w) v = Math.min(v, out[i + s] + a); const r = i + s * w; if (r >= 0 && r < w * n) { v = Math.min(v, out[r] + a); if (x > 0) v = Math.min(v, out[r - 1] + b); if (x < w - 1) v = Math.min(v, out[r + 1] + b) } out[i] = v };
    for (let i = 0; i < w * n; i++) pass(i, i % w, false); for (let i = w * n - 1; i >= 0; i--) pass(i, i % w, true); return out;
  }

  // ---- By the size of the avalanche, 1 to 5 on the destructive scale of the forecasts: the stopping angle in degrees. Observed ones of size 3 fit 26 to 28 (Austria), Parks Canada maps with 24.
  // These are on the careful side of that, and were checked with over 950 paths mapped by Colorado, Utah and Washington: 24 degrees covers 81% of the ground at their low ends, 21 91%, 18 94%
  const ANGLES = [32, 28, 24, 21, 18], LONG = 3000, tans = ANGLES.map(a => Math.tan(a * RAD));
  /** The angle for a size, also between two of them */
  const angleOf = size => { const s = Math.max(1, Math.min(5, size)) - 1, k = Math.min(3, Math.floor(s)); return ANGLES[k] + (ANGLES[k + 1] - ANGLES[k]) * (s - k) };
  // The largest avalanche of a path covers all of its run-out, also where it is a small one: the mapped paths with little drop end at about the same angles as the big ones.
  // How large a path's can be comes from the area of all slopes that run out to a place: 5,600 m2 for size 2, ten times more for each size above. That fits the few sizes that Washington lists for its paths: 2, 2.5 and 3 come out as 2.1, 2.8 and 3.0
  const USUAL = Math.tan(21 * RAD), mostOf = area => Math.max(1.5, Math.min(5, Math.log10(Math.max(area, 1)) - 1.75));
  /** The angle for a size on a path whose largest is most: from the usual one, a size below the largest, evenly to the end of the run-out, which is at 21 degrees or, for the largest paths, 18 */
  const angleOn = (size, most) => { const end = 21 - 3 * Math.max(0, Math.min(1, (most - 3) / 1.5)), from = angleOf(most - 1); return size <= most - 1 ? angleOf(size) : size >= most ? end : from + (end - from) * (size - most + 1) };
  /** The smallest size, in halves, that gets as far as a tangent. Beyond the usual end of a path the size is as on a large one, up to 5: the forecast's red does not go there, but the possible does */
  const HALVES = Array.from({ length: 9 }, (_, i) => 1 + i / 2), sizeFor = (t, most = 9) => { const a = Math.atan(t) / RAD + 1e-4; for (const s of HALVES) if (a >= Math.min(angleOf(s), angleOn(s, most))) return s; return 5 };
  /** The slopes whose avalanches could run to each sample of a route. get(x, y): height at a cell of the terrain data or null; spots: the samples in cells; cell(i): meters in one there; wooded(x, y); snow(i, x, y): depth in inches near a sample, or null.
      Gives for each sample [{ aspect, h, wooded, snow, size, on: false }]: size is the smallest that gets there. pause: called now and then, so that the page can do other things */
  async function reach({ get, spots, cell, wooded = () => false, snow = () => null, pause = () => { } }) {
    const out = spots.map(() => new Map()); let rested = Date.now();
    for (let a = 0; a < spots.length;) {   // by stretches of the route that fit a square of about 3 km, with 3 km around it
      const size = cell(a), wide = 3000 / size, edge = Math.ceil(LONG / size) + 2; let b = a, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (; b < spots.length; b++) { const [x, y] = spots[b], p = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]; if (b > a && (p[2] - p[0] > wide || p[3] - p[1] > wide)) break; [x0, y0, x1, y1] = p }
      const X = Math.round(x0) - edge, Y = Math.round(y0) - edge, w = Math.round(x1) + edge - X + 1, n = Math.round(y1) + edge - Y + 1, h = new Float32Array(w * n); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < w; x++, i++) h[i] = get(X + x, Y + y) ?? NaN;
      const g = { h, w, n, cell: size }, near = new Map(); for (let k = a; k < b; k++) { const i = (Math.round(spots[k][1]) - Y) * w + Math.round(spots[k][0]) - X; for (const j of [i, i - 1, i + 1, i - w, i + w]) near.has(j) ? near.get(j).push(k) : near.set(j, [k]) }
      const need = needs(g, near.keys(), tans[4]), faces = starts(g), room = rooms(g, faces), flow = flows(g, need), many = new Uint32Array(b - a), runs = [], mark = new Uint8Array(w * n); for (const i of near.keys()) mark[i] = 1;
      for (let i = 0; i < w * n; i++) {
        if (faces[i] < 0 || h[i] < need[i]) continue;
        const found = new Map(); flow.run(i, tans[4], (j, t, f) => { if (mark[j] && j !== i) for (const k of near.get(j)) { const had = found.get(k) ?? [0, 0]; if (f && t > had[0]) had[0] = t; if (t > had[1]) had[1] = t; found.set(k, had) } }, room[i]);   // the best angle with the snow of one cell, and with that of a large slab
        if (found.size) { runs.push([i, Uint32Array.from(found.keys()), Float32Array.from([...found.values()].flat())]); for (const [k, [t]] of found) if (t) many[k - a]++ }
        if (Date.now() - rested > 40) { await pause(); rested = Date.now() }
      }
      for (const [i, ks, ts] of runs) {   // the path of a slope is as large as at the middle one of the places it runs out to, so that it stays the same all the way down
        const x = X + i % w, y = Y + (i / w | 0), aspect = Math.round(faces[i] / 45) % 8, wood = wooded(x, y); const at = Array.from(ks).filter((_, q) => ts[2 * q] >= USUAL).map(k => many[k - a]).sort((p, q) => p - q), all = at.length ? at[at.length >> 1] : Infinity; const most = mostOf(all * size * size);
        ks.forEach((k, q) => {
          const s = Math.min(ts[2 * q] ? sizeFor(ts[2 * q], most) : 5, Math.max(4, sizeFor(ts[2 * q + 1], most))), key = `${aspect}/${Math.round(h[i] / 60)}/${s}`, deep = snow(k, x, y), had = out[k].get(key); if (!had) { out[k].set(key, { aspect, h: h[i], wooded: wood, snow: deep, size: s, on: false }); return }
          if (!wood) had.wooded = false; had.snow = had.snow === null || deep === null ? null : Math.max(had.snow, deep);
        });
        if (Date.now() - rested > 40) { await pause(); rested = Date.now() }
      }
      a = b;
    }
    return out.map(m => [...m.values()]);
  }
  return { flows, starts, rooms, needs, reach, angleOf, angleOn, mostOf, sizeFor, LONG };
})();
