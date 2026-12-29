// The forecast on the map, and the forecast for one spot. The numbers come from forecast.js
"use strict";
(() => {
const FC = forecast, HOURS = FC.HOUR, CELL = 2;
["ahead", "outlook", "arrows"].forEach((p, i) => { map.createPane(p).style.cssText = `z-index:${300 + i * 12};pointer-events:none` });

// ---- Which run of the blend, and what it holds
const opened = new Map(), partOf = async (url, from, to) => { const r = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(30000) }); if (r.status !== 206) throw Error(r.status); return r.arrayBuffer() };
const sizes = new Map();
function fileAt(url) {   // the last files stay for the next move of the map, up to about 80 MB
  let f = opened.get(url); if (!f) f = FC.open(url, partOf, sizes.get(url), unpack); opened.delete(url); opened.set(url, f);
  let tiles = 0; for (const [u, one] of [...opened].reverse()) { tiles += one.held; if (u !== url && tiles > 300) opened.delete(u) } return f;
}
// Tiles are unpacked by two helpers beside the page; without them, here
let helpers = null, jobs = 0; const waiting = new Map(), here = async (h, bytes) => FC.block(h, bytes);
function helpersGone() { helpers.forEach(w => w.terminate()); helpers = []; for (const { h, bytes, done, fail } of waiting.values()) here(h, bytes).then(done, fail); waiting.clear() }
function unpack(h, bytes) {
  if (!helpers) try { helpers = [0, 1].map(() => { const w = new Worker("unpack.js"); w.onerror = helpersGone; w.onmessage = ({ data }) => { const job = waiting.get(data.id); waiting.delete(data.id); if (job) data.error ? job.fail(Error(data.error)) : job.done(data.out) }; return w }) } catch { helpers = [] }
  if (!helpers.length) return here(h, bytes); const { starts, sizes, tie, step, ...rest } = h, id = ++jobs, copy = bytes.slice(); return new Promise((done, fail) => { waiting.set(id, { h, bytes: copy, done, fail }); helpers[id % 2].postMessage({ id, h: rest, bytes: copy }) });
}
const listing = (version, area, run, what) => hold(`nbm ${version}${area}${run}${what}`, async () => { const xml = await fetched(FC.list(FC.folder(version, area, run, what)), "text"); if (sizes.size > 9000) sizes.clear(); for (const [url, size] of FC.fileSizes(xml)) sizes.set(url, size); return FC.fileTimes(xml) });
const newest = () => hold("nbm run", async () => {
  const all = FC.versions(await fetched("https://noaa-nbm-pds.s3.amazonaws.com/?list-type=2&delimiter=/", "text")).slice(0, 2);
  for (const run of FC.runsBefore(Date.now())) for (const version of all) {
    const [snow, temp] = await Promise.all([listing(version, "conus", run, "snowamt06"), listing(version, "conus", run, "temp")]); if (snow.size > 40 && temp.size > 100) return { run, version };
  }
  throw Error("no run");
});
// Where the picture's cells lie on a forecast grid: the same for every step of the loop
const spots = new WeakMap(); function placed(area, grid, cells) { let all = spots.get(cells); if (!all) spots.set(cells, all = new Map()); const key = `${area} ${grid.cols}`; if (!all.has(key)) all.set(key, grid.flat ? FC.flat(grid, cells) : FC.places(area, grid, cells)); return all.get(key) }
// Zoomed out, the small maps are enough. Without them, as while they are being made, NOAA's own files serve
const bundles = new Map(), index = () => hold("small maps", async () => fetched(FC.TINY.url + "index.json", "json", false).catch(() => null));
function bundle(name) {
  if (!bundles.has(name)) { const got = (async () => new Uint8Array(await new Response(new Blob([await fetched(FC.TINY.url + name, "arrayBuffer")]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()))(); got.catch(() => setTimeout(() => bundles.delete(name), 60e3)); bundles.set(name, got); if (bundles.size > 12) bundles.delete(bundles.keys().next().value) }
  return bundles.get(name);
}
async function little(area, kind, t, h, cells, run) {
  if (FC.wideOf(cells) < 5700 || !globalThis.DecompressionStream) return null; const at = FC.tinyAt(await index(), area, kind, t, h, run); if (!at) return null;
  const p = placed(area, at.grid, cells); if (!p.any) return null; return { values: FC.tiny(kind, FC.unshrink(kind, await bundle(at.name), at.nth, at.grid), at.grid, p), edge: p.edge, all: p.all };
}
async function blended(area, kind, t, cells, { run, version }) {
  const h = FC.span(run, t), small = await little(area, kind, t, h, cells, run).catch(() => null); if (small) return small;
  const files = await Promise.all(FC.PARTS[kind](h).map(async what => (await listing(version, area, run, what)).get(t)));
  if (files.some(f => !f)) return null;   // past the end of this forecast
  const open = files.map(fileAt), grid = await open[0].header(), p = placed(area, grid, cells); if (!p.any) return null;
  const got = await Promise.all(open.map((f, i) => FC.sample(f, p, kind === "wind" && i === 1))); return { values: FC.readBlend[kind](got, h), edge: p.edge, all: p.all };
}
const spans = layer => hold("times " + layer, async () => new Set(W.readTimes(await fetched(W.layerTimes(layer), "text"))));
async function canadian(kind, t, v, cells, h) {
  const at = FC.tinyAt(await index(), "canada", kind, t, h, runs.run), p = at && globalThis.DecompressionStream && placed("canada", at.grid, cells);
  if (p && p.any && (p.all || FC.wideOf(cells) >= 5700)) try { return FC.tiny(kind, FC.unshrink(kind, await bundle(at.name), at.nth, at.grid), at.grid, p) } catch { }
  for (const layers of FC.CANADA[kind](h)) {
    if (!(await spans(layers[0])).has(t)) continue;
    return FC.readCanada[kind](await Promise.all(layers.map(async l => FC.whole(await fetched(FC.coverage(l, v, cells, t), "arrayBuffer")))), cells, h);
  }
  return null;
}

// ---- The map for one time
let hoursAhead = [], step = 0, turnAhead = 0, shownAhead = [], runs = null, playAhead = 0, shapesOn = null; const ahead = () => set.mode === "forecast", drawn = new Map();
const KIND_NAME = { rain: "Rain and snow", wind: "Wind", temp: "Temperature", storm: "Thunderstorms", sky: "Sky cover", storms: "Storm outlook", hail: "Hail outlook" }, kindNow = () => set.ahead === "air" && set.air === "smoke" ? "smoke" : set.ahead, dusty = k => k === "air" || k === "smoke", vector = () => !!FC.OUTLOOKS[set.ahead];
async function numbers(kind, t, v, cells) {
  const h = FC.span(runs.run, t), boxes = Object.entries(FC.AREAS).filter(([, { box }]) => v.bounds.getWest() < box[2] && v.bounds.getEast() > box[0] && v.bounds.getSouth() < box[3] && v.bounds.getNorth() > box[1]);
  if (dusty(kind)) { const got = await canadian(kind, t, v, cells, h); return { values: got ?? [new Float32Array(cells.cols * cells.rows).fill(NaN)], failed: false, h, none: !got } }
  const tries = await Promise.allSettled(boxes.map(([area]) => blended(area, kind, t, cells, runs))), blends = tries.flatMap(r => r.value ?? []); let failed = tries.some(r => r.status === "rejected"), other = null;
  if (!blends.some(b => b.all)) try { other = await canadian(kind, t, v, cells, h) } catch { failed = true }
  const values = FC.join(kind, blends, other, cells.cols * cells.rows); return { values, failed, h, none: !blends.length && !other };
}
// Short streaks that follow the wind: thin and faint behind, with a head where the air goes. Longer and brighter with more wind.
// Close up, where neighbors say the same, they are larger and farther apart: near is 0 up to zoom 7 and 1 from zoom 11
function arrows(x, cells, [speed, from], size, near) {
  const big = 1 + near * .6, gap = (innerWidth < 500 ? 38 : 46) * (1 + near * 1.1), at = (px, py) => { const i = Math.min(cells.rows - 1, Math.max(0, Math.floor(py / size[1] * cells.rows))) * cells.cols + Math.min(cells.cols - 1, Math.max(0, Math.floor(px / size[0] * cells.cols))), a = (from[i] + 180) * Math.PI / 180; return { mph: speed[i] * 1.15078, dx: Math.sin(a), dy: -Math.cos(a) } };
  const list = []; for (let row = 0, py = gap / 2; py < size[1] + gap; py += gap * .82, row++) for (let px = row % 2 ? gap : gap / 2; px < size[0] + gap; px += gap) {
    const mid = at(px, py); if (!(mid.mph >= 2.5) || mid.dx !== mid.dx) continue; const long = Math.min(gap * .95, (13 + mid.mph * .75) * big), n = 6, back = [], on = []; let ok = true;
    for (const [out, way] of [[back, -1], [on, 1]]) { let qx = px, qy = py; for (let k = 0; k < n; k++) { const q = at(qx, qy); if (q.dx !== q.dx) { ok = false; break } qx += way * q.dx * long / 2 / n; qy += way * q.dy * long / 2 / n; out.push([qx, qy]) } } if (!ok) continue;
    list.push({ line: [...back.reverse(), [px, py], ...on], mph: mid.mph });
  }
  x.lineCap = "round"; for (const [color, more] of [["4,19,12", 2.2], ["255,255,255", 0]]) for (const { line, mph } of list) {
    const strong = Math.min(1, .62 + mph / 80), wide = (1.1 + Math.min(1.3, mph / 32)) * big, m = line.length - 1; for (let k = 0; k < m; k++) { const f = (k + 1) / m; x.beginPath(); x.moveTo(...line[k]); x.lineTo(...line[k + 1]); x.strokeStyle = `rgba(${color},${(more ? .5 : strong) * f * f})`; x.lineWidth = wide * (.35 + .65 * f) + more; x.stroke() }
    const [ax, ay] = line[m - 1], [bx, by] = line[m], r = (3.1 + Math.min(2.6, mph / 14)) * big + more / 2; x.save(); x.translate(bx, by); x.rotate(Math.atan2(by - ay, bx - ax)); x.beginPath(); x.moveTo(r * 1.25, 0); x.lineTo(-r * .85, -r * .86); x.lineTo(-r * .4, 0); x.lineTo(-r * .85, r * .86); x.closePath(); x.fillStyle = `rgba(${color},${more ? .6 : strong})`; x.fill(); x.restore();
  }
}
const blob = c => new Promise(r => c.toBlob(r)), canvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
let seen = {}; const placeOf = v => v.box.map(Math.round).join(), keyOf = (kind, t, v) => [kind, t, placeOf(v), runs.run].join();
function frame(kind, t, v) {   // kept for the view, so that going back and playing again are quick
  const place = placeOf(v), key = keyOf(kind, t, v); if (drawn.has(key)) return drawn.get(key); if (place !== seen.place) { drawn.clear(); seen = { place, cells: FC.cellsOf(v, CELL) } }
  const made = (async () => {
    const { cells } = seen, got = await numbers(kind, t, v, cells), small = canvas(cells.cols, cells.rows), x = small.getContext("2d"), image = x.createImageData(cells.cols, cells.rows);
    FC.paint(kind, got.values, image.data, W.SHADES, got.h); x.putImageData(image, 0, 0); let over = null;
    if (kind === "wind") { over = canvas(...v.size); arrows(over.getContext("2d"), cells, got.values, v.size, W.near(v)) }
    if (got.failed) drawn.delete(key); const { values, ...rest } = got; return { ...rest, clear: kind === "smoke" && !values[0].some(n => n >= 3), small: await blob(small), over: over && await blob(over) };
  })(); made.catch(() => drawn.delete(key)); drawn.set(key, made); if (drawn.size > 160) drawn.delete(drawn.keys().next().value); return made;
}
const when = t => new Date(t).toLocaleString([], { weekday: "short", month: "numeric", day: "numeric", hour: "numeric" });
function timeLabel() {
  const t = hoursAhead[step]; if (!t) return; frontsAt(t); const h = Math.round((t - Date.now()) / HOURS), away = h < 1 ? "now" : h < 48 ? `in ${h} h` : `in ${Math.round(h / 24)} days`, long = !vector() && ["rain", "storm"].includes(set.ahead) && FC.span(runs.run, t) === 6;
  $("ahtime").replaceChildren(when(t), el("small", { textContent: long ? `${away}, 6 h` : away })); $("ahslide").value = step; $("ahslide").setAttribute("aria-valuetext", `${when(t)}, ${away}`);
}
let fading = []; const faded = () => { fading.forEach(p => p.remove()); fading = [] };   // the picture before, under the one that comes in
function clearAhead() { faded(); shownAhead.forEach(p => p.remove()); shownAhead = [] }
// Temperatures cover the whole map, and steps of 6 hours go from day to night and back: while it plays, each picture turns into the next. The pane then has the transparency, so that two pictures are not denser than one
const longStep = i => kindNow() === "temp" && hoursAhead[i + 1] - hoursAhead[i] > 2 * HOURS;
async function drawAhead() {
  const mine = ++turnAhead, kind = kindNow(), t = hoursAhead[step]; if (!ahead() || !t) return; timeLabel();
  if (vector()) { clearAhead(); return drawOutlook(mine, kind, t) } shapesOn?.remove(); shapesOn = null; $("ahnote").textContent = "";
  const v = view(), wait = setTimeout(() => { if (mine === turnAhead) trouble("ahead", "Loading forecast…") }, 900);
  try {
    const got = await frame(kind, t, v); if (mine !== turnAhead) return;
    const next = [picture(URL.createObjectURL(got.small), v, "ahead", { rain: .8, wind: .62, temp: .62, storm: .7, sky: .68, air: .55, smoke: .7 }[kind])]; if (got.over) next.push(picture(URL.createObjectURL(got.over), v, "arrows", 1));
    await Promise.all(next.map(p => p.ready)); await Promise.all(next.map(p => p.getElement()?.decode().catch(() => { }))); if (mine !== turnAhead) { next.forEach(p => p.remove()); return }
    const warm = kind === "temp", soft = warm && playAhead && shownAhead.length === 1 && shownAhead[0].place === placeOf(v); faded(); if (soft) fading = shownAhead; else clearAhead(); shownAhead = next; map.getPane("ahead").style.opacity = warm ? next[0].wanted : "";
    next.forEach(p => { p.place = placeOf(v); p.setOpacity(warm ? 1 : p.wanted) }); if (soft) next[0].getElement().animate([{ opacity: 0 }, { opacity: 1 }], longStep(step - 1) ? 600 : 320).finished.then(() => { if (shownAhead === next) faded() }).catch(() => { });
    trouble("ahead", got.failed ? "Some of the forecast could not be loaded." : ""); if (got.clear && !got.none) $("ahnote").textContent = "No wildfire smoke here at this time."; if (got.none && !got.failed) $("ahnote").textContent = dusty(kind) ? "This forecast covers 3 days." : kind === "storm" ? "The thunderstorm forecast covers about 8 days." : "No forecast here for this time.";
  } catch { if (mine === turnAhead) { clearAhead(); trouble("ahead", "The forecast could not be loaded.") } } finally { clearTimeout(wait) }
}
// The outlooks hold for a day each, from 12 to 12 UTC. Where two cover the same time, the later issue (the lower day) counts
const outlooks = kind => hold("outlook " + kind, async () => {   // a day that fails is named, and does not take the others with it
  const got = await Promise.allSettled(FC.OUTLOOKS[kind].map(async ([day, layer]) => FC.readOutlook(await fetched(FC.outlook(layer)), day, kind))), missing = got.flatMap((g, i) => g.status === "rejected" ? [FC.OUTLOOKS[kind][i][0]] : []);
  if (missing.length === got.length) throw Error("outlook"); if (missing.length) setTimeout(() => held.delete("outlook " + kind), 30e3); return Object.assign(got.flatMap(g => g.value ?? []), { missing });
});
// Late in the evening the new outlook replaces the old one hours before it starts: until then the new one is shown
const current = (shapes, t, early) => { let on = shapes.filter(s => s.from !== null && s.from <= t && t < s.until); if (early && !on.length) { const first = Math.min(...shapes.filter(s => s.from !== null).map(s => s.from)); if (first > t && first - t <= 7 * HOURS) on = shapes.filter(s => s.from === first) } const day = Math.min(...on.map(s => s.day)); return on.filter(s => s.day === day).sort((a, b) => a.rank - b.rank) };
async function drawOutlook(mine, kind, t) {
  try {
    const all = await outlooks(kind); if (mine !== turnAhead) return; const on = current(all, t, true), reach = kind === "hail" ? 3 : 8, days = (t - Date.now()) / HOURS / 24;
    shapesOn?.remove(); shapesOn = L.layerGroup(on.map(s => L.geoJSON(s.geometry, { pane: "outlook", interactive: false, style: { color: s.stroke, weight: 2, fillColor: s.fill, fillOpacity: .45 } }))).addTo(map); trouble("ahead", all.missing.length ? `The outlook for day ${all.missing.join(", ")} could not be loaded.` : "");
    $("ahnote").textContent = on.length && on[0].from > t ? `This outlook starts ${when(on[0].from)}.` : on.length ? (kind === "hail" && on[0].day === 3 ? "Day 3 has no separate hail outlook: this is any severe storm." : "") : all.length && all.every(s => s.day > 1 || s.from > t) && t < Math.min(...all.map(s => s.from)) ? `The next outlook starts ${when(Math.min(...all.map(s => s.from)))}.` : days > reach - 1 ? `The ${kind === "hail" ? "hail" : "storm"} outlook covers ${reach} days only.` : kind === "hail" ? "No hail areas for this time." : "No storm areas for this time."; outlookKey(on);
  } catch { if (mine === turnAhead) { shapesOn?.remove(); shapesOn = null; trouble("ahead", "The outlook could not be loaded.") } }
}
function outlookKey(on) { const seen = new Map(on.map(s => [s.title, s.fill])); $("ahkey").replaceChildren(el("div", { className: "key types" }, ...[...seen].map(([title, fill]) => el("span", {}, el("u", {}, swatch(fill), swatch(fill)), title)))) }
function aheadKey() {
  const kind = set.ahead, metric = set.metric, bar = (list, unit) => el("div", { className: "key" }, ...list.map(([c, text]) => el("span", {}, swatch(c), String(text))), el("span", { textContent: unit }));
  airKey(); if (vector() || kind === "air") return $("ahkey").replaceChildren();
  if (kind === "rain") return $("ahkey").replaceChildren(el("div", { className: "key types" }, ...[["Rain", "rain"], ["Mix", "mix"], ["Snow", "snow"], ["Freezing rain", "freezing"]].map(([name, k]) => el("span", {}, el("u", {}, ...[0, 3, 5, 8, 10, 13].map(i => swatch(`rgb(${W.SHADES[k][i]})`))), name)), el("span", { textContent: "light to heavy" })));
  $("ahkey").replaceChildren(kind === "temp" ? bar(FC.TEMPS.map(([f, c]) => [c, metric ? Math.round((f - 32) / 1.8) : f]), metric ? "°C" : "°F") : kind === "wind" ? bar(FC.WINDS.map(([m, c]) => [c, metric ? Math.round(m * 1.609) : m]), metric ? "km/h" : "mph") : kind === "sky" ? bar(FC.SKIES.map(([p, c]) => [c, p]), "% sky cover") : bar(FC.STORMS.map(([p, c]) => [c, p + "+"]), "% chance"));
}
async function startAhead() {
  if (!ahead()) return;
  try {
    const next = await newest(), was = hoursAhead[step], list = FC.steps(next.run, Date.now()); if (next.run !== runs?.run) drawn.clear();
    runs = next; hoursAhead = list; const near = list.findIndex(t => t >= was); step = was ? (near < 0 ? list.length - 1 : near) : 0; $("ahslide").max = list.length - 1;
    const total = list.length - 1, wide = ($("ahtrack").clientWidth || 200) - 16, marks = []; let last = -1; list.forEach((t, i) => { const d = new Date(t), key = d.toDateString(); if (i && key !== last && (!marks.length || (i / total - marks.at(-1)[0]) * wide > 32)) marks.push([i / total, d.toLocaleDateString([], { weekday: "short" })]); last = key });
    $("ahticks").replaceChildren(...marks.filter(([at]) => at < .97).map(([at, textContent]) => { const s = el("span", { textContent }); s.style.left = `calc(8px + (100% - 16px) * ${at.toFixed(4)})`; return s })); drawAhead();
  } catch { trouble("ahead", "The forecast could not be loaded.") }
}
const go = i => { step = Math.min(hoursAhead.length - 1, Math.max(0, i)); drawAhead() };
function aheadIcon() { $("ahplay").innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${playAhead ? ICON.stop : ICON.play}"/></svg>`; $("ahplay").setAttribute("aria-label", playAhead ? "Pause" : "Play") }
let making = 0, tried = new Set();
function stopAhead() { clearTimeout(playAhead); playAhead = 0; tried.clear(); aheadIcon() }
function prepare() {   // while it plays, the next 8 steps are made ready, 3 at a time
  if (!playAhead || vector() || !ahead()) return; const v = view(), kind = kindNow();
  for (let k = 1; k <= 8 && making < 3; k++) { const t = hoursAhead[(step + k) % hoursAhead.length], key = keyOf(kind, t, v); if (drawn.has(key) || tried.has(key)) continue; tried.add(key); making++; frame(kind, t, v).catch(() => { }).finally(() => { making--; prepare() }) }
}
function runAhead() {
  const mine = playAhead = setTimeout(async () => {
    const next = (step + 1) % hoursAhead.length; if (!vector()) { prepare(); await Promise.race([frame(kindNow(), hoursAhead[next], view()).catch(() => { }), new Promise(r => setTimeout(r, 8000))]) }
    if (playAhead !== mine) return; go(next); runAhead(); prepare();
  }, step === hoursAhead.length - 1 ? 1500 : vector() ? 650 : longStep(step) ? 650 : 400);
}
$("ahplay").onclick = () => { if (playAhead) return stopAhead(); if (!hoursAhead.length) return; runAhead(); prepare(); aheadIcon() };
$("ahback").onclick = () => { stopAhead(); go(step - 1) }; $("ahnext").onclick = () => { stopAhead(); go(step + 1) }; let sliding; $("ahslide").oninput = () => { stopAhead(); step = +$("ahslide").value; timeLabel(); clearTimeout(sliding); sliding = setTimeout(drawAhead, 120) };

// ---- One spot: right click, Ctrl and click, or a long press
let asking = 0;
const amount = (v, snow) => { const n = set.cm ? (snow ? v : v) : snow ? v / 2.54 : v / 25.4, unit = set.cm ? (snow ? " cm" : " mm") : '"'; return n < (set.cm ? .1 : .01) ? "0" : n < (snow ? 1 : set.cm ? 1 : .1) ? `<${snow || set.cm ? 1 : ".1"}${unit}` : (snow || set.cm ? Math.round(n) : n.toFixed(1)) + unit };
const NS = "http://www.w3.org/2000/svg", svg = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); e.append(...kids); return e };
// As in Snow Stake: arrows and the direction in letters above the graph, larger and brighter with more wind; the space up to the gusts is shaded
const EIGHT = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
function windRow(box, x0, x1, gap, y, at) { const n = Math.floor((x1 - x0) / gap); for (let i = 0; i < n; i++) { const px = x0 + (i + .5) * (x1 - x0) / n, w = at(px); if (!w || w.wind === null || w.from === null) continue; const mph = w.wind * 1.15078; box.append(svg("path", { d: "M0 -8L5.5 6.5L0 3.4L-5.5 6.5Z", class: "way", opacity: (.45 + Math.min(mph, 30) / 55).toFixed(2), transform: `translate(${px.toFixed(1)} ${y}) rotate(${Math.round(w.from + 180) % 360}) scale(${(.85 + Math.min(mph, 40) / 90).toFixed(2)})` }), svg("text", { x: px.toFixed(1), y: y + 19, "text-anchor": "middle" }, EIGHT[Math.round(w.from / 45) % 8])) } }
const bandOf = list => svg("path", { d: list.length > 1 ? `M${list.map(([a, top]) => `${a.toFixed(1)} ${top.toFixed(1)}`).join("L")}L${[...list].reverse().map(([a, , low]) => `${a.toFixed(1)} ${low.toFixed(1)}`).join("L")}Z` : "", class: "band" });
// Rain and snow of some hours as they lie on the ground: the depth of the snow, on top of the water of the rain. Each bar has both, on one axis
function downfall(bars, group) {
  const all = bars.map(b => FC.total(b.hours, b.hours.length)), snowy = all.some(a => a.snow >= .1), wet = all.some(a => a.rain >= .05), rain = v => set.cm ? snowy ? v / 10 : v : v / 25.4, snow = v => set.cm ? v : v / 2.54, unit = set.cm ? snowy ? "cm" : "mm" : "in", shade = (k, n) => `rgb(${W.SHADES[k][n]})`;
  const parts = all.map((a, i) => [[a.rain >= .05 ? rain(a.rain) : 0, bars[i].hours.some(h => h.kind === 3) ? shade("freezing", 5) : shade("rain", 2)], [a.snow >= .1 ? snow(a.snow) : 0, shade("snow", 5)]]), most = Math.max(...parts.map(p => p[0][0] + p[1][0]), set.cm ? 1 : snowy ? 1 : .1);
  return { all, wet, snowy, most, top: String(+most.toFixed(most < 1 ? 2 : most < 10 ? 1 : 0)), name: `${snowy && wet ? "Rain and snow" : snowy ? "Snow" : wet ? "Rain" : "Rain and snow"}, ${unit}/${group > 1 ? group + " " : ""}h`, rects(i, x, width, floor, tall) { let y = floor; return parts[i].filter(p => p[0]).map(([v, fill]) => { const height = Math.max(1.5, v / most * tall); y -= height; return svg("rect", { x, y, width, height, fill }) }) } };
}
function plot(hours, days, u) {   // three strips over the same hours: rain and snow, temperature, wind
  const wide = 296, left = 30, right = 4, part = hours.filter(h => h.t <= hours[0].t + days * 24 * HOURS), from = part[0].t, to = part.at(-1).t, x = t => left + (t - from) / (to - from) * (wide - left - right), box = svg("svg", { viewBox: `0 0 ${wide} 326`, role: "img", "aria-label": `Rain and snow, temperature, wind and sky cover for ${days < 7 ? days * 24 + " hours" : days + " days"}` }), read = el("div", { className: "read", ariaLive: "polite" });
  const group = days <= 2 ? 1 : days <= 7 ? 3 : 6, bars = []; for (let i = 0; i < part.length; i += group) { const some = part.slice(i, i + group); bars.push({ t: some[0].t, end: some[0].t + group * HOURS, hours: some }) }
  const text = (at, words, anchor = "end") => svg("text", { ...at, "text-anchor": anchor }, words), line = (y, c = "grid") => svg("line", { x1: left, x2: wide - right, y1: y, y2: y, class: c });
  if (days === 1) for (let d = new Date(from); d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() - d.getHours() % 6 + 6)) { const at = x(+d); if (+d === from) continue; box.append(svg("line", { x1: at, x2: at, y1: 14, y2: 310, class: "grid" })); if (at > left + 8 && at < wide - 16) box.append(text({ x: at, y: 322 }, d.toLocaleString([], d.getHours() ? { hour: "numeric" } : { weekday: "short" }), "middle")) }
  else for (let d = new Date(from); d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) { if (+d === from) continue; box.append(svg("line", { x1: x(+d), x2: x(+d), y1: 14, y2: 310, class: "grid" })); if (days <= 7 || d.getDate() % 2 === 0) { const noon = +d + 12 * HOURS; if (noon < to) box.append(text({ x: x(days > 7 ? +d : noon), y: 322 }, d.toLocaleDateString([], days > 7 ? { month: "numeric", day: "numeric" } : { weekday: "short" }), "middle")) } }
  const falls = downfall(bars, group); box.append(text({ x: 0, y: 9 }, falls.name, "start"), line(62), text({ x: left - 4, y: 21 }, falls.top), text({ x: left - 4, y: 62 }, "0"));
  bars.forEach((b, i) => { const a = x(b.t), z = Math.min(x(Math.min(b.end, to)), wide - right); box.append(...falls.rects(i, a + .4, Math.max(1, z - a - .8), 62, 46)) });
  const strip = (name, key, top, high, conv, cls) => { const all = part.filter(h => h[key] !== null).map(h => [h.t, conv(h[key])]); if (!all.length) return; let lo = Math.min(...all.map(a => a[1])), hi = Math.max(...all.map(a => a[1])); if (key === "gust") lo = 0; if (key === "sky") { lo = 0; hi = 100 } if (hi - lo < 5) hi = lo + 5; const y = v => top + high - (v - lo) / (hi - lo) * high; box.append(text({ x: 0, y: top - (key === "gust" ? 42 : 7) }, name, "start"), line(top), line(top + high), text({ x: left - 4, y: top + 4 }, String(Math.round(hi))), text({ x: left - 4, y: top + high + 2 }, String(Math.round(lo))), svg("path", { d: all.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join(""), class: cls })); return y };
  strip(`Temperature, ${u.degree}`, "temp", 88, 46, f => set.metric ? (f - 32) / 1.8 : f, "warm"); const wy = strip(`Wind and gusts, ${u.speed}`, "gust", 194, 52, k => k * (set.metric ? 1.852 : 1.15078), "gust");
  strip("Sky cover, %", "sky", 272, 34, v => v, "sky");
  if (wy) { const list = part.filter(h => h.wind !== null), c = k => k * (set.metric ? 1.852 : 1.15078); box.append(bandOf(list.map(h => [x(h.t), wy(c(h.gust ?? h.wind)), wy(c(h.wind))]))); windRow(box, left, wide - right, 27, 169, px => { const t = from + (px - left) / (wide - left - right) * (to - from); return list.reduce((a, h) => Math.abs(h.t - t) < Math.abs(a.t - t) ? h : a) }) }
  if (wy) box.append(svg("path", { d: part.filter(h => h.wind !== null).map((h, i) => `${i ? "L" : "M"}${x(h.t).toFixed(1)} ${wy(h.wind * (set.metric ? 1.852 : 1.15078)).toFixed(1)}`).join(""), class: "wind" }));
  const mark = svg("line", { y1: 14, y2: 310, class: "mark", visibility: "hidden" }); box.append(mark);
  const say = h => { const b = falls.all[bars.findIndex(q => h.t >= q.t && h.t < q.end)], fell = b ? [b.snow >= .1 && `snow ${amount(b.snow, true)}`, b.rain >= .05 && `rain ${amount(b.rain, false)}`].filter(Boolean) : []; read.textContent = `${when(h.t)}: ${u.temp(h.temp)}, ${h.wind === null ? "" : `${h.from === null ? "" : W.compass(h.from) + " "}${u.wind(h.wind)}${h.gust ? `, gusts ${u.wind(h.gust)}` : ""} ${u.speed}`}${h.sky === null ? "" : `, sky cover ${Math.round(h.sky)}%`}${fell.length ? `, ${fell.join(" and ")} in ${group} h` : ""}` }, move = e => { const r = box.getBoundingClientRect(), t = from + ((e.clientX - r.left) / r.width * wide - left) / (wide - left - right) * (to - from), h = part.reduce((a, q) => Math.abs(q.t - t) < Math.abs(a.t - t) ? q : a); mark.setAttribute("x1", x(h.t)); mark.setAttribute("x2", x(h.t)); mark.setAttribute("visibility", "visible"); say(h) };
  box.onpointermove = box.onpointerdown = move; read.textContent = "Touch the chart for the details of an hour."; return el("div", { className: "plot" }, box, read);
}
function outlookLines(storm, hail, lat, lng, now, days = 3) {
  const lines = []; for (let d = 0; d < days; d++) { const noon = new Date(now), t = Math.max(now, noon.setHours(12, 0, 0, 0) && noon.setDate(noon.getDate() + d)), say = (list, none) => { if (!list) return "not loaded"; const on = current(list, t); return FC.outlookAt(on, lat, lng)?.title.toLowerCase() ?? none }, a = say(storm, ""), b = d < 3 ? say(hail, "") : ""; if (a || b) lines.push(el("div", {}, el("b", { textContent: `${d === 0 ? "Today" : new Date(t).toLocaleDateString([], { weekday: "long" })}: ` }), [...new Set([a, b])].filter(Boolean).join(", "))) } return lines;
}
const NWS = 'Forecast by the <a href="https://www.weather.gov/">National Weather Service</a>, as Open-Meteo did not answer: about 7 days.';
const spotData = (lat, lng) => Promise.all([hold(`spot ${lat.toFixed(3)} ${lng.toFixed(3)}`, async () => fetched(FC.spot(lat, lng))).catch(e => { if (offline.off() && shared.kept) return shared.kept.nearby(lat, lng); throw e }), outlooks("storms").catch(() => null), outlooks("hail").catch(() => null), hold(`air ${lat.toFixed(3)} ${lng.toFixed(3)}`, async () => air.read(await fetched(air.along([{ lat, lon: lng }])))).catch(() => null)]);
// Now, and the worst of the next 24 hours where that is another level
function airLine(hours) {
  const now = hours[0].aqi, line = el("div", { className: "breath" }); if (now === null) { line.hidden = true; return line } const chip = n => { const [, , c] = air.LEVELS[air.levelOf(n)], i = swatch(c); return i }, top = hours.slice(0, 24).reduce((a, h) => h.aqi > a.aqi ? h : a);
  line.append(chip(now), `Air quality ${now}, ${air.LEVELS[air.levelOf(now)][1].toLowerCase()}`, ...(air.levelOf(top.aqi) > air.levelOf(now) ? [`; ${top.aqi} by ${when(top.t)}`] : [])); return line;
}
async function spotForecast(latlng) {
  const mine = ++asking, { lat, lng } = latlng.wrap(), title = el("h2", { textContent: "Finding the place…" }), body = el("div", { className: "pop spotf" }, title, el("p", { textContent: "Loading…" })); map.closePopup(); document.body.classList.add("spotting"); const p = popup(latlng, body, .66); tap++; shared.spotName(lat, lng).then(n => { title.replaceChildren(el("button", { className: "go", textContent: n, title: "Full forecast", ariaLabel: n + ", full forecast", onclick: () => shared.detail(lat, lng) })); if (p.isOpen()) p.update() }); const avy = live("avalanche") ? shared.avalanche(lat, lng, () => { if (p.isOpen()) p.update() }) : null, warned = warnedHere(lat, lng, () => { if (p.isOpen()) p.update() }); p.on("remove", () => { if (mine === asking) document.body.classList.remove("spotting") });
  try {
    const [got, storm, hail, dust] = await spotData(lat, lng); if (mine !== asking) return;
    const now = Date.now(), { height, hours } = FC.readSpot(got, now), breath = airLine(air.join(hours, dust)), u = W.units(set.metric), h = hours[0], day1 = hours.slice(0, 24), LONGS = [[24, "24 h"], [48, "48 h"], [72, "72 h"], [168, "7 d"], [360, "15 d"]], sums = LONGS.map(([n]) => FC.total(hours, n));
    const row = (name, f) => el("tr", {}, el("th", { textContent: name, scope: "row" }), ...sums.map(s => el("td", { textContent: f(s) }))), table = el("table", {}, el("thead", {}, el("tr", {}, el("th"), ...LONGS.map(([, t]) => el("th", { textContent: t, scope: "col" })))), el("tbody", {}, row("Snow", s => s.whole ? amount(s.snow, true) : "–"), row("Rain, mix", s => s.whole ? amount(s.rain, false) : "–"), row("Lightning", s => s.storm === null ? "–" : Math.round(s.storm) + "%")));
    const lines = outlookLines(storm, hail, lat, lng, now);
    const nws = FC.official(lat, lng), link = el("p", { hidden: true }, el("a", { href: nws.page, target: "_blank", rel: "noopener", textContent: "Official NWS forecast for this spot" }));
    hold("nws " + nws.ask, () => fetched(nws.ask)).then(a => { if (a.properties?.forecast) { link.hidden = false; if (mine === asking && p.isOpen()) p.update() } }).catch(() => { });   // none outside the US
    const holder = el("div"), sizes = el("div", { className: "switch", role: "group", ariaLabel: "Days in the chart" }), pick = days => { holder.replaceChildren(plot(hours, days, u)); [...sizes.children].forEach(b => b.setAttribute("aria-pressed", +b.value === days)); p.update() };
    sizes.append(...[[1, "24 h"], [2, "48 h"], [3, "72 h"], [7, "7 days"], [15, "15 days"]].map(([value, textContent]) => el("button", { value, textContent, onclick: () => pick(value) })));
    body.replaceChildren(title, el("div", { className: "soft", textContent: `${lat.toFixed(4)}, ${lng.toFixed(4)}${height === null || height === undefined ? "" : `, ${set.meters ? Math.round(height) + " m" : Math.round(height * 3.28084).toLocaleString() + " ft"}`}` }), ...[shared.kept?.origin(got, lat, lng)].filter(Boolean), warned, el("div", {}, el("span", { className: "big", textContent: u.temp(h.temp) + u.degree.slice(1) }), ` ${FC.WORDS[h.code] ?? ""}`), el("div", { textContent: h.wind === null ? "" : `Wind ${h.from === null ? "" : W.compass(h.from) + " "}${u.wind(h.wind)} ${u.speed}${h.gust ? `, gusts ${u.wind(h.gust)}` : ""}` }),
      el("div", { className: "soft", textContent: `Next 24 hours: ${u.temp(Math.min(...day1.map(q => q.temp)))} to ${u.temp(Math.max(...day1.map(q => q.temp)))}, gusts to ${u.wind(Math.max(...day1.map(q => q.gust ?? 0)))} ${u.speed}` }), breath, table, ...(avy ? [avy] : []), ...(lines.length ? [el("div", { className: "outs" }, el("b", { textContent: "Storm outlook" }), ...lines)] : []), link, sizes, holder, ...(shared.kept ? [shared.kept.spotRow(lat, lng, () => title.textContent)] : []), el("p", { className: "soft", innerHTML: got.nws ? NWS : 'Days 8 to 15 are a rough guide. <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>' })); pick(7);
    if (p.isOpen()) p._adjustPan?.();
  } catch { if (mine === asking) { held.delete(`spot ${lat.toFixed(3)} ${lng.toFixed(3)}`); body.replaceChildren(title, warned, el("p", { textContent: offline.off() ? "No connection, and no saved forecast near this spot." : "This forecast could not be loaded. Try again." })); p.update() } }
}
map.on("contextmenu", e => { L.DomEvent.preventDefault(e.originalEvent); spotForecast(e.latlng) });
const touched = e => e.pointerType ? e.pointerType !== "mouse" : matchMedia("(hover:none)").matches; let hint, told = false;   // with a mouse, said once
$("map").addEventListener("click", e => {   // before the map and the lines on it, so that the click does nothing else
  if (!e.ctrlKey || e.button || touched(e) || e.target.closest(".leaflet-control, .leaflet-popup, button, a")) return; e.stopImmediatePropagation(); e.preventDefault(); if (!map.dragging.moved()) spotForecast(map.mouseEventToLatLng(e));
}, true);
map.on("click", e => { if (!ahead()) return; const finger = touched(e.originalEvent); if (!finger && told) return; told ||= !finger; trouble("hold", finger ? "Hold the map for a spot forecast." : "Right-click the map for a spot forecast."); clearTimeout(hint); hint = setTimeout(() => trouble("hold"), 4000) });
map.on("popupopen", e => { if (!e.popup.getContent().classList?.contains("spotf")) document.body.classList.remove("spotting") });

// ---- Switching between now and the forecast
function mode() {
  const on = ahead(), now = set.mode === "now"; frontTime = on ? hoursAhead[step] ?? Date.now() : null; $("ahfronts").setAttribute("aria-pressed", set.on.fronts); $("ahavy").setAttribute("aria-pressed", !!set.on.avalanche); $("layers").hidden = !now; $("aheads").hidden = !on; $("fore").hidden = !on; $("current").hidden = !now; map.closePopup(); { const gone = troubles.get("offline"); troubles.clear(); if (gone) troubles.set("offline", gone) } trouble("ahead");
  for (const k in DRAW) DRAW[k](); loopPanel(); if (on) { aheadKey(); startAhead() } else { turnAhead++; stopAhead(); clearAhead(); shapesOn?.remove(); shapesOn = null } low(); document.dispatchEvent(new Event("mode"));
}
choice("mode", [["now", "Conditions"], ["forecast", "Forecast"], ["route", "Route"]], "mode", mode);
choice("aheads", [["rain", "Precip"], ["wind", "Wind"], ["temp", "Temp"], ["sky", "Sky"], ["storm", "Lightning"], ["hail", "Hail"], ["storms", "Storms"], ["air", "Air"]], "ahead", () => { clearAhead(); aheadKey(); drawAhead() });
document.addEventListener("units", () => { aheadKey(); drawAhead() }); document.addEventListener("air", () => { if (ahead()) { clearAhead(); drawAhead() } });
let settleAhead; map.on("moveend resize", () => { clearTimeout(settleAhead); settleAhead = setTimeout(() => { if (ahead()) drawAhead() }, 350) });
setInterval(() => { if (!document.hidden && ahead() && (Date.now() > (hoursAhead[0] ?? 0) || !runs)) startAhead() }, 5 * MINUTE); document.addEventListener("visibilitychange", () => { if (document.hidden) stopAhead(); else if (ahead() && Date.now() > (hoursAhead[0] ?? 0)) startAhead() });
$("ahfronts").onclick = () => { set.on.fronts = !set.on.fronts; keep(); $("ahfronts").setAttribute("aria-pressed", set.on.fronts); repaint.fronts(); DRAW.fronts(); low() };
aheadIcon(); mode(); window.shared = { NWS, airLine, amount, svg, when, windRow, bandOf, downfall, spotForecast, spotData, outlookLines };   // for the full forecast and the route planner
})();
