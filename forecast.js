// Forecast numbers for the map: NOAA's National Blend of Models (lower 48 with southern Canada, and Alaska), and Environment Canada's models beyond it.
// No page parts here, so that Node can test it.
globalThis.forecast = (() => {
  const NBM = "https://noaa-nbm-pds.s3.amazonaws.com/", GEOMET = "https://geo.weather.gc.ca/geomet", HOUR = 3600e3, RAD = Math.PI / 180, R = 6371200, MERC = 6378137;
  const iso = t => new Date(t).toISOString().slice(0, 16);

  // ---- The blend's two maps. Each gives, for a latitude and a longitude, meters on its own projection
  const n = Math.sin(25 * RAD), cone = lat => Math.tan(Math.PI / 4 + lat * RAD / 2) ** -n, F = R * Math.cos(25 * RAD) / n / cone(25);
  const polar = lat => R * (1 + Math.sin(60 * RAD)) * Math.tan(Math.PI / 4 - lat * RAD / 2), turn = d => ((d + 540) % 360 + 360) % 360 - 180;
  const AREAS = {
    conus: { ring: lat => F * cone(lat), side: lon => { const a = n * turn(lon + 95) * RAD; return [Math.sin(a), Math.cos(a)] }, at: (r, [s, c]) => [r * s, F * cone(25) - r * c], box: [-139, 19, -59, 58] },
    alaska: { ring: polar, side: lon => { const a = turn(lon - 210) * RAD; return [Math.sin(a), Math.cos(a)] }, at: (r, [s, c]) => [r * s, -r * c], box: [-200, 40, -115, 76] },
  };

  // ---- GeoTIFF: the few kinds that these services make
  function lzw(b, size) {
    const out = new Uint8Array(size), from = new Uint16Array(4097), last = new Uint8Array(4097), len = new Uint16Array(4097); for (let i = 0; i < 256; i++) { last[i] = i; len[i] = 1 }
    let at = 0, bits = 0, held = 0, wide = 9, next = 258, old = -1, p = 0;
    const put = code => { const l = len[code]; let q = at + l - 1, c = code; for (let i = 0; i < l; i++) { if (q < size) out[q] = last[c]; q--; c = from[c] } at += l; return out[at - l] };
    while (at < size) {
      while (bits < wide) { if (p >= b.length) throw Error("cut short"); held = (held << 8 | b[p++]) & 0xffffff; bits += 8 }
      const code = held >> (bits - wide) & (1 << wide) - 1; bits -= wide;
      if (code === 257) break; if (code === 256) { wide = 9; next = 258; old = -1; continue }
      if (old < 0) put(code); else {
        if (code > next) throw Error("bad code");
        if (code < next) { const first = put(code); from[next] = old; last[next] = first } else { let c = old; while (len[c] > 1) c = from[c]; from[next] = old; last[next] = last[c]; len[next] = len[old] + 1; put(next) }
        len[next] = len[old] + 1; if (next < 4096) next++;
      }
      old = code; if (next === 511) wide = 10; else if (next === 1023) wide = 11; else if (next === 2047) wide = 12;
    }
    return out;
  }
  function head(buffer) {
    const d = new DataView(buffer), le = d.getUint16(0) === 0x4949, u16 = p => d.getUint16(p, le), u32 = p => d.getUint32(p, le); if (u16(2) !== 42) throw Error("not a TIFF");
    const tags = {}, at = u32(4), SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };
    for (let i = 0, count = u16(at); i < count; i++) {
      const p = at + 2 + 12 * i, tag = u16(p), type = u16(p + 2), many = u32(p + 4), size = SIZE[type]; if (!size) continue;
      const from = size * many > 4 ? u32(p + 8) : p + 8; if (from + size * many > buffer.byteLength) { if ([273, 279, 324, 325].includes(tag)) throw Error("long header"); continue }
      tags[tag] = Array.from({ length: many }, (_, k) => { const q = from + k * size; return type === 3 ? u16(q) : type === 4 ? u32(q) : type === 12 ? d.getFloat64(q, le) : type === 11 ? d.getFloat32(q, le) : d.getUint8(q) });
    }
    const one = (t, other) => tags[t]?.[0] ?? other, cols = one(256), rows = one(257), tiled = !!tags[324], none = tags[42113] ? parseFloat(String.fromCharCode(...tags[42113])) : null;
    return { le, cols, rows, tiled, wide: tiled ? one(322) : cols, high: tiled ? one(323) : one(278, rows), packed: one(259, 1), ahead: one(317, 1), bits: one(258), kind: one(339, 1), starts: tags[324] ?? tags[273], sizes: tags[325] ?? tags[279], none, step: tags[33550], tie: tags[33922] };
  }
  function block(h, bytes) {   // one tile or strip as numbers
    const size = h.bits / 8, row = h.wide * size; let b = h.packed === 5 ? lzw(bytes, row * h.high) : h.packed === 1 ? bytes : null; if (!b) throw Error("compression " + h.packed);
    const rows = Math.floor(b.length / row), out = h.kind === 3 ? new Float32Array(rows * h.wide) : new Int16Array(rows * h.wide), v = new DataView(b.buffer, b.byteOffset, b.length);
    if (h.kind === 3 ? size !== 4 : size !== 2) throw Error("number type");
    if (h.ahead === 3) {
      const word = new DataView(new ArrayBuffer(4)), w = h.wide;
      for (let y = 0; y < rows; y++) { const o = y * row; for (let i = 1; i < row; i++) b[o + i] = b[o + i] + b[o + i - 1]; for (let x = 0; x < w; x++) { for (let k = 0; k < 4; k++) word.setUint8(k, b[o + k * w + x]); out[y * w + x] = word.getFloat32(0) } }
    } else for (let i = 0; i < out.length; i++) { out[i] = h.kind === 3 ? v.getFloat32(i * 4, h.le) : v.getInt16(i * 2, h.le); if (h.ahead === 2 && i % h.wide) out[i] += out[i - 1] }
    return out;
  }

  // A file of the blend, of which only the tiles in view are read. get(url, from, to) gives the bytes of a part. A small file, or one that is mostly in view, comes whole.
  // unpack(h, bytes) turns a tile into numbers, also outside the page's own thread
  const LITTLE = 120e3;
  function open(url, get, size = Infinity, unpack = async (h, bytes) => block(h, bytes)) {
    const tiles = new Map(), little = size <= LITTLE; let start, all;
    const header = () => start ??= (little ? all = get(url, 0, size - 1) : get(url, 0, 16383)).then(head).catch(e => { start = undefined; throw e });
    async function need(list) {   // tiles that lie close together come in one request
      const h = await header(), want = list.filter(i => !tiles.has(i) && h.sizes[i] > 0).sort((a, b) => h.starts[a] - h.starts[b]), groups = [], much = want.reduce((sum, i) => sum + h.sizes[i], 0) > .6 * h.sizes.reduce((a, b) => a + b, 0);
      for (const i of want) { const g = groups.at(-1); if (g && (little || much || h.starts[i] - g.end < 64e3)) { g.list.push(i); g.end = Math.max(g.end, h.starts[i] + h.sizes[i]) } else groups.push({ list: [i], from: h.starts[i], end: h.starts[i] + h.sizes[i] }) }
      for (const g of groups) { const got = little ? all : get(url, g.from, g.end - 1), from = little ? 0 : g.from; for (const i of g.list) { const one = got.then(b => unpack(h, new Uint8Array(b, h.starts[i] - from, h.sizes[i]))); one.catch(() => tiles.delete(i)); tiles.set(i, one) } }
      return new Map(await Promise.all(list.map(async i => [i, await tiles.get(i)])));
    }
    return { header, need, get held() { return tiles.size } };
  }

  // Where each cell of the picture lies on one of the blend's maps: column and row there (NaN outside), and how far inside its edge from 0 to 1
  function places(area, grid, cells) {
    const A = AREAS[area], { cols, rows, lons, lats } = cells, x = new Float32Array(cols * rows).fill(NaN), y = new Float32Array(cols * rows), edge = new Float32Array(cols * rows), sides = lons.map(A.side); let any = false, all = true;
    for (let r = 0; r < rows; r++) {
      const ring = A.ring(lats[r]);
      for (let c = 0; c < cols; c++) {
        const [mx, my] = A.at(ring, sides[c]), i = r * cols + c, gx = (mx - grid.tie[3]) / grid.step[0] - .5, gy = (grid.tie[4] - my) / grid.step[1] - .5, inside = Math.min(gx, gy, grid.cols - 1 - gx, grid.rows - 1 - gy);
        if (inside >= 0 && lats[r] > 0) { x[i] = gx; y[i] = gy; edge[i] = Math.min(1, inside / (grid.rim ?? 40)); any = true } if (!(edge[i] >= 1)) all = false;
      }
    }
    return { x, y, edge, any, all };
  }
  // Values at those places, between the four nearest numbers, or the nearest number itself for directions
  function between(at, { cols, rows }, p, exact) {
    const out = new Float32Array(p.x.length).fill(NaN);
    for (let i = 0; i < out.length; i++) {
      if (p.x[i] !== p.x[i]) continue; const nx = Math.round(p.x[i]), ny = Math.round(p.y[i]); if (exact) { out[i] = at(nx, ny); continue }
      const a = Math.floor(p.x[i]), b = Math.floor(p.y[i]), c = Math.min(a + 1, cols - 1), d = Math.min(b + 1, rows - 1), fx = p.x[i] - a, fy = p.y[i] - b, v = (at(a, b) * (1 - fx) + at(c, b) * fx) * (1 - fy) + (at(a, d) * (1 - fx) + at(c, d) * fx) * fy;
      out[i] = v === v ? v : at(nx, ny);
    }
    return out;
  }
  async function sample(file, p, exact) {
    const h = await file.header(), across = Math.ceil(h.cols / h.wide), want = new Set(), tile = (cx, cy) => Math.floor(cy / h.high) * across + Math.floor(cx / h.wide);
    for (let i = 0; i < p.x.length; i++) if (p.x[i] === p.x[i]) { const a = Math.floor(p.x[i]), b = Math.floor(p.y[i]), c = Math.min(a + 1, h.cols - 1), d = Math.min(b + 1, h.rows - 1); want.add(tile(a, b)); want.add(tile(c, b)); want.add(tile(a, d)); want.add(tile(c, d)) }
    const got = await file.need([...want]); return between((cx, cy) => { const v = got.get(tile(cx, cy))?.[(cy % h.high) * h.wide + cx % h.wide]; return v === undefined || v === h.none || v <= -9000 ? NaN : v }, h, p, exact);
  }

  // ---- Small maps: the same forecast in cells 3 times as wide, for the map zoomed out. maps/make.js makes them for each run, 4 steps to a file, one byte a number; 0 is nothing.
  // Environment Canada's maps are among them for all of North America, in cells that serve every zoom, as its own server takes seconds for each
  const TINY = { times: 3, steps: 4, url: "https://highroutewx.github.io/maps/", cell: 18000, box: [-19147000, 2038000, -5563000, 12118000] }, byte = v => Math.min(255, Math.max(1, Math.round(v)));
  const BYTES = {
    rain: [v => v < .02 ? 1 : byte(2 + 16 * Math.log2(v / .02)), b => b < 2 ? 0 : .02 * 2 ** ((b - 2) / 16)], kind: [v => v + 1, b => b - 1], wind: [v => byte(1 + v), b => b - 1],
    from: [v => 1 + Math.round((v % 360 + 360) % 360 / 6) % 60, b => (b - 1) * 6], temp: [v => byte(1 + v + 80), b => b - 81], part: [v => byte(1 + v / 4), b => (b - 1) * 4], index: [v => byte(1 + v / 2), b => (b - 1) * 2],
  };
  /** Four sums of 6 hours as one map of a day: [strength, kind], as if it fell in 10 of the hours, in the kind that brings the most water */
  function day(parts) {
    const n = parts[0][0].length, sum = new Float32Array(n).fill(NaN), kind = new Float32Array(n).fill(NaN), by = new Float32Array(4);
    for (let i = 0; i < n; i++) { by.fill(0); let any = false; for (const [a, b] of parts) if (a[i] === a[i]) { any = true; by[b[i] === b[i] ? b[i] : 0] += a[i] * 6 } if (!any) continue; sum[i] = (by[0] + by[1] + by[2] + by[3]) / 10; kind[i] = by.indexOf(Math.max(...by)) } return [sum, kind];
  }
  const PLANES = { rain: ["rain", "kind"], wind: ["wind", "from"], temp: ["temp"], storm: ["part"], sky: ["part"], air: ["index"], smoke: ["rain"] };
  function shrink(kind, values, cols, rows, n = TINY.times) {   // the average of 3 by 3 cells; the kind that brings the most water; the direction that most of the wind has
    const wide = Math.ceil(cols / n), high = Math.ceil(rows / n), planes = PLANES[kind].map(() => new Uint8Array(wide * high)), [a, b] = values;
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
      let sum = 0, count = 0, of = 0, dx = 0, dy = 0; const water = [0, 0, 0, 0];
      for (let r = y * n; r < Math.min(rows, y * n + n); r++) for (let c = x * n; c < Math.min(cols, x * n + n); c++) {
        const i = r * cols + c, v = a[i]; of++; if (v !== v) continue; sum += v; count++;
        if (kind === "rain" && b[i] === b[i]) water[b[i]] += v + 1e-6; if (kind === "wind" && b[i] === b[i]) { dx += v * Math.sin(b[i] * RAD); dy += v * Math.cos(b[i] * RAD) }
      }
      if (count * 2 < of) continue; const o = y * wide + x; planes[0][o] = BYTES[PLANES[kind][0]][0](sum / count);
      if (kind === "rain" && water.some(w => w)) planes[1][o] = BYTES.kind[0](water.indexOf(Math.max(...water))); if (kind === "wind" && (dx || dy)) planes[1][o] = BYTES.from[0](Math.atan2(dx, dy) / RAD);
    }
    for (const p of planes) for (let y = 0; y < high; y++) for (let x = wide - 1; x > 0; x--) p[y * wide + x] -= p[y * wide + x - 1];   // differences pack better
    return planes;
  }
  function unshrink(kind, bytes, nth, { cols, rows }) {   // the numbers of one step in a file
    const size = cols * rows, names = PLANES[kind]; if (bytes.length < (nth + 1) * names.length * size) throw Error("cut short");
    return names.map((name, k) => { const from = (nth * names.length + k) * size, means = Float32Array.from({ length: 256 }, (_, b) => b ? BYTES[name][1](b) : NaN), out = new Float32Array(size); for (let y = 0, i = 0; y < rows; y++) for (let x = 0, b = 0; x < cols; x++, i++) { b = b + bytes[from + i] & 255; out[i] = means[b] } return out });
  }
  // The file that holds a step, and its place there. A run 6 hours older still serves where it has the same hours
  function tinyAt(index, area, kind, t, h, run) { if (index?.v !== 1 || !(run - index.run <= 6 * HOUR && run >= index.run)) return null; for (const [name, list] of index.files[`${area} ${kind}`] ?? []) { const nth = list.findIndex(([at, hours]) => at === t && hours === h); if (nth >= 0) return { name, nth, grid: index.areas[area] } } return null }
  const tiny = (kind, planes, grid, p) => planes.map((v, k) => between((x, y) => v[y * grid.cols + x], grid, p, k === 1));
  function flat({ cols, rows, flat: [west, north, dx, dy] }, cells) {   // where the picture's cells lie on a map in the projection of the page
    const across = cells.lons.map(d => (turn(d) * RAD * MERC - west) / dx - .5), down = cells.lats.map(d => (north - Math.asinh(Math.tan(d * RAD)) * MERC) / dy - .5), count = cells.cols * cells.rows, x = new Float32Array(count).fill(NaN), y = new Float32Array(count); let any = false, all = true;
    for (let r = 0, i = 0; r < cells.rows; r++) for (let c = 0; c < cells.cols; c++, i++) if (across[c] >= 0 && across[c] <= cols - 1 && down[r] >= 0 && down[r] <= rows - 1) { x[i] = across[c]; y[i] = down[r]; any = true } else all = false;
    return { x, y, any, all };
  }
  const wideOf = cells => (cells.lats[0] - cells.lats.at(-1)) * 111200 / (cells.rows - 1);   // meters that a cell of the picture takes
  const cellsOf = ({ box: [w, s, e, north], size }, px) => {
    const cols = Math.max(2, Math.round(size[0] / px)), rows = Math.max(2, Math.round(size[1] / px));
    return { cols, rows, lons: Array.from({ length: cols }, (_, i) => (w + (i + .5) / cols * (e - w)) / MERC / RAD), lats: Array.from({ length: rows }, (_, i) => Math.atan(Math.sinh((north - (i + .5) / rows * (north - s)) / MERC)) / RAD) };
  };

  // ---- Which run and which times. Runs of 0, 6, 12 and 18 UTC reach 11 days; they are used once their last files are there
  const keys = xml => [...xml.matchAll(/<(?:Key|Prefix)>([^<]+)</g)].map(m => m[1]), folder = (version, area, run, what) => `${version}${area}/${iso(run).slice(0, 10).replaceAll("-", "/")}/${iso(run).slice(11, 13)}00/${what}/`;
  const list = prefix => `${NBM}?list-type=2&max-keys=1000&prefix=${encodeURIComponent(prefix)}`;
  const versions = xml => keys(xml).filter(k => /^blendv[\d.]+\/$/.test(k)).sort((a, b) => parseFloat(b.slice(6)) - parseFloat(a.slice(6)));
  const runsBefore = now => Array.from({ length: 6 }, (_, i) => (Math.floor(now / (6 * HOUR)) - i) * 6 * HOUR);
  const fileTimes = xml => new Map(keys(xml).flatMap(k => { const m = /_(\d{4}-\d\d-\d\dT\d\d:\d\d)\.tif$/.exec(k); return m ? [[Date.parse(m[1] + "Z"), NBM + k.split("/").map(encodeURIComponent).join("/")]] : [] }));
  const fileSizes = xml => new Map([...xml.matchAll(/<Contents>.*?<\/Contents>/gs)].map(([c]) => [NBM + (/<Key>([^<]+)/.exec(c)?.[1] ?? "").split("/").map(encodeURIComponent).join("/"), +(/<Size>(\d+)/.exec(c)?.[1] ?? Infinity)]));
  const steps = (run, now) => {   // every hour to 36 hours after the run, then every 6 hours to 11 days
    const all = []; for (let t = Math.ceil(now / HOUR) * HOUR; t <= run + 36 * HOUR; t += HOUR) all.push(t);
    for (let t = Math.floor((all.at(-1) ?? now) / (6 * HOUR) + 1) * 6 * HOUR; t <= run + 264 * HOUR; t += 6 * HOUR) all.push(t); return all;
  };
  const span = (run, t) => t <= run + 36 * HOUR ? 1 : 6;   // hours that a step's rain, snow and storms cover
  const PARTS = { rain: h => ["qpf0" + h, "snowamt0" + h, "ficeac0" + h, "temp"], wind: () => ["windspd", "winddir"], temp: () => ["temp"], storm: h => ["tstm0" + h], sky: () => ["sky"] };

  // ---- Environment Canada, as plain numbers for the box in view: the 10 km model to 84 hours, then the 15 km one
  const CANADA = { rain: h => [["RDPS_10km_PrecipType-Significant" + h + "h"], ["GDPS_15km_PrecipType-Significant" + h + "h"]], wind: () => [["RDPS_10km_WindSpeed_10m", "RDPS_10km_WindDir_10m"], ["GDPS_15km_WindSpeed_10m", "GDPS_15km_WindDir_10m"]], temp: () => [["RDPS_10km_AirTemp_2m"], ["GDPS_15km_AirTemp_2m"]], storm: () => [["RDPS-WEonG_10km_Thunderstorm-Prob"], ["GDPS-WEonG_15km_Thunderstorm-Prob"]], sky: () => [["RDPS_10km_TotalCloudCover"], ["GDPS_15km_TotalCloudCover"]], air: () => [["RAQDPS.SFC_PM2.5", "RAQDPS.SFC_O3"]], smoke: () => [["RAQDPS.EAtm_PM2.5-WildfireSmokePlume"]] };   // the last two: the air quality model, 3 days
  const coverage = (layer, { box }, cells, t) => {
    const cols = Math.min(cells.cols, Math.max(4, Math.ceil((box[2] - box[0]) / 12000))), rows = Math.min(cells.rows, Math.max(4, Math.ceil((box[3] - box[1]) / 12000)));
    return `${GEOMET}?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&subsettingcrs=EPSG:3857&outputcrs=EPSG:3857&subset=x(${Math.round(box[0])},${Math.round(box[2])})&subset=y(${Math.round(box[1])},${Math.round(box[3])})&scalesize=x(${cols}),y(${rows})&coverageid=${layer}&time=${iso(t)}:00Z`;
  };
  function whole(buffer) { const h = head(buffer), v = new Float32Array(h.cols * h.rows); h.starts.forEach((s, i) => v.set(block(h, new Uint8Array(buffer, s, h.sizes[i])).subarray(0, v.length - i * h.high * h.cols), i * h.high * h.cols)); return { cols: h.cols, rows: h.rows, v, ...(h.step && h.tie && { at: [h.tie[3], h.tie[4], h.step[0], h.step[1]] }) } }
  function spread({ cols, rows, v }, cells, exact) {
    const out = new Float32Array(cells.cols * cells.rows);
    for (let r = 0; r < cells.rows; r++) for (let c = 0; c < cells.cols; c++) {
      const x = Math.min(cols - 1, Math.max(0, (c + .5) / cells.cols * cols - .5)), y = Math.min(rows - 1, Math.max(0, (r + .5) / cells.rows * rows - .5)); if (exact) { out[r * cells.cols + c] = v[Math.round(y) * cols + Math.round(x)]; continue }
      const a = Math.floor(x), b = Math.floor(y), p = Math.min(a + 1, cols - 1), q = Math.min(b + 1, rows - 1), fx = x - a, fy = y - b;
      out[r * cells.cols + c] = (v[b * cols + a] * (1 - fx) + v[b * cols + p] * fx) * (1 - fy) + (v[q * cols + a] * (1 - fx) + v[q * cols + p] * fx) * fy;
    }
    return out;
  }

  // ---- One meaning for both sources: rain is [mm in an hour, kind], wind [knots, direction it comes from], temperature °F, storms %
  const KINDS = ["rain", "mix", "snow", "freezing"];
  function kindOf(water, snow, ice, temp) { if (ice >= .01 && ice > water * .2) return 3; if (temp <= 30 || temp <= 33 && water <= .035) return 2; const share = snow > .02 ? snow / (10 * Math.max(water, .01)) : 0; return share >= .5 ? 2 : share >= .15 ? 1 : 0 }   // inches; 10 of snow for 1 of water. Small amounts of snow are rounded to none, so there the temperature decides
  const readBlend = { rain: ([q, s, i, t], h) => [q.map(v => v * 25.4 / h), q.map((v, k) => v === v ? kindOf(v, s[k], i[k], t[k]) : NaN)], wind: a => a, temp: a => a, storm: a => a, sky: a => a };
  const CODES = [NaN, 0, 1, 3, 1, 2, NaN];   // thousands of the Canadian numbers: rain, rain and snow, freezing rain, ice pellets, snow, none
  const readCanada = {
    rain: ([a], cells, h) => { const mm = { ...a, v: a.v.map(v => v >= 1000 && v < 6000 ? v % 1000 / h : 0) }, code = spread(a, cells, true).map(v => CODES[Math.floor(v / 1000)] ?? NaN); return [spread(mm, cells), code] },
    wind: ([s, d], cells) => [spread(s, cells).map(v => v * 1.94384), spread(d, cells, true)], temp: ([a], cells) => [spread(a, cells).map(v => v * 1.8 + 32)], storm: ([a], cells) => [spread(a, cells)], sky: ([a], cells) => [spread(a, cells)],
    air: ([pm, ozone], cells) => { const a = spread(pm, cells), b = spread(ozone, cells); return [a.map((v, i) => air.both(v * 1e9, b[i] * 1e9))] }, smoke: ([a], cells) => [spread(a, cells).map(v => v * 1e6)],
  };
  function join(kind, blends, other, count) {   // the blend where it is, the Canadian model beyond, and a gradual change along the blend's edge
    const out = Array.from({ length: kind === "rain" || kind === "wind" ? 2 : 1 }, () => new Float32Array(count).fill(NaN));
    for (let i = 0; i < count; i++) {
      let best = null; for (const b of blends) if (b.values[0][i] === b.values[0][i] && (!best || b.edge[i] > best.edge[i])) best = b;
      const o = other?.[0][i], w = best ? (o === o && other ? best.edge[i] : 1) : 0; if (!best && !(other && o === o)) continue;
      out[0][i] = w >= 1 ? best.values[0][i] : w > 0 ? best.values[0][i] * w + o * (1 - w) : o; if (out[1]) { const a = best?.values[1][i], b = other?.[1][i]; out[1][i] = w >= .5 ? (a === a ? a : b ?? NaN) : (b === b && b !== undefined ? b : a ?? NaN) }
    }
    return out;
  }

  // ---- Colors
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const TEMPS = [[-80, "#f4fbff"], [-60, "#b2d3f3"], [-40, "#6b8bd0"], [-20, "#27348f"], [0, "#2650c8"], [20, "#3f9bf4"], [32, "#58caf3"], [40, "#45dcc4"], [60, "#aee45c"], [70, "#e6e34e"], [80, "#ffc44c"], [90, "#ff9a52"], [100, "#ff6257"], [110, "#c93063"]];
  const WINDS = [[0, "#4f7fc4"], [5, "#4aa0dc"], [10, "#3fc3cf"], [15, "#45d3a0"], [20, "#86dc6c"], [25, "#d3df52"], [30, "#fbc443"], [40, "#fb8038"], [50, "#ee3f58"], [60, "#cc2f9c"], [75, "#8c3fd8"], [95, "#ecd9ff"]];   // mph, one color running into the next
  const STORMS = [[5, "#fff3b0"], [10, "#ffe14d"], [20, "#ffb02e"], [30, "#ff7a2f"], [50, "#f0305a"], [70, "#b0209a"]];
  const SKIES = [[0, "#1c62c4"], [25, "#5594d8"], [50, "#8fb0cf"], [75, "#bcc6d0"], [100, "#eef1f4"]];   // clear blue to overcast
  const ramp = stops => { const s = stops.map(([v, c]) => [v, rgb(c)]); return v => { let i = 0; while (i < s.length - 2 && v >= s[i + 1][0]) i++; const f = Math.min(1, Math.max(0, (v - s[i][0]) / (s[i + 1][0] - s[i][0]))); return s[i][1].map((c, k) => c + (s[i + 1][1][k] - c) * f) } };
  const bands = stops => { const s = stops.map(([v, c]) => [v, rgb(c)]); return v => { let got = null; for (const [from, c] of s) if (v >= from) got = c; return got } };
  // Rain takes the radar's steps. As an hour's or six hours' average is lower than a shower's peak, it counts 2.5 times
  const STEPS = [.1, 1, 2, 4, 8, 12, 16, 24, 32, 50, 64, 100, 125, 200], pour = mm => { const v = mm * 2.5; let i = 0; while (i < 12 && v >= STEPS[i + 1]) i++; return Math.min(13, Math.max(0, i + Math.log(v / STEPS[i]) / Math.log(STEPS[i + 1] / STEPS[i]))) };
  const level = (mm, kind) => kind === 0 ? pour(mm) : Math.min(13, Math.max(0, 13 * Math.log(mm / .04) / Math.log(300))), warm = ramp(TEMPS), windy = ramp(WINDS), cloudy = ramp(SKIES), stormy = bands(STORMS);
  const LEAST = h => h === 1 ? .1 : .04;   // mm in an hour: less is not drawn
  function paint(kind, values, data, shades, h) {
    const [a, b] = values;
    for (let i = 0; i < a.length; i++) {
      const v = a[i]; let c = null, solid = 1; if (v !== v) continue;
      if (kind === "rain") { const least = LEAST(h), k = b[i] === b[i] ? b[i] : 0; if (v >= least * .7) { const at = level(v, k), n = Math.min(12, Math.floor(at)), s = shades[KINDS[k]]; c = s[n].map((q, j) => q + (s[n + 1][j] - q) * (at - n)); solid = Math.min(1, (v - least * .7) / (least * .6)) } } else if (kind === "temp") c = warm(v); else if (kind === "sky") c = cloudy(v); else if (kind === "air" || kind === "smoke") { c = kind === "air" ? air.quality(v) : air.haze(v); solid = c?.[3] ?? 1 } else if (kind === "wind") { const mph = v * 1.15078; c = windy(mph); solid = Math.min(1, .25 + mph / 14) } else c = stormy(v);
      if (c) { data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255 * solid }
    }
  }

  // ---- Storm Prediction Center outlooks: shapes with the hours they hold for
  const SPC = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/";
  const OUTLOOKS = { storms: [[1, 1], [2, 9], [3, 17], [4, 21], [5, 22], [6, 23], [7, 24], [8, 25]], hail: [[1, 5], [2, 13], [3, 19]] };
  const outlook = layer => `${SPC}${layer}/query?where=1%3D1&outFields=*&maxAllowableOffset=0.02&geometryPrecision=3&outSR=4326&f=geojson`;
  const stamp = s => s && /^\d{12}$/.test(s) ? Date.parse(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10)}Z`) : null;
  // Days 4 to 8 come without words, colors or hours: a day runs from 12 to 12 UTC, counted from the date in the file's name
  const hoursOf = (p, day) => { const issued = stamp((/_(\d{8})_\d{4}_/.exec(p.idp_source ?? "")?.[1] ?? "") + "1200"), from = stamp(p.valid) ?? (issued === null ? null : issued + (day - 1) * 24 * HOUR); return { from, until: stamp(p.expire) ?? (from === null ? null : from + 24 * HOUR) } };
  function readOutlook(answer, day, kind) {
    if (!Array.isArray(answer.features)) throw Error("outlook");
    return answer.features.filter(f => f.geometry && f.properties.dn > 0 && (f.properties.label || day > 3)).map(({ geometry, properties: p }) => ({ day, geometry, rank: p.dn, fill: p.fill ?? (p.dn >= 30 ? "#ff9e66" : "#ffeb7f"), stroke: p.stroke ?? (p.dn >= 30 ? "#ff5a00" : "#ff9600"), ...hoursOf(p, day), title: day > 3 ? `${p.dn}% chance of severe storms` : /^0?\.\d+$/.test(p.label) ? `${Math.round(p.label * 100)}% ${kind === "hail" && day < 3 ? "chance of hail" : "chance of severe storms"}` : p.label === "TSTM" ? "Thunderstorms" : (p.label2 ?? p.label).replace(/ Risk$/, " risk of severe storms") }));
  }
  const inRing = (ring, x, y) => { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) odd = !odd } return odd };
  const covers = ({ type, coordinates }, lat, lon) => (type === "Polygon" ? [coordinates] : coordinates).some(p => inRing(p[0], lon, lat) && !p.slice(1).some(r => inRing(r, lon, lat)));
  const outlookAt = (shapes, lat, lon) => shapes.filter(s => covers(s.geometry, lat, lon)).sort((a, b) => b.rank - a.rank)[0] ?? null;

  // ---- One spot, from Open-Meteo: the blend where it reaches, then the best model there is
  const HOURLY = ["temperature_2m", "precipitation", "rain", "showers", "snowfall", "weather_code", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "thunderstorm_probability", "cloud_cover", "relative_humidity_2m"];
  const spot = (lat, lon) => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4), hourly: HOURLY.join(), past_days: 3, forecast_days: 16, models: "ncep_nbm_conus,best_match", timeformat: "unixtime", wind_speed_unit: "kn", temperature_unit: "fahrenheit" });
  /** Several places in one request, each with its own height in meters (null: the service's). The answer is a list, or one object for one place */
  const along = (list, past = 3, days = 16) => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: list.map(p => p.lat.toFixed(4)).join(), longitude: list.map(p => p.lon.toFixed(4)).join(), ...(list.every(p => p.h !== null) ? { elevation: list.map(p => Math.round(p.h)).join() } : {}), hourly: HOURLY.join(), past_days: past, forecast_days: days, models: "ncep_nbm_conus,best_match", timeformat: "unixtime", wind_speed_unit: "kn", temperature_unit: "fahrenheit" });
  // The National Weather Service's own forecast: its page for a spot, and the question whether it has one there (only in the US)
  const short = v => String(+v.toFixed(4)), official = (lat, lon) => ({ page: `https://forecast.weather.gov/MapClick.php?lat=${short(lat)}&lon=${short(lon)}`, ask: `https://api.weather.gov/points/${short(lat)},${short(lon)}` });
  function readSpot(a, now) {   // where only one model has data, the names come without the model
    const H = a.hourly, pick = (k, i) => H[k + "_ncep_nbm_conus"]?.[i] ?? H[k + "_best_match"]?.[i] ?? H[k]?.[i] ?? null, hours = [];
    H.time.forEach((t, i) => {
      if (t * 1000 < now - HOUR) return; const temp = pick("temperature_2m", i); if (temp === null) return;
      const code = pick("weather_code", i), water = pick("precipitation", i) ?? 0, icy = [56, 57, 66, 67].includes(code), cold = !icy && (temp <= 30 || temp <= 33 && water < .9), snow = Math.max(pick("snowfall", i) ?? 0, cold ? water * .7 : 0), melted = Math.min(water, snow / .7);   // the service counts 7 cm of snow for 10 mm of water
      hours.push({ t: t * 1000, temp, water, snow, code, wind: pick("wind_speed_10m", i), gust: pick("wind_gusts_10m", i), from: pick("wind_direction_10m", i), storm: pick("thunderstorm_probability", i), sky: pick("cloud_cover", i), humid: pick("relative_humidity_2m", i), kind: icy ? 3 : water < .05 ? (snow > 0 ? 2 : 0) : melted / water >= .8 ? 2 : melted / water >= .2 ? 1 : 0 });
    });
    if (!hours.length) throw Error("no forecast"); return { height: a.elevation, hours };
  }
  const WORDS = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Heavy freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorms", 96: "Thunderstorms with hail", 99: "Thunderstorms with hail" };
  function total(hours, count) {   // sums over the first hours; storms: the highest chance, or nothing if the forecast ends before
    const part = hours.slice(0, count), chances = part.map(h => h.storm).filter(v => v !== null), sum = k => part.reduce((a, h) => a + h[k], 0);
    return { snow: sum("snow"), rain: part.reduce((a, h) => a + Math.max(0, h.water - (h.kind === 2 ? h.water : Math.min(h.water, h.snow / .7))), 0), storm: chances.length >= part.length * .9 && part.length >= count * .9 ? Math.max(...chances) : null, whole: part.length >= count * .9 };
  }
  return { AREAS, KINDS, TEMPS, WINDS, STORMS, SKIES, PARTS, CANADA, OUTLOOKS, WORDS, HOUR, lzw, head, block, open, places, sample, TINY, PLANES, day, shrink, unshrink, tinyAt, tiny, flat, wideOf, cellsOf, keys, folder, list, versions, runsBefore, fileTimes, fileSizes, steps, span, coverage, whole, spread, kindOf, readBlend, readCanada, join, level, paint, warm, outlook, readOutlook, outlookAt, spot, along, official, readSpot, total };
})();
