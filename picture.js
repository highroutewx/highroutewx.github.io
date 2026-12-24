// Draws the map of the Android app's large widget, without being seen. The app opens picture.html#{"lat","lon","w","h","scale","km","layer","night","metric","route"} and gets a picture.
"use strict";
(async () => {
const W = weather, FC = forecast, HOUR = FC.HOUR, M = 6378137, RAD = Math.PI / 180, APP = globalThis.HighRoutePicture, q = JSON.parse(decodeURIComponent(location.hash.slice(1)));
const TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/", canvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height }), merc = lat => Math.asinh(Math.tan(lat * RAD)) * M;
const wide = Math.round(q.w * q.scale), high = Math.round(q.h * q.scale), half = q.km * 500 / Math.cos(q.lat * RAD), cx = q.lon * RAD * M, cy = merc(q.lat), v = { box: [cx - half, cy - half * high / wide, cx + half, cy + half * high / wide], size: [Math.round(q.w), Math.round(q.h)] };
const page = canvas(wide, high), x = page.getContext("2d"), per = wide / 2 / half, at = (lat, lon) => [(lon * RAD * M - v.box[0]) * per, (v.box[3] - merc(lat)) * per];
const asked = async (url, kind, more) => { const r = await fetch(url, { ...more, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error(r.status); return await r[kind]() }, ask = (url, kind = "json", more = {}) => asked(url, kind, more).catch(e => /^4/.test(e.message) ? Promise.reject(e) : new Promise(f => setTimeout(f, 1000)).then(() => asked(url, kind, more)));   // what fails for a moment is asked for once more
const pixels = async url => { const b = await createImageBitmap(await ask(url, "blob")), c = canvas(b.width, b.height), d = c.getContext("2d", { willReadFrequently: true }); d.drawImage(b, 0, 0); return d.getImageData(0, 0, b.width, b.height) };

// ---- The ground: heights as light and shadow. The tiles never change and are kept
const ground = "caches" in globalThis ? await caches.open("widget-ground").catch(() => null) : null;
async function tile(z, i, j) { const url = `${TERRAIN}${z}/${i}/${j}.png`; let r = await ground?.match(url); if (!r) { r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error(r.status); await ground?.put(url, r.clone()).catch(() => {}) } return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }) }
async function terrain() {
  const cols = Math.round(wide / 2), rows = Math.round(high / 2), world = 2 * Math.PI * M, z = Math.max(0, Math.min(11, Math.round(Math.log2(world / 256 / (2 * half / cols))))), n = 2 ** z, side = world / n, c = canvas(cols, rows), d = c.getContext("2d", { willReadFrequently: true }), k = cols / 2 / half, jobs = []; d.imageSmoothingEnabled = false;
  for (let i = Math.floor((v.box[0] + world / 2) / side); i <= Math.floor((v.box[2] + world / 2) / side); i++) for (let j = Math.max(0, Math.floor((world / 2 - v.box[3]) / side)); j <= Math.min(n - 1, Math.floor((world / 2 - v.box[1]) / side)); j++)
    jobs.push(tile(z, (i % n + n) % n, j).then(b => { const l = Math.floor((i * side - world / 2 - v.box[0]) * k), t = Math.floor((v.box[3] - world / 2 + j * side) * k); d.drawImage(b, l, t, Math.ceil(side * k) + 1, Math.ceil(side * k) + 1) }));
  const done = await Promise.allSettled(jobs); if (done.every(r => r.status === "rejected")) throw Error("ground"); const { data } = d.getImageData(0, 0, cols, rows), h = new Float32Array(cols * rows), out = d.createImageData(cols, rows), meters = 2 * half / cols * Math.cos(q.lat * RAD); for (let i = 0; i < h.length; i++) h[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  const steep = Math.max(1, meters / 90);   // seen from far the slopes are flatter
  for (let r = 0, i = 0; r < rows; r++) for (let p = 0; p < cols; p++, i++) {
    const e = h[r * cols + Math.min(cols - 1, p + 1)], w = h[r * cols + Math.max(0, p - 1)], s = h[Math.min(rows - 1, r + 1) * cols + p], o = h[Math.max(0, r - 1) * cols + p], dx = (e - w) / 2 / meters * steep, dy = (s - o) / 2 / meters * steep, light = (.7071 + (dx + dy) * .5) / Math.sqrt(1 + dx * dx + dy * dy), sea = h[i] <= 0, up = Math.min(1, Math.max(0, h[i] / 4000));
    const base = q.night ? sea ? [13, 26, 40] : [36 + 26 * up, 48 + 20 * up, 46 + 22 * up] : sea ? [176, 205, 226] : [214 + 22 * up, 224 + 10 * up, 208 + 26 * up], f = sea ? 1 : q.night ? .45 + light * .85 : .52 + light * .62;
    out.data.set([base[0] * f, base[1] * f, base[2] * f, 255], i * 4);
  }
  d.putImageData(out, 0, 0); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, wide, high);
}
async function borders() {
  const all = await ask("borders.json"); x.lineJoin = "round";
  for (const [list, thick] of [[all.states, 1], [all.countries, 1.6]]) { x.beginPath(); for (const flat of list) { let a = 0, b = 0; for (let i = 0; i < flat.length; i += 2) { a += flat[i]; b += flat[i + 1]; const p = at(b / 1000, a / 1000); i ? x.lineTo(...p) : x.moveTo(...p) } } for (const [color, more] of [[q.night ? "#000a" : "#fffb", 2.4], [q.night ? "#dfe9e4" : "#3a4a44", 0]]) { x.strokeStyle = color; x.lineWidth = (thick + more) * q.scale; x.stroke() } }
}

// ---- The layer. Each gives { time, draw, kinds } and is loaded before anything is drawn
const NAMES = { rain: "Rain", mix: "Mix", snow: "Snow", freezing: "Freezing rain", hail: "Hail" }, over = (image, solid) => { x.globalAlpha = solid; x.imageSmoothingQuality = "high"; x.drawImage(image, 0, 0, wide, high); x.globalAlpha = 1 };
const pictured = (data, w, h) => { const c = canvas(w, h); c.getContext("2d").putImageData(new ImageData(data, w, h), 0, 0); return c };
async function radar() {
  const time = W.readTimes(await ask(W.times.radar("type"), "text")).at(-1); if (!time) throw Error("no radar"); const small = { ...v, size: W.squares(v) }, stamp = new Date(time).toISOString().slice(0, 19) + "Z", [a, b, c, none] = await Promise.all([pixels(W.radar("type", small, stamp)), pixels(W.strength(small, stamp)).catch(() => null), pixels(W.radar("rate", small, stamp)).catch(() => null), pixels(W.uncovered("type", small, stamp)).catch(() => null)]);
  const w = Math.round(wide / 2), h = Math.round(high / 2), out = W.shade(a.data, b?.data ?? null, ...small.size, w, h, true, c?.data ?? null); const [sw, sh] = small.size, mid = none && none.data[(Math.floor(sh / 2) * sw + Math.floor(sw / 2)) * 4 + 3] > 0;
  return { time, blind: !!mid, unknown: !none, kinds: found(out), draw() { if (none) over(pictured(none.data, sw, sh), .35); over(pictured(out, w, h), .88) } };
}
/** Which kinds a picture has, by its colors: at least a few points of each */
function found(data) {
  const of = new Map(Object.entries(W.SHADES).flatMap(([k, l]) => l.map(c => [c.map(n => Math.round(n)).join(), k]))), count = {}, all = Object.entries(W.SHADES); let any = 0;
  for (let i = 0; i < data.length; i += 4) { if (data[i + 3] < 128) continue; any++; const key = `${data[i]},${data[i + 1]},${data[i + 2]}`; let k = of.get(key); if (!k) { let best = 1e9; for (const [name, l] of all) for (const c of l) { const d = (c[0] - data[i]) ** 2 + (c[1] - data[i + 1]) ** 2 + (c[2] - data[i + 2]) ** 2; if (d < best) { best = d; k = name } } of.set(key, k) } count[k] = (count[k] ?? 0) + 1 }
  return Object.keys(NAMES).filter(k => count[k] > Math.max(12, any * .01));
}
const cells = FC.cellsOf(v, 2), part = (u, a, b) => ask(u, "arrayBuffer", { cache: "no-store", headers: { Range: `bytes=${a}-${b}` } }), seen = new Map(), once = (k, f) => { if (!seen.has(k)) seen.set(k, f()); return seen.get(k) };
const files = (version, area, run, what) => once(area + run + what, async () => { const xml = await ask(FC.list(FC.folder(version, area, run, what)), "text"); return { times: FC.fileTimes(xml), sizes: FC.fileSizes(xml) } });
/** The newest run that is complete; only its lists of files are read */
async function newest() { const all = FC.versions(await ask("https://noaa-nbm-pds.s3.amazonaws.com/?list-type=2&delimiter=/", "text")).slice(0, 2), first = q.layer === "temp" ? ["temp", 100] : ["snowamt06", 40]; for (const run of FC.runsBefore(Date.now())) for (const version of all) if ((await files(version, "conus", run, first[0])).times.size > first[1]) return { run, version }; throw Error("no run") }
async function numbers(kind, t, h, { run, version }) {
  const areas = Object.keys(FC.AREAS), blends = (await Promise.all(areas.map(async area => {
    const { box } = FC.AREAS[area]; if (cells.lons[0] > box[2] || cells.lons.at(-1) < box[0] || cells.lats.at(-1) > box[3] || cells.lats[0] < box[1]) return null;
    const want = await Promise.all(FC.PARTS[kind](h).map(async what => { const f = await files(version, area, run, what), url = f.times.get(t); return url && FC.open(url, part, f.sizes.get(url)) })); if (want.some(f => !f)) return null;
    const p = FC.places(area, await want[0].header(), cells); return p.any ? { values: FC.readBlend[kind](await Promise.all(want.map(f => FC.sample(f, p))), h), edge: p.edge, all: p.all } : null }))).filter(Boolean);
  let other = null; if (!blends.some(b => b.all)) for (const layers of FC.CANADA[kind](h)) try { other = FC.readCanada[kind](await Promise.all(layers.map(async l => FC.whole(await ask(FC.coverage(l, v, cells, t), "arrayBuffer")))), cells, h); break } catch { }
  if (!blends.length && !other) throw Error("no forecast"); return FC.join(kind, blends, other, cells.cols * cells.rows);
}
const shown = (kind, values, h) => { const d = new Uint8ClampedArray(cells.cols * cells.rows * 4); FC.paint(kind, values, d, W.SHADES, h); return d };
/** 24 hours from the quarter of the day (UTC) that has begun, from the small maps that the site makes of each run (maps/make.js); without them, from NOAA's own files */
async function rain() {
  const first = (Math.floor(Date.now() / 6 / HOUR) + 1) * 6 * HOUR, last = first + 18 * HOUR, index = await ask(FC.TINY.url + "index.json", "json", { cache: "no-cache" }).catch(() => null); let values;
  const maps = index ? ["conus", "alaska", "canada"].map(area => FC.tinyAt(index, area, "day", last, 24, index.run)) : [];
  if (maps.some(Boolean)) {
    const [conus, alaska, canada] = await Promise.all(maps.map(async (m, i) => {
      if (!m) return null; const p = i === 2 ? FC.flat(m.grid, cells) : FC.places(["conus", "alaska"][i], m.grid, cells); if (!p.any) return null;
      const bytes = new Uint8Array(await new Response(new Blob([await ask(FC.TINY.url + m.name, "arrayBuffer")]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); return { values: FC.tiny("rain", FC.unshrink("rain", bytes, m.nth, m.grid), m.grid, p), edge: p.edge, all: p.all };
    })); const blends = [conus, alaska].filter(Boolean); if (blends.length || canada) values = FC.join("rain", blends, canada && !blends.some(b => b.all) ? canada.values : null, cells.cols * cells.rows);
  }
  if (!values) { const run = await newest(); values = FC.day(await Promise.all([0, 1, 2, 3].map(i => numbers("rain", first + i * 6 * HOUR, 6, run)))) }
  const d = shown("rain", values, 6); return { time: last, kinds: found(d), draw: () => over(pictured(d, cells.cols, cells.rows), .85) };
}
async function temp() {
  const run = await newest(), t = Math.round(Date.now() / HOUR) * HOUR, now = t <= run.run ? run.run + HOUR : t, [a] = await numbers("temp", now, 1, run), d = shown("temp", [a], 1);
  return { time: now, kinds: [], draw() { over(pictured(d, cells.cols, cells.rows), .62) }, late() {   // numbers, as colors alone say little
    const nx = Math.max(2, Math.round(q.w / 90)), ny = Math.max(2, Math.round(q.h / 80)); x.font = `600 ${13 * q.scale}px system-ui,sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round";
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const fx = (c + .5) / nx, fy = (r + .4) / (ny + .5); if (Math.hypot((fx - .5) * q.w, (fy - .5) * q.h) < 26) continue; const n = a[Math.floor(fy * cells.rows) * cells.cols + Math.floor(fx * cells.cols)]; if (n === n) word(`${Math.round(q.metric ? (n - 32) / 1.8 : n)}°`, fx * wide, fy * high) } } };
}
const word = (s, a, b) => { x.strokeStyle = q.night ? "#000c" : "#fffd"; x.lineWidth = 3.4 * q.scale; x.strokeText(s, a, b); x.fillStyle = q.night ? "#fff" : "#12201b"; x.fillText(s, a, b) };

// ---- On top: warnings, the route, the place, and what the colors are
/** Unknown warnings must not look like none: then all is false, and the widget says it */
async function warnings() { const got = await Promise.allSettled(W.warnings({ box: v.box, size: v.size }, Date.now(), Math.min(2, q.scale)).slice(0, q.lat > 41 ? 2 : 1).map(async u => edges(await pixels(u)))); return { all: got.every(g => g.value), draw: () => got.forEach(g => g.value && over(g.value, 1)) } }
/** Only the outline of each area, so that the layer below stays as it is */
function edges({ data, width: w, height: h }) {
  const out = new Uint8ClampedArray(data.length), r = Math.max(1, Math.round(q.scale * .8)), of = (a, b) => { const i = (Math.min(h - 1, Math.max(0, b)) * w + Math.min(w - 1, Math.max(0, a))) * 4; return data[i + 3] < 40 ? 0 : 1 + (data[i] >> 4 << 8 | data[i + 1] >> 4 << 4 | data[i + 2] >> 4) };
  for (let b = 0, i = 0; b < h; b++) for (let a = 0; a < w; a++, i += 4) { const own = of(a, b); if (own && (of(a + r, b) !== own || of(a - r, b) !== own || of(a, b + r) !== own || of(a, b - r) !== own)) { out[i] = data[i]; out[i + 1] = data[i + 1]; out[i + 2] = data[i + 2]; out[i + 3] = 255 } } return pictured(out, w, h);
}
function route() {   // kept by the page in this same app
  let r; try { r = JSON.parse(localStorage.getItem("highroute-routes")).routes.find(r => r.id === q.route) } catch { } const line = (r?.points ?? []).flatMap(p => p.line ?? [[p.lat, p.lon]]).map(p => at(p[0], p[1])).filter(p => p.every(Number.isFinite)); if (line.length < 2) return;
  x.lineJoin = x.lineCap = "round"; for (const [color, thick] of [["#fff", 5.5], ["#d6336c", 3]]) { x.beginPath(); line.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.strokeStyle = color; x.lineWidth = thick * q.scale; x.stroke() }
}
function key(kinds) {
  const s = q.scale; x.font = `600 ${11 * s}px system-ui,sans-serif`; x.textAlign = "left"; x.textBaseline = "middle"; let left = 10 * s; const names = kinds.map(k => [k, NAMES[k]]); if (!names.length) return; const all = names.reduce((n, [, t]) => n + x.measureText(t).width + 24 * s, 0);
  x.fillStyle = q.night ? "#0b1713cc" : "#ffffffd9"; x.beginPath(); x.roundRect(8 * s, 8 * s, all + 4 * s, 20 * s, 10 * s); x.fill(); left = 16 * s;
  for (const [k, t] of names) { x.fillStyle = `rgb(${W.SHADES[k][Math.min(k === "rain" ? 2 : 6, W.SHADES[k].length - 1)].join()})`; x.beginPath(); x.arc(left + 4 * s, 18 * s, 4.5 * s, 0, 7); x.fill(); x.fillStyle = q.night ? "#eef6f1" : "#12201b"; x.fillText(t, left + 12 * s, 18.5 * s); left += x.measureText(t).width + 24 * s }
}
try {
  const [layer, alarm] = await Promise.all([{ radar, rain, temp }[q.layer](), q.layer === "temp" ? null : warnings().catch(() => ({ all: false, draw() {} })), terrain()]); layer.draw(); alarm?.draw(); await borders().catch(() => {}); layer.late?.(); route();
  const [a, b] = at(q.lat, q.lon); for (const [color, r] of [["#fff", 8], ["#d6336c", 5.5]]) { x.beginPath(); x.arc(a, b, r * q.scale, 0, 7); x.fillStyle = color; x.fill() } key(layer.kinds);
  APP.done(page.toDataURL("image/jpeg", .88), JSON.stringify({ unsure: !!alarm && !alarm.all, time: layer.time, blind: !!layer.blind, clear: q.layer !== "temp" && !layer.unknown && !layer.kinds.length }));
} catch (e) { console.error(e); APP.failed(String(e.message ?? e)) }
})();
