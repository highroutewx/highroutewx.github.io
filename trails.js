// Snapping to roads and trails, worked out on the device from OpenFreeMap's vector tiles (OpenStreetMap data). Nothing here touches the page
globalThis.trails = (() => {
  const Z = 14, SIDE = 4096, WORLD = SIDE * 2 ** Z, KEY = 2 ** 26, EARTH = 40075016.686;   // places are whole units of a tile's grid: about half a meter
  const unit = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * WORLD, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD] };
  const place = ([x, y]) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) * 180 / Math.PI, x / WORLD * 360 - 180];
  const scale = y => EARTH / WORLD / Math.cosh(Math.PI * (1 - 2 * y / WORLD));   // meters in a unit there

  // ---- The roads and trails of one tile: [{ kind, slow, level, points: [x, y, …] }], cut at the tile's edge
  const SLOW = { path: 1, track: 1, pedestrian: 1, service: 1.1, minor: 1.1, tertiary: 1.2, secondary: 1.4, primary: 1.7, trunk: 3, busway: 3 };   // how much longer a walker would go to avoid it
  function read(buffer, tx, ty, streams, all, named, areas) {   // areas: "water" or "water_name", to read lakes and wide rivers or their names instead, [{ kind, name, rings: [[x, y, …], …] }].   // named: the names of trails and tracks instead, [{ name, points }]. all: also what nobody may walk on, such as motorways, to draw it. streams: the zoom of the tile, to read its rivers and streams instead: [[x, y, …], …]
    const layer = areas ?? (streams ? "waterway" : named ? "transportation_name" : "transportation"), times = streams ? 2 ** (Z - streams) : 1;
    const b = new Uint8Array(buffer), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), words = new TextDecoder(); let p = 0;
    const int = () => { let v = 0, m = 1, c; do { c = b[p++]; v += (c & 127) * m; m *= 128 } while (c > 127); return v };
    const fields = (end, take) => { while (p < end) { const t = int(), kind = t & 7, n = t >>> 3; if (kind === 2) { const stop = int() + p; take(n, stop); p = stop } else if (kind === 0) take(n, null, int()); else { const at = p; p += kind === 5 ? 4 : 8; take(n, null, null, at) } } };
    const text = end => words.decode(b.subarray(p, end)), list = end => { const a = []; while (p < end) a.push(int()); return a }, out = [];
    fields(b.length, (n, end) => {
      if (n !== 3) return; const start = p; let name = ""; fields(end, (k, e) => { if (k === 1) name = text(e) }); if (name !== layer) return;
      p = start; const names = [], values = [], found = []; let extent = SIDE;
      fields(end, (k, e, v) => {
        if (k === 3) names.push(text(e)); else if (k === 5) extent = v;
        else if (k === 4) { let value = null; fields(e, (q, s, i, at) => { value = s ? text(s) : at !== undefined ? (q === 2 ? dv.getFloat32(at, true) : dv.getFloat64(at, true)) : q === 6 ? (i % 2 ? -(i + 1) / 2 : i / 2) : i }); values.push(value) }
        else if (k === 2) { const f = { tags: [], shape: [], type: 0 }; fields(e, (q, s, i) => { if (q === 2) f.tags = list(s); else if (q === 4) f.shape = list(s); else if (q === 3) f.type = i }); found.push(f) }
      });
      for (const f of found) {
        if (f.type !== 2 && !areas) continue; const tag = {}; for (let i = 0; i < f.tags.length; i += 2) tag[names[f.tags[i]]] = values[f.tags[i + 1]];
        if (areas && (tag.intermittent === 1 || tag.brunnel === "tunnel" || /pool|dock/.test(tag.class))) continue; if (named && !/^(path|track)$/.test(tag.class)) continue; let slow = streams || areas ? tag.brunnel === "tunnel" ? 0 : 1 : SLOW[tag.class] ?? (all && tag.class === "motorway" ? 9 : 0); if (!slow || tag.foot === "no" && !all) continue; if (tag.access === "no" && !/yes|designated|permissive/.test(tag.foot ?? "")) slow *= 4;
        const level = tag.brunnel === "bridge" ? 1 : tag.brunnel === "tunnel" ? -1 : 0, m = SIDE / extent * times, rings = []; let x = 0, y = 0, line = null; if (areas) out.push({ kind: tag.class, name: tag["name:en"] ?? tag.name ?? "", rings });
        const close = () => { if (areas) { if (line) rings.push(line) } else if (streams) { if (line?.length > 2) out.push(Object.assign(line, { name: tag["name:en"] ?? tag.name ?? "", river: tag.class === "river" })) } else if (line?.length > 2) for (const points of cut(line, tx * SIDE, ty * SIDE)) out.push(named ? { name: tag["name:en"] ?? tag.name ?? "", points } : { kind: tag.subclass || tag.class, slow, level, points, ...(tag.brunnel === "ford" && { ford: true }) }) };
        for (let i = 0; i < f.shape.length;) { const op = f.shape[i] & 7, count = f.shape[i++] >>> 3; for (let c = 0; c < count && op < 3; c++) { const a = f.shape[i++], d = f.shape[i++]; x += (a >>> 1) ^ -(a & 1); y += (d >>> 1) ^ -(d & 1); if (op === 1) { close(); line = [] } line.push(Math.round(tx * SIDE * times + x * m), Math.round(ty * SIDE * times + y * m)) } } close();
      }
    });
    return out;
  }
  /** A line cut where its name changes: [{ name, points }], "" where none of names (read, named) lies along it. */
  function called({ points: q }, names, near = 10) {
    const out = [];
    for (let i = 0; i + 3 < q.length; i += 2) {
      const x = (q[i] + q[i + 2]) / 2, y = (q[i + 1] + q[i + 3]) / 2; let best = near, name = "";
      for (const { name: called, points: p } of names) for (let j = 0; j + 3 < p.length; j += 2) { const dx = p[j + 2] - p[j], dy = p[j + 3] - p[j + 1], t = Math.max(0, Math.min(1, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - p[j] - t * dx, y - p[j + 1] - t * dy); if (d < best) { best = d; name = called } }
      if (out.at(-1)?.name === name) out.at(-1).points.push(q[i + 2], q[i + 3]); else out.push({ name, points: [q[i], q[i + 1], q[i + 2], q[i + 3]] });
    }
    return out;
  }
  function cut(q, x0, y0) {   // tiles overlap a little: each keeps only what is inside its own square
    const out = []; let line = [];
    for (let i = 0; i + 3 < q.length; i += 2) {
      const [ax, ay, bx, by] = [q[i], q[i + 1], q[i + 2], q[i + 3]], dx = bx - ax, dy = by - ay; let a = 0, b = 1, ok = true;
      for (const [d, lo] of [[-dx, ax - x0], [dx, x0 + SIDE - ax], [-dy, ay - y0], [dy, y0 + SIDE - ay]]) { if (d === 0) { if (lo < 0) ok = false } else if (d < 0) a = Math.max(a, lo / d); else b = Math.min(b, lo / d) }
      if (!ok || a >= b) { if (line.length > 2) out.push(line); line = []; continue }
      const at = t => [Math.round(ax + t * dx), Math.round(ay + t * dy)], s = at(a), e = at(b); if (!line.length || a > 0) { if (line.length > 2) out.push(line); line = [...s] } if (e[0] !== line.at(-2) || e[1] !== line.at(-1)) line.push(...e); if (b < 1) { if (line.length > 2) out.push(line); line = [] }
    }
    if (line.length > 2) out.push(line); return out;
  }

  // ---- The network of several tiles. The tiles' lines are slightly simplified, so a side trail may end next to a line instead of on it: such ends are joined, and so are lines that cross at the same level
  const NEAR = 7, CELL = 128, key = (x, y) => x * KEY + y, spot = k => [Math.floor(k / KEY), k % KEY];
  function onto(px, py, s) { const dx = s.bx - s.ax, dy = s.by - s.ay, t = Math.min(1, Math.max(0, ((px - s.ax) * dx + (py - s.ay) * dy) / (dx * dx + dy * dy || 1))), x = s.ax + t * dx, y = s.ay + t * dy; return { x, y, t, far: Math.hypot(px - x, py - y) } }
  function network(lines) {
    const segments = [], cells = new Map(), next = new Map();
    lines.forEach((l, line) => { const q = l.points; for (let i = 0; i + 3 < q.length; i += 2) segments.push({ ax: q[i], ay: q[i + 1], bx: q[i + 2], by: q[i + 3], line, slow: l.slow, level: l.level, kind: l.kind, cuts: [] }) });
    const each = (x0, y0, x1, y1, f) => { for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) f(key(x, y)) };
    for (const s of segments) each(Math.min(s.ax, s.bx), Math.min(s.ay, s.by), Math.max(s.ax, s.bx), Math.max(s.ay, s.by), k => { const c = cells.get(k); c ? c.push(s) : cells.set(k, [s]) });
    const around = (x, y, r) => { const got = new Set(); each(x - r, y - r, x + r, y + r, k => cells.get(k)?.forEach(s => got.add(s))); return got };
    const edge = (a, b, slow) => { if (a === b) return; const [ax, ay] = spot(a), [bx, by] = spot(b), cost = Math.hypot(ax - bx, ay - by) * scale(ay) * slow; for (const [f, t] of [[a, b], [b, a]]) { const n = next.get(f); n ? n.push([t, cost]) : next.set(f, [[t, cost]]) } };
    lines.forEach((l, line) => { const q = l.points; for (const i of [0, q.length - 2]) for (const s of around(q[i], q[i + 1], NEAR)) { if (s.line === line) continue; const o = onto(q[i], q[i + 1], s); if (o.far > NEAR) continue; const x = Math.round(o.x), y = Math.round(o.y); s.cuts.push([o.t, key(x, y)]); edge(key(q[i], q[i + 1]), key(x, y), 1) } });
    for (const c of cells.values()) for (let i = 0; i < c.length; i++) for (let j = 0; j < i; j++) {
      const s = c[i], o = c[j]; if (s.line === o.line || s.level !== o.level) continue;
      const rx = s.bx - s.ax, ry = s.by - s.ay, qx = o.bx - o.ax, qy = o.by - o.ay, d = rx * qy - ry * qx; if (!d) continue;
      const t = ((o.ax - s.ax) * qy - (o.ay - s.ay) * qx) / d, w = ((o.ax - s.ax) * ry - (o.ay - s.ay) * rx) / d; if (t <= 0 || t >= 1 || w <= 0 || w >= 1) continue;
      const k = key(Math.round(s.ax + t * rx), Math.round(s.ay + t * ry)); s.cuts.push([t, k]); o.cuts.push([w, k]);
    }
    for (const s of segments) { let from = key(s.ax, s.ay); for (const [, k] of s.cuts.sort((a, b) => a[0] - b[0])) { edge(from, k, s.slow); from = k } edge(from, key(s.bx, s.by), s.slow) }
    const nearest = ([x, y], reach) => { let best = null; const r = reach / scale(y); for (const s of around(x, y, r)) { const o = onto(x, y, s); if (o.far <= r && (!best || o.far < best.far)) best = { ...o, s } } return best && { at: [best.x, best.y], s: best.s, t: best.t, meters: best.far * scale(y) } };
    return { next, nearest };
  }
  // The shortest way between two places on the network, as nearest() gives them; null if they are not connected
  function way(net, a, b) {
    const ends = q => { const list = [[0, key(q.s.ax, q.s.ay)], ...q.s.cuts, [1, key(q.s.bx, q.s.by)]], i = Math.max(1, list.findIndex(c => c[0] >= q.t)); return [list[i - 1], list[i]].map(([t, k]) => { const [x, y] = spot(k); return [k, Math.hypot(q.at[0] - x, q.at[1] - y) * scale(y) * q.s.slow, t] }) };
    const A = ends(a), B = new Map(ends(b).map(([k, c]) => [k, c])), cost = new Map(), from = new Map(), heap = [], [gx, gy] = b.at, m = Math.min(scale(a.at[1]), scale(gy)) * .97, guess = k => { const [x, y] = spot(k); return Math.hypot(x - gx, y - gy) * m };
    const push = (f, k) => { let i = heap.push([f, k]) - 1; while (i) { const u = i - 1 >> 1; if (heap[u][0] <= heap[i][0]) break; [heap[u], heap[i]] = [heap[i], heap[u]]; i = u } }, pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c } } return top };
    let best = Infinity, last = null; if (a.s === b.s) { const direct = Math.hypot(a.at[0] - gx, a.at[1] - gy) * scale(gy) * a.s.slow; best = direct }   // both on one straight piece
    for (const [k, c] of A) if (c < (cost.get(k) ?? Infinity)) { cost.set(k, c); from.set(k, null); push(c + guess(k), k) }
    const done = new Set(); while (heap.length) { const [f, k] = pop(); if (f >= best) break; if (done.has(k)) continue; done.add(k); const c = cost.get(k); if (B.has(k) && c + B.get(k) < best) { best = c + B.get(k); last = k } for (const [n, w] of net.next.get(k) ?? []) if (c + w < (cost.get(n) ?? Infinity)) { cost.set(n, c + w); from.set(n, k); push(c + w + guess(n), n) } }
    if (best === Infinity) return null; const points = [b.at]; for (let k = last; k !== null; k = from.get(k)) points.push(spot(k)); points.push(a.at); return { cost: best, points: points.reverse() };
  }

  // ---- Which tiles a leg needs: those that a way of a given length between its ends could touch
  function around(a, b, meters) {
    const s = scale((a[1] + b[1]) / 2), straight = Math.hypot(a[0] - b[0], a[1] - b[1]), sum = Math.max(meters / s, straight + 1), pad = (sum - straight) / 2 + 1, out = [], half = SIDE * Math.SQRT1_2;
    for (let x = Math.floor((Math.min(a[0], b[0]) - pad) / SIDE); x <= Math.floor((Math.max(a[0], b[0]) + pad) / SIDE); x++) for (let y = Math.floor((Math.min(a[1], b[1]) - pad) / SIDE); y <= Math.floor((Math.max(a[1], b[1]) + pad) / SIDE); y++) { const cx = (x + .5) * SIDE, cy = (y + .5) * SIDE; if (Math.hypot(cx - a[0], cy - a[1]) + Math.hypot(cx - b[0], cy - b[1]) <= sum + 2 * half) out.push([x, y]) }
    return out;
  }
  const length = points => points.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) * scale(p[1]) : 0, 0);
  /** A leg along roads and trails. from, to: [lat, lon]; load(x, y): the lines of that tile (read); reach: how far, in meters, a road or trail may be, or one for each end.
   *  Gives { points: [[lat, lon], …], meters } or { why: "far" | "none" | "apart", start, end }: too long to search, an end that is off the trails, or not connected; start and end: those places on their trails, where they have one */
  async function leg(from, to, load, reach = 150, most = 160) {
    const [ra, rb] = [].concat(reach, reach), a = unit(...from), b = unit(...to), straight = length([a, b]); let wide = Math.max(straight * 1.35, straight + 1500), got = null;
    const [start, end] = await Promise.all([[a, ra], [b, rb]].map(async ([q, r]) => { const near = network((await Promise.all(around(q, q, 2 * r).map(([x, y]) => load(x, y)))).flat()).nearest(q, r); return near && place(near.at) })), ends = { start, end }; if (!start || !end) return { why: "none", ...ends };
    for (let go = 0; go < 4; go++) {
      const tiles = around(a, b, wide); if (tiles.length > most) return got ?? { why: go ? "apart" : "far", ...ends };
      const net = network((await Promise.all(tiles.map(([x, y]) => load(x, y)))).flat()), p = net.nearest(a, ra), q = net.nearest(b, rb); if (!p || !q) return { why: "none", ...ends };
      const w = way(net, p, q); if (w) { got = { points: w.points.map(place), meters: length(w.points), tiles: tiles.length }; if (w.cost <= wide) return got; wide = w.cost + 1 } else wide *= 1.8;   // a shorter way may run outside: look there too
    }
    return got ?? { why: "apart", ...ends };
  }
  // Trails open to motor vehicles, which the map's own data does not tell: from the Forest Service's motor vehicle use maps, and on other land from the USGS's national trails. The box of a tile, a little larger
  function motorUrls(z, x, y) {
    const n = 2 ** z, lon = v => v / n * 360 - 180, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI, geometry = [lon(x - .02), lat(y + 1.02), lon(x + 1.02), lat(y - .02)].map(v => v.toFixed(5)).join();
    return [["https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer/5", ["motorcycle", "atv", "fourwd_gt50inches", "otherwheeled_ohv"], "('open')"], ["https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/37", ["motorcycle", "ohvisorunder50inches", "ohvover50inches"], "('Yes','Y')"]].map(([url, names, yes]) => `${url}/query?` + new URLSearchParams({ where: names.map(k => `${k} IN ${yes}`).join(" OR "), geometry, geometryType: "esriGeometryEnvelope", inSR: 4326, outSR: 4326, spatialRel: "esriSpatialRelIntersects", outFields: "objectid", geometryPrecision: 5, maxAllowableOffset: .00005, f: "geojson" }));
  }
  // Their lines as pieces in the numbers of the tiles, sorted into squares of about 50 m
  const NET = 80;
  function motorNet(answers) {
    if (!answers.every(a => Array.isArray(a.features))) throw Error("trails"); const net = new Map(), at = ([lon, lat]) => [(lon + 180) / 360 * 2 ** 14 * SIDE, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** 14 * SIDE];
    for (const { geometry: g } of answers.flatMap(a => a.features)) for (const line of !g ? [] : g.type === "LineString" ? [g.coordinates] : g.coordinates) for (let i = 1; i < line.length; i++) {
      const a = at(line[i - 1]), b = at(line[i]), piece = [...a, ...b]; for (let n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / NET)), k = 0; k <= n; k++) { const key = `${Math.floor((a[0] + (b[0] - a[0]) * k / n) / NET)},${Math.floor((a[1] + (b[1] - a[1]) * k / n) / NET)}`; const had = net.get(key); had ? had.at(-1) !== piece && had.push(piece) : net.set(key, [piece]) }
    }
    return net;
  }
  // Whether most of a line runs along them, within about 25 m. scale: from the line's numbers to those of zoom 14
  function motored(points, net, scale = 1) {
    if (!net.size) return false; let on = 0, all = 0;
    for (let i = 2; i < points.length; i += 2) { const ax = points[i - 2] * scale, ay = points[i - 1] * scale, bx = points[i] * scale, by = points[i + 1] * scale, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 40)); for (let k = 0; k < n; k++) { const f = (k + .5) / n; all++; if (close(net, ax + (bx - ax) * f, ay + (by - ay) * f)) on++ } }
    return all > 0 && on / all >= .6;
  }
  function close(net, x, y) {
    const cx = Math.floor(x / NET), cy = Math.floor(y / NET); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [ax, ay, bx, by] of net.get(`${cx + i},${cy + j}`) ?? []) { const dx = bx - ax, dy = by - ay, f = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(x - ax - f * dx, y - ay - f * dy) <= 50) return true } return false;
  }
  return { Z, SIDE, motorUrls, motorNet, motored, unit, place, read, called, cut, network, way, around, length, leg };
})();
