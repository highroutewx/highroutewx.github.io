// High Route: the conditions map. The services are read in weather.js; the forecast is in ahead.js
"use strict";
const $ = id => document.getElementById(id), W = weather, MINUTE = 60e3;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e };
const saved = (() => { try { return JSON.parse(localStorage.getItem("highroute")) ?? {} } catch { return {} } })();
const set = { slope: false, runout: false, on: { radar: true, warnings: true, stations: false, lightning: false }, kind: "type", sky: "color", hours: 1, base: "terrain", what: "snow", snow: 24, rain: 24, hail: 24, mode: "now", ahead: "rain", metric: !/US|LR|MM/.test(new Intl.Locale(navigator.language).maximize().region ?? "US"), at: [44, -108, 5], ...saved };
if (!Array.isArray(set.at) || set.at.length !== 3 || !set.at.every(Number.isFinite)) set.at = [44, -108, 5]; if (!set.on || typeof set.on !== "object") set.on = { radar: true, warnings: true, fronts: true };   // damaged settings must not keep the map from opening
if (set.on.fronts === undefined) set.on.fronts = true; set.air ??= "aqi"; set.keys ??= false;
for (const k of ["meters", "cm"]) if (set[k] === undefined) set[k] = set.metric;   // heights and precipitation each have a unit of their own
const live = k => (set.mode === "now" || (k === "fronts" || k === "avalanche") && set.mode === "forecast") && set.on[k];   // shown now: nothing of this with the forecast or the route planner
const looping = () => live("radar") || live("satellite");   // they share the clock and the player
const keep = () => { try { localStorage.setItem("highroute", JSON.stringify(set)) } catch { } };
const fetched = (url, kind = "json", again = true) => kind === "json" && backup.wanted(url) && !offline.off() ? backup.through(url, () => request(url, kind, false), request) : request(url, kind, again);
const request = async (url, kind = "json", again = true) => {   // a request that fails for a moment is made once more
  let r; try { r = await fetch(url, { signal: AbortSignal.timeout(25000) }) } catch (e) { if (!again || e.name === "TimeoutError" || offline.off()) throw e }
  if (again && !offline.off() && (!r || r.status === 429 || r.status >= 500)) { await new Promise(f => setTimeout(f, 1500)); return request(url, kind, false) }
  if (!r.ok) throw Error(r.status); return offline.heard(r)[kind]()
};

// The weather service's blowing snow at some places (backup.blowingAt). The last answers are kept for 2 days, for when there is no connection
async function blowingAt(places, known = []) {   // known: what came with the forecast; undefined where it is to be asked for
  const NAME = "highroute.blowing", key = p => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`, now = Date.now(); let had = {}; try { had = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(NAME)) ?? {}).filter(([, v]) => now - v.at < 48 * 36e5)) } catch { }
  const got = places.map((_, i) => known[i] ?? null), ask = places.map((_, i) => i).filter(i => known[i] === undefined); if (ask.length && !offline.off()) (await backup.blowingAt(ask.map(i => places[i]), u => fetched(u))).forEach((b, k) => { got[ask[k]] = b }); places.forEach((p, i) => { if (got[i]) { delete had[key(p)]; had[key(p)] = { at: now, blow: got[i] } } });
  try { localStorage.setItem(NAME, JSON.stringify(Object.fromEntries(Object.entries(had).slice(-200)))) } catch { } return places.map((p, i) => got[i] ?? (known[i] === undefined ? had[key(p)]?.blow : null) ?? null);
}

const map = L.map("map", { zoomControl: false, minZoom: 3, maxZoom: 20, worldCopyJump: true }).setView(set.at.slice(0, 2), set.at[2]);
map.attributionControl.setPrefix(false); L.control.scale({ position: "bottomright" }).addTo(map);
map.createPane("satellite").style.cssText = "z-index:285;pointer-events:none"; map.createPane("air").style.cssText = "z-index:288;pointer-events:none"; map.createPane("fronts").style.cssText = "z-index:350;pointer-events:none";
["recent", "depth", "cover", "warnings", "radar", "lightning"].forEach((p, i) => { map.createPane(p).style.cssText = `z-index:${290 + i * 10};pointer-events:none` });

// ---- What could not be loaded: said until it works again, as an empty layer looks like good weather
const troubles = new Map();
const sayings = but => [...troubles].filter(([k]) => k !== but && (!troubles.has("offline") || /^(offline|store|snap|import|place)$/.test(k))).map(([, t]) => t);   // without a connection, one line says it for all layers
function trouble(what, text) { text ? troubles.set(what, text) : troubles.delete(what); const all = sayings(); $("say").textContent = all.join(" "); $("say").className = all.some(t => /not/.test(t)) ? "bad" : ""; low() }
function low() {
  const names = looping() && (live("satellite") || set.kind === "type") || ["lightning", "fronts", "avalanche"].some(live), more = looping() || live("recent") || live("depth") || live("air") || troubles.size > 0;
  $("low").hidden = set.mode === "now" && !names && !more; $("keys").hidden = !names; $("keys").setAttribute("aria-expanded", set.keys); document.body.classList.toggle("keys", set.keys); $("low").classList.toggle("slim", set.mode === "now" && !more && !set.keys);
}

// ---- Pictures of the area in view, one for each layer and time
const view = () => { const s = map.getSize(), b = map.getPixelBounds(), at = p => map.options.crs.project(map.unproject(p)), a = at(b.getBottomLeft()), c = at(b.getTopRight()); return { box: [a.x, a.y, c.x, c.y], size: [s.x, s.y], bounds: map.getBounds() } };
function picture(url, v, pane, opacity) {
  const p = L.imageOverlay(url, v.bounds, { pane, opacity: 0 });
  p.wanted = opacity; p.ready = new Promise((done, fail) => { p.on("load", done); p.on("error", () => fail(Error("picture"))) }); p.ready.catch(() => { }); if (url.startsWith("blob:")) p.on("remove", () => URL.revokeObjectURL(url));
  return p.addTo(map);
}
// The radar, drawn here from the service's small pictures: smooth, and by type in more shades. Without the pictures of the rates it keeps the service's few levels
// ---- Heights, from the same terrain data as Snow Stake's shading: a picture whose colors are meters
const grounds = new Map();
function groundAt(z, x, y) {
  const k = [z, x, y].join("/"); let had = grounds.get(k); if (had) return had;
  had = (async () => { const m = await createImageBitmap(await fetched(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${k}.png`, "blob"), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), c = new OffscreenCanvas(256, 256).getContext("2d", { willReadFrequently: true }); c.drawImage(m, 0, 0); m.close(); const d = c.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536); for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; return h })();
  had.catch(() => grounds.delete(k)); grounds.set(k, had); if (grounds.size > 120) grounds.delete(grounds.keys().next().value); return had;
}
async function pixels(url) { const m = await createImageBitmap(await fetched(url, "blob")), c = Object.assign(document.createElement("canvas"), { width: m.width, height: m.height }), x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(m, 0, 0); m.close(); return { c, x, image: x.getImageData(0, 0, c.width, c.height) } }
function shaded(v, time) {
  const p = L.imageOverlay("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", v.bounds, { pane: "radar", opacity: 0 }); let gone = false, url;
  p.wanted = .8; p.on("remove", () => { gone = true; if (url) URL.revokeObjectURL(url) });
  p.ready = (async () => {
    const size = W.squares(v), small = { ...v, size }, type = set.kind === "type", [a, b, rain] = await Promise.all([type ? pixels(W.radar("type", small, time)) : null, pixels(type ? W.strength(small, time) : W.radar("rate", small, time)).catch(e => { if (type) return null; throw e }), type ? pixels(W.radar("rate", small, time)).catch(() => null) : null]); if (gone) throw Error("gone");
    const c = Object.assign(document.createElement("canvas"), { width: v.size[0], height: v.size[1] }); c.getContext("2d").putImageData(new ImageData(W.shade(a?.image.data, b?.image.data, ...size, ...v.size, true, rain?.image.data), ...v.size), 0, 0);
    const blob = await new Promise(r => c.toBlob(r)); if (gone) throw Error("gone");
    url = URL.createObjectURL(blob); await new Promise((done, fail) => { p.once("load", done); p.once("error", () => fail(Error("picture"))); p.setUrl(url) });
  })(); p.ready.catch(() => { });
  return p.addTo(map);
}
// One picture that is replaced once its successor is there
function still(name, pane, opacity, urls) {
  let shown = [], turn = 0;
  return async function draw() {
    const mine = ++turn;
    if (!live(name)) { shown.forEach(p => p.remove()); shown = []; trouble(name); return }
    const v = view(), wait = setTimeout(() => { if (mine === turn) trouble(name, `Loading ${name === "recent" ? set.what : name === "depth" ? "snow depth" : name === "air" ? set.air === "smoke" ? "smoke" : "air quality" : name}…`) }, 1200);
    let list;
    try { list = await urls(v) } catch { clearTimeout(wait); if (mine === turn) trouble(name, WHAT[name]); return }
    if (mine !== turn) return clearTimeout(wait);
    const done = await Promise.allSettled(list.map(async u => { const p = picture(await u, v, pane, opacity); try { await p.ready } catch (e) { p.remove(); throw e } return p })), next = done.flatMap(d => d.value ?? []); clearTimeout(wait);
    if (mine !== turn) { next.forEach(p => p.remove()); return }
    shown.forEach(p => p.remove()); shown = next; next.forEach(p => p.setOpacity(p.wanted));
    trouble(name, done.some(d => d.status === "rejected") ? WHAT[name] : "");
  };
}
const WHAT = { get air() { return `${set.air === "smoke" ? "Smoke" : "Air quality"} could not be loaded.` }, satellite: "Satellite could not be loaded.", fronts: "Fronts could not be loaded.", warnings: "Some warnings could not be loaded.", lightning: "Lightning could not be loaded.", radar: "Radar could not be loaded.", depth: "Some of the snow depth could not be loaded.", get recent() { return `Recent ${set.what} could not be loaded.` } };
// A blank picture of the warnings is believed only if the service also says that there are none in view; otherwise it is asked again
async function blank(blob) {
  const m = await createImageBitmap(blob), c = Object.assign(document.createElement("canvas"), { width: m.width, height: m.height }), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(m, 0, 0); const d = x.getImageData(0, 0, m.width, m.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}
const some = [a => { if (!(a.count >= 0)) throw Error("count"); return a.count > 0 }, a => W.readCanada(a).length > 0];
async function trusted(url, i, v) {
  for (let go = 0; go < 3; go++) {
    if (go) await new Promise(r => setTimeout(r, 1500));
    const b = await fetched(url + (go ? "&again=" + go : ""), "blob");
    if (!await blank(b) || !await fetched(W.anyWarnings(v)[i]).then(some[i]).catch(() => true)) return URL.createObjectURL(b);
  }
  throw Error("blank");
}
const drawWarnings = still("warnings", "warnings", .5, v => W.warnings(v, Math.floor(Date.now() / (2 * MINUTE)), devicePixelRatio || 1).map((u, i) => trusted(u, i, v)));
let struck = null;
// Strikes as a glow with bolts on it: larger and whiter where there were more
const BOLT = new Path2D("M3-12L-7 2h5l-3 10L7-3H1.5z"), lightColor = n => n < 3 ? "#ffe14d" : n < 6 ? "#fff07a" : n < 9 ? "#fffbd0" : "#fff";
async function glow(v, url) {
  const { c, x, image } = await pixels(url), w = c.width, h = c.height, list = W.bolts(image.data, w, h, W.apart(v)), soft = Object.assign(document.createElement("canvas"), { width: Math.ceil(w / 5), height: Math.ceil(h / 5) }), s = soft.getContext("2d");
  x.globalCompositeOperation = "source-in"; x.fillStyle = "#ffd83d"; x.fillRect(0, 0, w, h); s.imageSmoothingQuality = "high"; s.drawImage(c, 0, 0, soft.width, soft.height);
  x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, w, h); x.imageSmoothingQuality = "high"; x.globalAlpha = .5 - .26 * W.near(v); x.drawImage(soft, 0, 0, w, h); x.globalAlpha = 1;
  for (const b of list) { const big = .75 + Math.min(b.n, 12) / 14, r = 17 * big, g = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, r); g.addColorStop(0, "#fff6c0cc"); g.addColorStop(1, "#ffd83d00"); x.fillStyle = g; x.fillRect(b.x - r, b.y - r, 2 * r, 2 * r); x.save(); x.translate(b.x, b.y); x.scale(big, big); x.lineJoin = "round"; x.lineWidth = 3.4; x.strokeStyle = "#1a1030"; x.stroke(BOLT); x.fillStyle = lightColor(b.n); x.fill(BOLT); x.restore() }
  return URL.createObjectURL(await new Promise(r => c.toBlob(r)));
}
const drawLightning = still("lightning", "lightning", 1, async v => {
  const all = W.readTimes(await fetched(W.times.lightning, "text")), last = all.at(-1);
  if (!last) throw Error("no time");
  struck = last; lightKey(); return [glow(v, W.lightning(v, W.iso(last)))];
});

// ---- Fronts, highs and lows: the chart of now, or in the forecast the one closest to its time
let frontTime = null, frontShown; const frontWords = new Map(), charts = () => hold("fronts", async () => {
  const list = fronts.wanted((await fetched(fronts.LIST))["@graph"]), got = await Promise.allSettled(list.map(async p => { if (!frontWords.has(p.id)) frontWords.set(p.id, (await fetched(fronts.text(p.id))).productText); return { ...p, words: frontWords.get(p.id) } })), good = got.flatMap(g => g.value ?? []); if (!good.length) throw Error("fronts"); return fronts.merge(good);
});
const drawFronts = still("fronts", "fronts", 1, async v => {
  const t = frontTime, all = await charts(), chart = fronts.pick(all, t); if (t !== frontTime) return []; if (t === null && !chart) throw Error("no chart"); frontShown = chart?.valid ?? null; frontKey(chart); if (!chart) return [];
  const sharp = Math.min(2, devicePixelRatio || 1), c = Object.assign(document.createElement("canvas"), { width: v.size[0] * sharp, height: v.size[1] * sharp }), x = c.getContext("2d"), mid = map.getCenter().lng, o = map.latLngToContainerPoint(v.bounds.getNorthWest()); x.scale(sharp, sharp);
  fronts.draw(x, chart, ([lat, lon]) => { while (lon < mid - 180) lon += 360; while (lon > mid + 180) lon -= 360; const p = map.latLngToContainerPoint([lat, lon]); return [p.x - o.x, p.y - o.y] }, v.size, v.size[0] < 500 ? .85 : 1); return [URL.createObjectURL(await new Promise(r => c.toBlob(r)))];
});
function frontsAt(t) { frontTime = t; if (live("avalanche")) window.shared?.drawAvalanche?.(); if (live("fronts")) charts().then(all => { if (frontTime === t && (fronts.pick(all, t)?.valid ?? null) !== frontShown) drawFronts() }).catch(() => { }) }
function frontKey(chart) {
  $("frontkey").hidden = !live("fronts"); if (!live("fronts")) return; const C = fronts.COLORS, line = c => { const i = swatch(c); i.style.width = "15px"; return i };
  $("frontkey").replaceChildren(el("div", { className: "key types" }, el("span", { textContent: chart === undefined ? "Loading fronts…" : chart === null ? "The fronts forecast covers 2 days only." : `Fronts ${chart.ahead ? "forecast for" : "at"} ${new Date(chart.valid).toLocaleString([], { weekday: "short", hour: "numeric" })}` }), ...(chart ? [["Cold", C.cold], ["Warm", C.warm], ["Stationary", C.cold, C.warm], ["Occluded", C.occluded], ["Trough", C.trough]].map(([name, ...c]) => el("span", {}, el("u", {}, ...c.map(line)), name)) : [])));
}

// ---- Air quality, as measured, and the smoke of wildfires, as a model has it for this hour
let airTime = null, airNote = "";
const drawAir = still("air", "air", .55, async v => {
  const what = set.air, sharp = Math.min(2, devicePixelRatio || 1), c = document.createElement("canvas"), x = c.getContext("2d"), blob = async () => [URL.createObjectURL(await new Promise(r => c.toBlob(r)))], done = (time, note) => { if (what === set.air && live("air")) { airTime = time; airNote = note; airKey() } };
  if (what === "smoke") {
    const t = Math.round(Date.now() / 36e5) * 36e5, cells = forecast.cellsOf(v, 2), [got] = forecast.readCanada.smoke([forecast.whole(await fetched(forecast.coverage(forecast.CANADA.smoke()[0][0], v, cells, t), "arrayBuffer"))], cells), image = new ImageData(cells.cols, cells.rows);
    forecast.paint("smoke", [got], image.data); c.width = cells.cols; c.height = cells.rows; x.putImageData(image, 0, 0); done(t, got.some(n => n >= 3) ? "" : "No wildfire smoke here."); return blob();
  }
  const b = v.bounds, { time, list } = air.areas(await fetched(air.measured(b, (b.getEast() - b.getWest()) / v.size[0]))), mid = map.getCenter().lng, o = map.latLngToContainerPoint(b.getNorthWest()); c.width = v.size[0] * sharp; c.height = v.size[1] * sharp; x.scale(sharp, sharp);
  for (const { level, polygons } of list) { x.beginPath(); for (const ring of polygons.flat()) ring.forEach(([lon, lat], i) => { while (lon < mid - 180) lon += 360; while (lon > mid + 180) lon -= 360; const p = map.latLngToContainerPoint([lat, lon]); x[i ? "lineTo" : "moveTo"](p.x - o.x, p.y - o.y) }); x.globalCompositeOperation = "destination-out"; x.globalAlpha = 1; x.fill("evenodd"); x.globalCompositeOperation = "source-over"; x.globalAlpha = level ? 1 : .2; x.fillStyle = air.LEVELS[level][2]; x.fill("evenodd") }
  done(time, !list.length ? "Not measured here." : Date.now() - time > 4 * 36e5 ? "These measurements are old." : ""); return blob();
});
// The same key serves the forecast, which has a time of its own
function airKey() {
  const on = live("air"), later = set.mode === "forecast" && set.ahead === "air", smoke = set.air === "smoke"; $("airpart").hidden = !on && !later; if (!on && !later) return;
  $("airname").replaceChildren(smoke ? "Smoke" : "Air quality", ...(on ? [el("small", { textContent: airTime ? clock(airTime) : "" })] : []));
  $("airlist").replaceChildren(el("div", { className: "key" }, ...(smoke ? air.SMOKE.map(([, c], i) => [c, ["Light", "", "", "", "", "Heavy"][i]]) : air.LEVELS.map(([from, , c]) => [c, from ? String(from) : "0"])).map(([c, t]) => el("span", {}, swatch(c), t)), ...(smoke ? [] : [el("span", { textContent: "AQI" })])), ...(on && airNote ? [el("p", { className: "soft", textContent: airNote })] : []));
}
function airLayer() { airTime = null; airNote = ""; airKey(); drawAir() }

// ---- What fell in the last hours or days: one of rain, snow and hail at a time
const HAILS = [[.25, "#fff3a0"], [.5, "#ffd24a"], [.75, "#ff9d2e"], [1, "#ff5a36"], [1.5, "#e0218a"], [2, "#a03cff"], [3, "#ffffff"]];
const LONG = { rain: [3, 6, 12, 24], snow: [24, 48, 72], hail: [1, 3, 6, 12, 24] };
let until = null, snowLook = null, snowing = null;
const held = new Map();   // answers that serve for 5 minutes, as they do not depend on the view
function hold(key, make) { const had = held.get(key); if (had && Date.now() - had.at < 5 * MINUTE) return had.got; const got = make().catch(e => { held.delete(key); throw e }); held.set(key, { at: Date.now(), got }); return got }
const big = new Map(), kept = (url, make) => { let got = big.get(url); if (!got) { got = make().catch(e => { big.delete(url); throw e }); if (big.size > 7) big.delete(big.keys().next().value) } big.delete(url); big.set(url, got); return got };   // the last few files
const same = (what, hours) => () => live("recent") && set.what === what && set[what] === hours;
function ending(t) { until = t; recentKey() }
const drawRecent = still("recent", "recent", .9, async v => {
  const what = set.what, hours = set[what], still_ = same(what, hours);
  const files = async read => { const urls = W.newestFiles(what, hours, await hold(`list ${what}${hours}`, () => fetched(W.fileList(what, hours, Date.now()), "text"))); return Promise.all(urls.map(u => kept(u, async () => read(await fetched(u, "arrayBuffer"))))) };
  if (what === "rain") {
    const [grid] = await files(W.readTotals); if (!still_()) return [];
    const ask = W.rainModel(v, hours, grid.time, Date.now()), [rain, all, temp] = await Promise.all(W.rainCoverages(v, ask).map(async u => forecast.whole(await kept(u, () => fetched(u, "arrayBuffer"))))); if (!still_()) return [];
    ending(grid.time); const c = Object.assign(document.createElement("canvas"), { width: v.size[0], height: v.size[1] });
    c.getContext("2d").putImageData(new ImageData(W.rainPicture(grid, { cols: rain.cols, rows: rain.rows, at: rain.at, rain: rain.v, all: all.v, temp: temp.v }, v), ...v.size), 0, 0);
    return [URL.createObjectURL(await new Promise(r => c.toBlob(r)))];
  }
  if (what === "hail") {
    const got = await files(W.readHail), cells = got.length > 1 ? got.flatMap(g => g.cells).sort((a, b) => a[0] - b[0]) : got[0].cells;
    if (still_()) ending(got[0].time);
    const c = Object.assign(document.createElement("canvas"), { width: v.size[0], height: v.size[1] }), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    c.getContext("2d").putImageData(new ImageData(W.hailPicture(cells, v, HAILS.map(([size, h]) => [size * 25.4, rgb(h)])), ...v.size), 0, 0);
    return [URL.createObjectURL(await new Promise(r => c.toBlob(r)))];
  }
  const info = await snowInfo();
  if (!still_()) return [];
  if (!snowLook) { LONG.snow.unshift(...info.past.hours ?? []); longer() }   // the shorter ones once Snow Stake has them
  snowLook = info; if (!LONG.snow.includes(hours)) { set.snow = 24; keep(); longer(); drawRecent(); return [] } ending(Date.parse(info.past.end)); snowTiles(hours, info.past.end); return [];
});
const Squares = L.GridLayer.extend({
  createTile(at, done) {
    const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), { hours, end } = this.options;
    (async () => {
      const r = await fetch(W.snow.tile(hours, at, end), { signal: AbortSignal.timeout(25000) });
      if (r.status === 404) { await hold("ok" + hours + end, () => fetched(W.snow.ok(hours), "text")); return }   // no snow there
      if (!r.ok) throw Error(r.status);
      const m = await createImageBitmap(await r.blob()); c.getContext("2d").drawImage(m, 0, 0); m.close();
    })().then(() => done(null, c), e => done(e, c));
    return c;
  }
});
function snowTiles(hours, end) {
  if (snowing?.options.hours === hours && snowing.options.end === end && !snowing.bad) return;
  snowing?.remove(); const layer = snowing = new Squares({ hours, end, pane: "recent", opacity: .9, minZoom: 3, maxZoom: 20, maxNativeZoom: W.snow.zoom });
  layer.on("tileerror", () => { layer.bad = true; if (snowing === layer) trouble("snow", "Some snowfall could not be loaded.") }); layer.addTo(map);
}
function recent() {
  $("recent").hidden = !live("recent"); if (!(live("recent") && set.what === "snow")) { snowing?.remove(); snowing = null } trouble("snow"); until = null; recentKey(); drawRecent();
}
function recentKey() {
  $("rtime").textContent = !until ? "Loading…" : Date.now() - until > Math.min(24, set[set.what] + 1) * 3600e3 ? `To ${day(until)}` : ""; $("rtime").hidden = !$("rtime").textContent;   // when it ends, only if that is long ago
  const inch = v => String(+v.toFixed(v < 1 ? 2 : 1)).replace(/^0\./, "."), list = set.what === "rain" ? W.RAINS.map(([mm, c, , size]) => [c, set.cm ? (mm < 5 ? +mm.toFixed(1) : Math.round(mm)) : inch(size)]) : set.what === "hail" ? HAILS.map(([size, c]) => [c, set.cm ? Math.round(size * 25.4) : inch(size)]) : (snowLook?.bands ?? []).map((b, i) => [snowLook.colors[i], set.cm ? Math.round(b * 2.54) || "0+" : inch(b)]);
  $("recentkey").replaceChildren(el("div", { className: "key" }, ...list.map(([c, t]) => el("span", {}, swatch(c), String(t))), el("span", { textContent: set.cm ? (set.what === "snow" ? "cm" : "mm") : "in" })));
}

// ---- Snow on the ground: Snow Stake's map, and beyond it Canada's analysis and model
let deepLook = null, deepTiles = null;
const snowInfo = () => hold("snow", async () => { const i = await fetched(W.snow.info); if (!i.past?.days.includes(1)) throw Error("no snow"); return i });
const drawDepth = still("depth", "depth", .9, async v => {
  const info = await snowInfo(); if (!live("depth")) return []; deepLook = info; depthKey();
  if (!info.depth) throw Error("no depth"); if (deepTiles?.options.end !== info.depth || deepTiles.bad) { deepTiles?.remove(); trouble("deep"); const layer = deepTiles = new Squares({ hours: "depth", end: info.depth, pane: "depth", opacity: .9, minZoom: 3, maxZoom: 20, maxNativeZoom: W.snow.zoom }); layer.on("tileerror", () => { layer.bad = true; if (deepTiles === layer) trouble("deep", WHAT.depth) }); layer.addTo(map) }
  if (!W.beyond(v)) return []; const grids = await Promise.all(W.depthCoverages(v).map(async u => forecast.whole(await kept(u + "&at=" + Math.floor(Date.now() / 36e5), () => fetched(u, "arrayBuffer"))))); if (!live("depth")) return [];
  const c = Object.assign(document.createElement("canvas"), { width: v.size[0], height: v.size[1] }); c.getContext("2d").putImageData(new ImageData(W.depthPicture(grids, v, info.bands, info.colors), ...v.size), 0, 0); return [URL.createObjectURL(await new Promise(r => c.toBlob(r)))];
});
function depth() { $("depthkey").hidden = !live("depth"); if (!live("depth")) { deepTiles?.remove(); deepTiles = null; trouble("deep") } depthKey(); drawDepth() }
function depthKey() {
  const day = deepLook?.depth && new Date(deepLook.depth).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  $("depthkey").replaceChildren(el("div", { className: "head" }, el("b", { textContent: "Snow depth" }), el("span", { className: "soft", textContent: day ?? "Loading…" })), el("div", { className: "key" }, ...(deepLook?.bands ?? []).map((b, i) => el("span", {}, swatch(deepLook.colors[i]), String(set.cm ? Math.round(b * 2.54) || "0+" : +b.toFixed(1)).replace(/^0\./, "."))), el("span", { textContent: set.cm ? "cm" : "in" })));
}

// ---- Satellite pictures in the loop: each time shows the newest one from before it. With the radar on, the radar's times lead
const chilled = () => set.sky === "cold";
// Infrared, colored here. Its own detail is about 2 km, so a smaller picture is enough, and drawn larger it is smooth
function infrared(side, v, time) {
  const p = L.imageOverlay("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", v.bounds, { pane: "satellite", opacity: 0 }); let gone = false, url;
  p.wanted = .85; p.on("remove", () => { gone = true; if (url) URL.revokeObjectURL(url) });
  p.ready = (async () => {
    const less = Math.max(1.6, 2500 / ((v.box[2] - v.box[0]) / v.size[0])), { c, x, image } = await pixels(W.satellite(side, { ...v, size: v.size.map(n => Math.max(2, Math.round(n / less))) }, time, true)); if (gone) throw Error("gone");
    W.cloudTops(image.data, c.width); x.putImageData(image, 0, 0); const blob = await new Promise(r => c.toBlob(r)); if (gone) throw Error("gone");
    url = URL.createObjectURL(blob); await new Promise((done, fail) => { p.once("load", done); p.once("error", () => fail(Error("picture"))); p.setUrl(url) });
  })(); p.ready.catch(() => { }); return p.addTo(map);
}
const sky = { side: "", times: [], shots: new Map(), front: null, old: [], now: 0, round: 0 };
const skyTime = t => sky.times.findLast(q => q <= t + 5 * MINUTE) ?? sky.times[0];
function skyShot(q) { let p = sky.shots.get(q); if (!p) { p = chilled() ? infrared(sky.side, area, W.iso(q)) : picture(W.satellite(sky.side, area, W.iso(q)), area, "satellite", 1); sky.shots.set(q, p); const mine = sky.round; p.ready.catch(() => { if (mine === sky.round && sky.shots.get(q) === p) { p.remove(); sky.shots.delete(q) } }) } return p }
function clearSky(all) {
  sky.round++; sky.old.forEach(p => p.remove()); sky.old = []; if (sky.front && !all) { sky.old = [sky.front]; for (const [t, p] of sky.shots) if (p === sky.front) sky.shots.delete(t) }
  sky.front = null; for (const p of sky.shots.values()) p.remove(); sky.shots = new Map();
}
// A time can be listed before its picture is there, which is black then. A tiny picture of the continent tells; at most 6 are looked at
async function skyList(side, cold) {
  const all = W.readSpans(await fetched(W.satelliteTimes(side, Date.now(), cold), "text")), small = { box: [-145e5, 35e5, -75e5, 75e5], size: [70, 40] };
  for (let i = 0; i < 6 && all.length; i++) { const { image } = await pixels(W.satellite(side, small, W.iso(all.at(-1)), cold)); if (image.data.some((v, k) => k % 4 < 3 && v > 60)) break; all.pop() }
  return all;
}
async function skyTimes() {
  if (!live("satellite")) return; const side = sky.side = W.side(view().box), cold = chilled(), same = () => side === sky.side && cold === chilled();
  try { const all = await hold("satellite" + side + cold, () => skyList(side, cold)); if (!same()) return; if (!all.length) throw Error("no times"); sky.times = all; trouble("satellite", Date.now() - all.at(-1) > 150 * MINUTE ? "The satellite picture is not up to date." : "") } catch { if (same()) { sky.times = []; trouble("satellite", WHAT.satellite) } }
}
async function showSky(t) {
  const q = skyTime(t); sky.now = q; if (!q || !area) return; const mine = sky.round, p = skyShot(q);
  try { await p.ready } catch { if (mine === sky.round && sky.now === q) trouble("satellite", WHAT.satellite); return }
  if (mine !== sky.round || sky.now !== q || !live("satellite")) return;
  p.setOpacity(p.wanted); if (sky.front && sky.front !== p) sky.front.setOpacity(0); sky.old.forEach(o => o.remove()); sky.old = []; sky.front = p;
}
const ready = t => Promise.all([live("radar") && rayTime(t) ? shot(rayTime(t)).ready : null, live("satellite") && skyTime(t) ? skyShot(skyTime(t)).ready : null]);

// ---- Radar loop. The newest picture loads first, the others when the loop is played or moved
let times = [], at = 0, shots = new Map(), area = null, cover = null, playing = 0, round = 0;
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function clearShots() { round++; for (const p of shots.values()) p.remove(); shots = new Map() }
function shot(t) { let p = shots.get(t); if (!p) { p = shaded(area, W.iso(t)); shots.set(t, p); const mine = round; p.ready.catch(() => { if (mine === round && shots.get(t) === p) { p.remove(); shots.delete(t) } }) } return p }
let front = null;
/** The radar goes back about 3 hours. In a longer loop, which goes by the satellite's times, it is there for the last part */
let rays = [];
const long = () => live("satellite") && set.hours > 3, rayTime = t => { if (!long()) return t; const q = rays.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a, 0); return Math.abs(q - t) <= 8 * MINUTE ? q : 0 };
async function show(i) {
  at = i; const t = times[i], mine = round; if (!t) return;
  $("slide").value = i; const ago = Math.round((Date.now() - t) / MINUTE);
  const past = `${ago < 60 ? "" : Math.floor(ago / 60) + " h "}${ago % 60} min ago`; $("time").replaceChildren(clock(t), el("small", { textContent: past }), ...(live("radar") && live("satellite") && skyTime(t) ? [el("small", { className: "own", textContent: !rayTime(t) ? "No radar this far back" : rayTime(t) !== t ? `Radar ${clock(rayTime(t))}` : `Satellite ${clock(skyTime(t))}` })] : [])); $("slide").setAttribute("aria-valuetext", `${clock(t)}, ${past}`);
  if (live("satellite")) showSky(t); if (!live("radar")) return;
  const ray = rayTime(t); if (!ray) { front?.setOpacity(0); front = null; old.forEach(q => q.remove()); old = []; return } const p = shot(ray);
  try { await p.ready } catch { if (mine === round && at === i) trouble("radar", WHAT.radar); return }
  if (mine !== round || at !== i || !live("radar")) return;
  if (front && front !== p) front.setOpacity(0);
  if (old.length) { old.forEach(q => q.remove()); old = [] }
  p.setOpacity(p.wanted); front = p; trouble("radar", Date.now() - (long() ? rays : times).at(-1) > 45 * MINUTE ? "The radar is not up to date." : "");
}
let old = [];   // the picture from before the map moved: stays until the new one is there
function redraw() {
  if (!times.length || !looping()) return; if (live("satellite") && W.side(view().box) !== sky.side) { area = null; radarTimes(); return }
  old.forEach(q => q.remove()); old = [];
  if (front) { old = [front]; for (const [t, p] of shots) if (p === front) shots.delete(t) }
  front = null; clearShots(); area = view(); if (live("satellite")) clearSky(); if (!live("radar")) { show(at); if (playing) load(); return }
  const was = cover, c = picture(W.uncovered(set.kind, area, W.iso(long() ? rays.at(-1) ?? times.at(-1) : times.at(-1))), area, "cover", .28); cover = c;
  c.ready.then(() => c.setOpacity(c.wanted)).catch(() => { }).finally(() => was?.remove());
  show(at); if (playing) load();
}
async function radarTimes() {
  if (!looping()) return;
  const kind = set.kind, look = set.sky, hours = set.hours, rain = live("radar"), lead = rain && !long(), changed = () => kind !== set.kind || look !== set.sky || hours !== set.hours || rain !== live("radar") || lead !== (live("radar") && !long()) || !looping();
  try {
    const [xml] = await Promise.all([rain ? fetched(W.times.radar(kind), "text") : null, skyTimes()]); if (changed()) return; if (rain) { rays = W.readTimes(xml); if (!rays.length) trouble("radar", WHAT.radar) }
    const all = lead ? rays : sky.times; if (!all.length) { if (lead) throw Error("no times"); return }
    const end = at >= times.length - 1, was = times[at], next = W.frames(all, set.hours, long() ? 25 : 11); if (rain && !lead && rays.at(-1) > next.at(-1)) next.push(rays.at(-1));   // the newest radar, which is ahead of the satellite
    if (next.join() === times.join() && area) { if (live("satellite")) showSky(times[at]); return }
    times = next; $("slide").max = times.length - 1; at = end || !times.includes(was) ? times.length - 1 : times.indexOf(was);
    redraw();
  } catch { if (!changed()) trouble("radar", WHAT.radar) }
}
async function load() { const mine = round; for (const t of [...times].reverse()) { if (mine !== round) return; try { await ready(t) } catch { } } }
const ICON = { play: "M4 2v12l10-6z", stop: "M3 2h4v12H3zM9 2h4v12H9z" };
function icon() { $("play").innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${playing ? ICON.stop : ICON.play}"/></svg>`; $("play").setAttribute("aria-label", playing ? "Pause" : "Play") }
function stop() { clearTimeout(playing); playing = 0; icon() }
function step() {
  playing = setTimeout(async () => {
    const next = (at + 1) % times.length, mine = round, p = times[next] && ready(times[next]);
    if (p) await Promise.race([p.catch(() => { }), new Promise(r => setTimeout(r, 6000))]);
    if (!playing) return; if (mine === round) show(next); step();
  }, at === times.length - 1 ? 1300 : times.length > 11 ? 220 : 420);
}
$("play").onclick = () => { if (playing) return stop(); if (!times.length) return; step(); icon(); load() };
$("back").onclick = () => { stop(); show(Math.max(0, at - 1)) }; $("next").onclick = () => { stop(); show(Math.min(times.length - 1, at + 1)) };
$("slide").oninput = () => { stop(); show(+$("slide").value) };

// ---- Stations
const spots = L.layerGroup(); let asked = 0;
const WARM = [[-10, "#e6cfff"], [0, "#c6a2ff"], [10, "#a497ff"], [20, "#7da6ff"], [32, "#5fcbf5"], [40, "#45dcc4"], [50, "#5fe08a"], [60, "#aee45c"], [70, "#e6e34e"], [80, "#ffc44c"], [90, "#ff9a52"]], warmth = f => WARM.find(([to]) => f < to)?.[1] ?? "#ff7462";   // light enough for dark numbers
// On the rim, pointing where the wind blows to. The color is the speed: under 10, 20 and 35 mph, and more
const gale = k => { const mph = k * 1.15078; return mph < 9.5 ? "#fff" : mph < 19.5 ? "#ffe14d" : mph < 34.5 ? "#ff9d2e" : "#ff4d5e" };
const pointer = (d, k) => `<svg viewBox="-32 -32 64 64" style="transform:rotate(${Math.round(d + 180)}deg)" aria-hidden="true"><path d="M0-29L9.5-14h-19z" fill="${gale(k)}"/></svg>`;
// Each network's file is used for 5 minutes; at most 4 load at a time
const files = new Map(), queue = []; let busy = 0;
const turn = () => { while (busy < 4 && queue.length) { busy++; queue.shift()().finally(() => { busy--; turn() }) } };
function readNetwork(id) {
  const had = files.get(id); if (had && Date.now() - had.at < 5 * MINUTE) return had.list;
  const list = new Promise((done, fail) => { queue.push(() => fetched(W.network(id)).then(a => done(W.readStations(a))).catch(e => { files.delete(id); fail(e) })); turn() });
  files.set(id, { at: Date.now(), list }); return list;
}
async function drawStations() {
  const mine = ++asked;
  if (!live("stations")) { reports.stations = []; trouble("stations"); return place() }
  const b = map.getBounds(), ids = W.networks([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
  if (!ids) { reports.stations = []; trouble("stations", "Zoom in to see stations."); return place() }
  const got = await Promise.allSettled(ids.map(readNetwork)); if (mine !== asked) return;
  const list = got.flatMap(g => g.value ?? []).filter(s => b.contains([s.lat, s.lon])).sort((x, y) => x.rank - y.rank), failed = got.some(g => g.status === "rejected");
  trouble("stations", failed ? "Some stations could not be loaded." : ""); reports.stations = list; place();
}
// Stations, snow sites and stream gauges share the map: one of each in turn, and none on top of another
const reports = { stations: [], snotel: [], streams: [] };
const FACE = {
  stations(s) {
    const u = W.units(set.metric), wind = s.wind ? `, wind ${s.from !== null ? W.compass(s.from) + " " : ""}${u.wind(s.wind)} ${u.speed}` : "";
    return { name: `${s.name || s.id}: ${u.temp(s.temp)}${wind}`, html: `${s.wind && s.from !== null ? pointer(s.from, s.wind) : ""}<div style="--c:${warmth(s.temp)}">${u.temp(s.temp)}${s.wind ? `<span>${u.wind(s.wind)}</span>` : ""}</div>`, open: () => station(s) };
  },
  snotel(s) { const c = gauges.depthColor(s.inches), dark = /^#(236ec8|0f41a0|5f2da0|912daf|c32da0|e13c6e)$/.test(c); return { name: `${s.name}: ${deepOf(s.inches)} of snow`, html: `<div class="deep${dark ? " dark" : ""}" style="--c:${c}">${deepOf(s.inches, true)}<span>${set.cm ? "cm" : "in"}</span></div>`, open: () => snowSite(s) } },
  streams(s) { const what = gauges.shown(s), sea = what === "level" && gauges.above(s), top = sea ? gauges.high(s) : null, [v, unit] = wet(top === null ? s[what] : Math.abs(top - s.level), what), than = !sea ? "" : top === null ? "elev." : s.level < top ? "below" : "above", f = gauges.FLOOD.find(([k]) => k === s.flood); return { name: `${s.name}: ${v} ${unit}${than && ` ${top === null ? "elevation" : than + " high water"}`}${f ? ", " + f[1].toLowerCase() : ""}`, html: `<div class="flow${than ? " far" : ""}" style="--c:${f?.[2] ?? "#8fd0ff"}">${v}<span>${unit}${than && ` ${than}`}</span></div>`, open: () => stream(s) } },
};
const deepOf = (inches, bare) => Math.round(inches * (set.cm ? 2.54 : 1)) + (bare ? "" : set.cm ? " cm" : " in");
// A river's height or flow in the reader's units: [number, unit]
function wet(v, what) {
  const n = what === "level" ? v * (set.meters ? .3048 : 1) : v * (set.meters ? .0283168 : 1), big = Math.abs(n);
  return [what === "flow" && big >= 1e4 ? +(n / 1000).toPrecision(3) + "k" : big >= 100 ? String(Math.round(n)) : big >= 10 ? n.toFixed(1) : what === "level" ? n.toFixed(set.meters ? 2 : 1) : String(+n.toPrecision(2)), what === "level" ? set.meters ? "m" : "ft" : set.meters ? "m³/s" : "cfs"];
}
function place() {
  spots.clearLayers(); const taken = [], b = map.getBounds(), rows = Object.keys(reports).filter(live).map(k => [k, reports[k].filter(s => b.contains([s.lat, s.lon]))]); if (rows.length) spots.addTo(map); else spots.remove();
  for (let i = 0; rows.some(([, l]) => i < l.length); i++) for (const [k, l] of rows) {
    const s = l[i]; if (!s) continue; const p = map.latLngToContainerPoint([s.lat, s.lon]); if (taken.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 46)) continue; taken.push(p);
    const { name, html, open } = FACE[k](s); L.marker([s.lat, s.lon], { icon: L.divIcon({ className: "spot", html }), title: name, alt: name }).on("click", open).addTo(spots);
  }
}
const askedFor = { snotel: 0, streams: 0 };
async function drawSnow() {
  const mine = ++askedFor.snotel; if (!live("snotel")) { reports.snotel = []; trouble("snotel"); return place() }
  if (map.getZoom() < 6) { reports.snotel = []; trouble("snotel", "Zoom in to see snow stations."); return place() }
  let got; try { got = await hold("snowsites", async () => { const [own, more] = await Promise.all([fetched(gauges.SNOW[0]).catch(() => fetched(gauges.SNOW[1])), fetched(gauges.MORE).catch(() => [])]); return [...gauges.readSnow(own), ...gauges.readMore(more)] }) } catch { if (mine === askedFor.snotel) trouble("snotel", "Snow stations could not be loaded."); return }
  if (mine !== askedFor.snotel) return; trouble("snotel"); reports.snotel = [...got].sort((x, y) => y.ft - x.ft); place();
}
const rivers = new Map();   // each square is used for 10 minutes
function readSquare(id) {
  const had = rivers.get(id); if (had && Date.now() - had.at < 10 * MINUTE) return had.list;
  const list = new Promise((done, fail) => { queue.push(() => fetched(gauges.squareUrl(id)).then(a => done(gauges.readStreams(a))).catch(e => { rivers.delete(id); fail(e) })); turn() });
  rivers.set(id, { at: Date.now(), list }); return list;
}
async function drawStreams() {
  const mine = ++askedFor.streams; if (!live("streams")) { reports.streams = []; trouble("streams"); return place() }
  const zoom = map.getZoom(), [sizes, zeros] = await hold("rivers", async () => { const a = await fetched("rivers.json"); return [gauges.readSizes(a), a.zero ?? {}] }).catch(() => [null, {}]); if (mine !== askedFor.streams) return;
  if (!sizes && zoom < 8) { reports.streams = []; trouble("streams", "Zoom in to see stream gauges."); return place() }
  const b = map.getBounds(), got = await Promise.allSettled(gauges.asked([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom, sizes).map(readSquare)); if (mine !== askedFor.streams) return;
  // The larger the river, the earlier its gauges appear; those in flood from zoom 8 on. Floods go first, then the largest rivers
  const level = s => gauges.FLOOD.findIndex(([k]) => k === s.flood), from = s => sizes ? gauges.fromZoom(sizes, s.id) : 0; reports.streams = got.flatMap(g => g.value ?? []).map(s => gauges.fromZero(s, zeros[s.id])).filter(s => zoom >= from(s) || s.flood && zoom >= 8).sort((x, y) => level(y) - level(x) || from(x) - from(y) || (y.flow ?? 0) - (x.flow ?? 0));
  trouble("streams", got.some(g => g.status === "rejected") ? "Some stream gauges could not be loaded." : ""); place();
}
const drawReports = () => { drawStations(); drawSnow(); drawStreams() };
const popup = (where, body, share = .5) => L.popup({ maxWidth: Math.min(340, innerWidth - 54), minWidth: 200, maxHeight: Math.max(180, innerHeight * share), autoPanPaddingTopLeft: [$("trip").open && innerWidth > 760 ? $("trip").offsetWidth + ($("ways").open ? $("ways").offsetWidth + 12 : 0) + 24 : 12, (innerWidth < 761 ? 112 : 80) + (globalThis.above ?? 0)], autoPanPaddingBottomRight: [60, $("trip").open && innerWidth < 761 ? $("trip").offsetHeight + 30 : 40] }).setLatLng(where).setContent(body).openOn(map);
function station(s) {
  tap++;
  const u = W.units(set.metric), rows = [], add = (a, b) => rows.push(el("dt", { textContent: a }), el("dd", { textContent: b })), title = el("h2", { textContent: s.name || s.id });
  if (s.wind !== null) add("Wind", s.wind ? `${s.from !== null ? W.compass(s.from) + " " : ""}${u.wind(s.wind)} ${u.speed}${s.gust ? `, gusts ${u.wind(s.gust)}` : ""}` : "Calm");
  if (s.dew !== null) add("Dew point", u.temp(s.dew)); if (s.sees !== null) add("Visibility", u.sees(s.sees)); if (s.pressure !== null) add("Pressure", `${s.pressure.toFixed(0)} mb`); if (s.high !== null && s.low !== null) add("Today", `${u.temp(s.low)} to ${u.temp(s.high)}`);
  popup([s.lat, s.lon], el("div", { className: "pop" }, title, el("div", { className: "big", textContent: u.temp(s.temp) + u.degree.slice(1) }), el("div", { textContent: s.sky }), el("dl", {}, ...rows), el("p", { className: "soft", textContent: `${s.kind} ${s.id}, reported at ${clock(s.time)}` })));
}

// ---- The plot of a snow site or a stream gauge: what was measured, what is forecast (dashed) and the flood stages near them
function plotted({ was, next = [], stages = [], least, floor = -Infinity, base = null, ladder = false, say }) {   // base: where the graph begins, if not near its lowest value; ladder: all stages, not only the next one above
  const { svg } = window.shared, W_ = 300, H = 150, left = 34, right = 6, top = 8, foot = 18, all = [...was, ...next], vals = all.map(p => p[1]), high = Math.max(...vals), above = stages.find(s => s.at > high);
  const shown = stages.filter(s => ladder || s.at <= high || s === above); let lo = Math.min(...vals), hi = Math.max(high, ...shown.map(s => s.at)); const pad = Math.max((hi - lo) * .08, (least - (hi - lo)) / 2, 0); lo = base ?? Math.max(floor, lo - pad); hi += pad; if (hi - lo < least) hi = lo + least;
  const t0 = all[0][0], t1 = Math.max(all.at(-1)[0], t0 + 36e5), x = t => left + (t - t0) / (t1 - t0) * (W_ - left - right), y = v => H - foot - (v - lo) / (hi - lo) * (H - foot - top), box = svg("svg", { viewBox: `0 0 ${W_} ${H}`, role: "img" }), text = (x, y, s, at = {}) => { const e = svg("text", { x, y, ...at }); e.textContent = s; return e };
  const rough = (hi - lo) / 4, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map(k => k * ten).find(k => k >= rough * .999);
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi; k++) { const v = k * step; box.append(svg("line", { x1: left, x2: W_ - right, y1: y(v), y2: y(v), class: "grid" }), text(left - 4, y(v) + 3, +v.toFixed(3), { "text-anchor": "end" })) }
  const days = (t1 - t0) / 864e5, every = days > 9 ? 2 : 1, d = new Date(t0); d.setHours(24, 0, 0, 0);
  for (let i = 0; +d < t1; d.setDate(d.getDate() + 1), i++) { box.append(svg("line", { x1: x(+d), x2: x(+d), y1: top, y2: H - foot, class: "grid" })); if (i % every === 0 && x(+d) < W_ - 26) box.append(text(x(+d) + 2, H - 5, d.toLocaleDateString([], { weekday: "short" }))) }
  let named = Infinity; for (const s of [...shown].sort((a, b) => a.at - b.at)) { box.append(svg("line", { x1: left, x2: W_ - right, y1: y(s.at), y2: y(s.at), stroke: s.color, "stroke-width": 1.4 })); if (named - y(s.at) >= 10) { box.append(text(left + 3, y(s.at) - 3, s.name)); named = y(s.at) } }
  const path = (line, gap) => line.map(([t, v], i) => `${i && t - line[i - 1][0] <= gap ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  if (next.length) box.append(svg("path", { d: path(was.length ? [was.at(-1), ...next] : next, 864e5), class: "level ahead" }), svg("line", { x1: x(Date.now()), x2: x(Date.now()), y1: top, y2: H - foot, class: "mark", "stroke-dasharray": "2 3" }));
  box.append(svg("path", { d: path(was, 12 * 36e5), class: "level" }));
  const dot = svg("circle", { r: 3.5, class: "way", visibility: "hidden" }), idle = `${next.length ? "Dashed: forecast. " : ""}Touch the graph for a value.`, line = el("p", { className: "soft", textContent: idle }); box.append(dot);
  const at = e => { const r = box.getBoundingClientRect(), t = t0 + ((e.clientX - r.left) / r.width * W_ - left) / (W_ - left - right) * (t1 - t0), p = all.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a); dot.setAttribute("cx", x(p[0])); dot.setAttribute("cy", y(p[1])); dot.setAttribute("visibility", "visible"); line.textContent = `${new Date(p[0]).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}: ${say(p[1])}${next.includes(p) ? " forecast" : ""}` };
  box.addEventListener("pointermove", at); box.addEventListener("pointerdown", at); box.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { dot.setAttribute("visibility", "hidden"); line.textContent = idle } });
  return el("div", { className: "plot" }, box, line);
}
const facts = rows => el("dl", {}, ...rows.filter(Boolean).flatMap(([a, b]) => [el("dt", { textContent: a }), el("dd", { textContent: b })]));
const signed = (v, say) => { const t = say(Math.abs(v)); return (parseFloat(t) ? v > 0 ? "+" : "−" : "") + t };
// The popup opens at once with the latest reading; the plot follows
function opened(s, big, under, load) {
  tap++; const wait = el("div", { className: "plot wait" }, el("p", { className: "soft", textContent: "Loading graph…" })), shown = popup([s.lat, s.lon], el("div", { className: "pop" }, el("h2", { textContent: s.name }), el("div", { className: "big", textContent: big }), ...under, wait), .7);
  load().catch(() => [el("p", { className: "soft", textContent: "The graph could not be loaded." })]).then(parts => { wait.replaceWith(...parts); if (map.hasLayer(shown)) shown.update() });
}
function snowSite(s) {
  const k = set.cm ? 2.54 : 1, unit = set.cm ? " cm" : " in", u = W.units(set.metric), high = W.units(set.meters);
  if (s.from) return opened(s, deepOf(s.inches), [], async () => [facts([["Source", gauges.sourceOf(s)], ["Elevation", high.height(s.ft)]]), el("p", { className: "soft", textContent: `Snow depth, reported at ${clock(s.time)}.${s.from === "nws" ? " Not checked." : ""}` })]);
  opened(s, deepOf(s.inches), [], () => hold(`snow ${s.name} ${s.lat}`, async () => { const at = gauges.readSite(await fetched(gauges.siteUrl(s.name)), s); if (!at) throw Error("no site"); return { ...gauges.readWeek(await fetched(gauges.weekUrl(at.id)), at.zone), id: at.id } }).then(w => {
    const say = v => Math.round(v) + unit, day = gauges.change(w.depth, 24), week = gauges.change(w.depth, 162);
    return [w.depth.length > 1 ? plotted({ was: w.depth.map(([t, v]) => [t, v * k]), least: 8 * k, floor: 0, say }) : el("p", { className: "soft", textContent: "No depths in the last week." }), facts([day !== null && ["Last 24 hours", signed(Math.round(day * k), v => v + unit)], week !== null && ["Last 7 days", signed(Math.round(week * k), v => v + unit)], w.water !== null && ["Water in the snow", set.cm ? Math.round(w.water * 25.4) + " mm" : w.water.toFixed(1) + " in"], w.temp !== null && ["Temperature", u.temp(w.temp)], ["Source", gauges.sourceOf(s, w.id)], ["Elevation", high.height(s.ft)]]), el("p", { className: "soft", textContent: `Snow depth, reported at ${clock(s.time)}` })];
  }));
}
function stream(s) {
  const what = gauges.shown(s), high = gauges.above(s), near = gauges.high(s), say = kind => v => wet(v, kind).join(" "), f = gauges.FLOOD.find(([k]) => k === s.flood);
  opened(s, what === "level" && near !== null ? `${say("level")(Math.abs(near - s.level))} ${s.level < near ? "below" : "above"} high water` : say(what)(s[what]) + (what === "level" && high ? " elevation" : ""), f ? [el("div", { textContent: f[1] })] : [], () => hold(`stream ${s.id}`, async () => gauges.readFlow(await Promise.all(gauges.flowUrls(s).map((q, i) => i ? fetched(q).catch(() => null) : fetched(q))), s.zero === undefined ? s.stages : s.stages?.map(v => v === null ? null : v + s.zero))).then(r => {
    if (s.zero !== undefined && r.what === "level") r = gauges.lower(r, s.zero);
    const k = r.what === "level" ? set.meters ? .3048 : 1 : set.meters ? .0283168 : 1, of = l => l.map(([t, v]) => [t, v * k]), tell = say(r.what), day = gauges.change(r.was, 24), peak = r.next.length ? r.next.reduce((a, b) => b[1] > a[1] ? b : a) : null, size = Math.max(0, ...r.was.map(p => p[1])), later = peak && r.stages.findLast(q => peak[1] >= q.at), all = [...r.was, ...r.next].map(p => p[1]), from = gauges.bottom(r.what, Math.min(...all), Math.max(...all, ...r.stages.map(q => q.at)));
    return [r.was.length + r.next.length > 1 ? plotted({ was: of(r.was), next: of(r.next), stages: r.stages.map(q => ({ ...q, at: q.at * k })), least: r.what === "level" ? .5 * k : Math.max(size * .1, 1) * k, ladder: r.what === "level", base: from === null ? null : from * k, say: v => tell(v / k) }) : el("p", { className: "soft", textContent: "No readings in the last 5 days." }),
      facts([high && ["Water level", `${say("level")(s.level)} elevation`], near !== null && [s.level < near ? "Below high water by" : "Above high water by", say("level")(Math.abs(near - s.level))], what === "level" && s.flow !== null && ["Flow", say("flow")(s.flow)], day !== null && ["Last 24 hours", signed(day, tell)], peak && ["Forecast high", `${tell(peak[1])}, ${new Date(peak[0]).toLocaleString([], { weekday: "short", hour: "numeric" })}${later ? ` (${later.name.toLowerCase()})` : ""}`], ...r.stages.map(q => [q.name, tell(q.at)])]),
      el("p", { className: "soft" }, `${r.what !== "level" ? "Flow" : high ? "Height above sea level, as lakes and some rivers are measured. Not the depth of the water" : s.zero === undefined ? "Height at the gauge, not the depth of the water" : s.land === "US" ? `Height above the gauge's zero, which is at ${say("level")(s.zero)} elevation. Not the depth of the water` : "Height above the lowest level on record. Not the depth of the water"}. Reported at ${clock(s.time)}. `, el("a", { href: gauges.flowPage(s), target: "_blank", rel: "noopener", textContent: s.land === "US" ? "NOAA's page" : "Canada's page" }))];
  }));
}

// ---- Warnings at a point
const BAR = ["#90b3a4", "#f2d94e", "#ffb02e", "#ff7a2f", "#ff4d4d"], day = t => new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
let tap = 0;
/** { list, failed }: each country answers apart, and a failure is said, as it must never look like "no warnings" */
async function warningsAt(lat, lng) {
  const url = W.atPoint(lat, lng), us = fetch(url.us, { signal: AbortSignal.timeout(25000) }).then(async r => { if (r.status === 404 && offline.off()) return null; if (r.status === 400) { const a = await r.json(); if (/out of bounds/.test(a.detail)) return null; throw Error("400") } if (!r.ok) throw Error(r.status); return W.readUS(await r.json()) });   // null: not in the US
  const [a, c] = await Promise.allSettled([us, lat > 41.5 ? fetched(url.canada).then(x => W.readCanada(x)) : []]), failed = [a.status === "rejected" && "US", c.status === "rejected" && "Canadian"].filter(Boolean);
  return { list: W.sorted([...(a.value ?? []), ...(c.value ?? [])]), failed: failed.length ? offline.off() ? "Warnings for this spot need a connection." : `${failed.join(" and ")} warnings could not be loaded. Try again.` : "" };
}
function warningBox(w, open, moved) {
  const words = el("details", { className: "alert", open }, el("summary", { textContent: w.title }), el("small", { textContent: `${w.from > Date.now() ? "From " + day(w.from) + ". " : ""}${w.until ? "Until " + day(w.until) + ". " : ""}${w.by}` }), ...[w.headline, w.text, w.advice].filter(Boolean).map(t => el("p", { className: "words", textContent: t })));
  words.style.setProperty("--c", BAR[w.hard]); words.ontoggle = moved; return words;
}
/** The warnings for a spot's forecast, as soon as they are there. Empty when there are none */
function warnedHere(lat, lng, moved = () => { }) {
  const box = el("div", { className: "warned" }); hold(`warned ${lat.toFixed(3)} ${lng.toFixed(3)}`, async () => { const got = await warningsAt(lat, lng); if (got.failed) setTimeout(() => held.delete(`warned ${lat.toFixed(3)} ${lng.toFixed(3)}`)); return got }).then(({ list, failed }) => { box.replaceChildren(...list.map(w => warningBox(w, false, moved)), ...(failed ? [el("p", { className: "soft", textContent: failed })] : [])); moved() }); return box;
}
// Whether a tap is on a color of the pictures: then its popup opens at once. Anywhere else it opens only if there turns out to be something to say
function onColor({ x, y }) {
  const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  for (const i of map.getPane("warnings").querySelectorAll("img")) { const b = i.getBoundingClientRect(), m = $("map").getBoundingClientRect(); try { c.drawImage(i, -(x + m.left - b.left) * i.naturalWidth / b.width, -(y + m.top - b.top) * i.naturalHeight / b.height) } catch { } }
  return c.getImageData(0, 0, 1, 1).data[3] > 0;
}
// The hand turns into a pointer where a click has something to open: on a warning's color or in an avalanche area
let hoverAt = null, hoverWait = 0; const pointing = on => $("map").classList.toggle("over", on);
map.on("mousemove", e => { hoverAt = e; hoverWait ||= setTimeout(() => { hoverWait = 0; if (!hoverAt) return; const { lat, lng } = hoverAt.latlng.wrap(); pointing(set.mode === "now" && (live("avalanche") && !!shared.avalancheHere?.(lat, lng) || live("warnings") && onColor(hoverAt.containerPoint))) }, 60) });
map.on("mouseout", () => { hoverAt = null; pointing(false) });
map.on("click", async e => {
  const mine = ++tap; if (set.mode !== "now") return;
  const { lat, lng } = e.latlng.wrap(), avy = live("avalanche") ? shared.avalanche(lat, lng, () => p?.update()) : null; let p = null; if (!live("warnings")) { if (avy) p = popup(e.latlng, el("div", { className: "pop" }, avy), .6); return }
  const body = el("div", { className: "pop" }, el("h2", { textContent: "Warnings here" }), el("p", { textContent: "Loading…" }));
  if (avy) body.prepend(avy); if (avy || onColor(e.containerPoint)) p = popup(e.latlng, body, avy ? .6 : .5);
  const { list, failed } = await warningsAt(lat, lng); if (mine !== tap) return; const parts = list.map(w => warningBox(w, list.length === 1, () => p?.update()));
  if (failed) parts.push(el("p", { className: "soft", textContent: failed })); else if (!list.length && !p) return; else if (!list.length) parts.push(el("p", { textContent: "No warnings at this spot." }));
  body.replaceChildren(...(avy ? [avy] : []), ...(avy && !list.length && !failed ? [] : [el("h2", { textContent: "Warnings here" })]), ...parts); p ? p.update() : p = popup(e.latlng, body);
});

// ---- Color keys
const swatch = c => { const i = el("i"); i.style.background = c; return i };
function radarKey() {
  low();
  $("radarkey").replaceChildren(set.kind === "type"
    ? el("div", { className: "key types" }, ...[["Rain", "rain"], ["Mix", "mix"], ["Snow", "snow"], ["Freezing rain", "freezing"], ["Hail", "hail"]].map(([t, k]) => [t, ...(k === "hail" ? [0] : [0, 3, 5, 8, 10, 13]).map(i => `rgb(${W.SHADES[k][i]})`)]).map(([t, ...c]) => el("span", {}, el("u", {}, ...c.map(swatch)), t)), el("span", {}, swatch(""), "No radar"))
    : el("div", { className: "key" }, ...[["#98cbff", .1], ["#0098ff", 1], ["#00ff66", 2], ["#00cb00", 4], ["#009800", 8], ["#006600", 12], ["#ffff00", 16], ["#ffcb00", 24], ["#ff9800", 32], ["#ff6600", 50], ["#ff0000", 64], ["#ff0098", 100]].map(([c, mm]) => el("span", {}, swatch(c), String(set.cm ? mm : +(mm / 25.4).toFixed(mm < 1 ? 3 : mm < 13 ? 2 : 1)).replace(/^0\./, "."))), el("span", { textContent: set.cm ? "mm/h" : "in/h" })));
  const last = $("radarkey").querySelector(".types span:last-child i"); if (last) last.className = "none";
}
function lightKey() {
  $("lightkey").hidden = !live("lightning"); if (!live("lightning")) return;
  $("lightkey").replaceChildren(el("div", { className: "key types" }, el("span", {}, ...[[1, 13], [5, 17], [10, 22]].map(([n, size]) => { const e = el("em"); e.innerHTML = `<svg viewBox="-10 -14 20 28" width="${size * .72}" height="${size}" aria-hidden="true"><path d="M3-12L-7 2h5l-3 10L7-3H1.5z" fill="${lightColor(n)}"/></svg>`; return e }), "Few to many lightning strikes"), el("span", { textContent: struck ? `15 minutes to ${clock(struck)}` : "Loading…" })));
}

// ---- Controls
// A row of buttons of which one is chosen
function choice(id, options, key, then) {
  const paint = () => [...$(id).children].forEach((b, i) => b.setAttribute("aria-pressed", options[i][0] === set[key]));
  $(id).replaceChildren(...options.map(([value, textContent]) => el("button", { textContent, onclick() { if (set[key] === value) return; set[key] = value; paint(); keep(); then() } }))); paint();
}
const newRadar = () => { radarKey(); times = []; area = null; radarTimes() };
const newUnits = () => { radarKey(); skyKey(); recentKey(); depthKey(); drawReports(); map.closePopup(); document.dispatchEvent(new Event("units")) };
choice("unit", [[false, "°F, mph"], [true, "°C, km/h"]], "metric", newUnits); choice("highs", [[false, "Feet"], [true, "Meters"]], "meters", newUnits); choice("falls", [[false, "Inches"], [true, "cm, mm"]], "cm", newUnits);
choice("kind", [["type", "Type"], ["rate", "Rate"]], "kind", newRadar); const spans = () => { if (!live("satellite") && set.hours > 3) set.hours = 3; choice("span", (live("satellite") ? [1, 3, 6, 12, 24] : [1, 3]).map(h => [h, h + " h"]), "hours", newRadar) }; spans();
const longer = () => choice("long", LONG[set.what].map(h => [h, h + " h"]), set.what, recent);
choice("what", [["rain", "Rain"], ["snow", "Snow"], ["hail", "Hail"]], "what", () => { longer(); recent() }); longer();
function skyKey() {
  $("skylist").replaceChildren(...(chilled() ? [el("span", { textContent: "Cloud tops" }), ...[-32, -42, -52, -62, -72].map(t => el("span", {}, swatch(`rgb(${W.topColor(t).slice(0, 3).map(Math.round)})`), String(set.metric ? t : Math.round(t * 1.8 + 32)))), el("span", { textContent: set.metric ? "°C" : "°F" })] : [["#8fc0f5", "Low cloud or fog at night"], ["#f0a040", "City lights"]].map(([c, t]) => el("span", {}, swatch(c), t))));
}
// What the loop shows has changed: the radar, the satellite, both or neither
function loopPanel() { spans(); $("radar").hidden = !looping(); $("kind").hidden = $("radarkey").hidden = !live("radar"); $("skykey").hidden = !live("satellite") }
function loop() {
  loopPanel(); if (!looping()) stop();
  if (!live("radar")) { clearShots(); old.forEach(q => q.remove()); old = []; front?.remove(); front = null; cover?.remove(); cover = null; trouble("radar") }
  if (!live("satellite")) { clearSky(true); trouble("satellite") }
  times = []; area = null; radarTimes();
}
const DRAW = { recent, depth, radar: loop, satellite: loop, fronts() { frontKey(); frontShown = undefined; drawFronts() }, warnings: drawWarnings, stations: drawStations, snotel: drawSnow, streams: drawStreams, lightning() { lightKey(); drawLightning() }, avalanche() { window.shared?.drawAvalanche?.() }, air: airLayer };
const repaint = {};   // recent precipitation and snow depth both cover the map: one at a time
const KINDS = [["Sky", { radar: "Radar", satellite: "Satellite", lightning: "Lightning", fronts: "Fronts" }], ["Snow and rain", { recent: "Recent precip", depth: "Snow depth" }], ["Hazards", { warnings: "Warnings", avalanche: "Avalanche", air: "Air quality" }], ["Reports", { stations: "Stations", snotel: "Snow stations", streams: "Stream gauges" }]];
const listed = () => { const on = KINDS.flatMap(([, own]) => Object.entries(own)).filter(([k]) => set.on[k]).map(([, name]) => name); $("lnames").textContent = on.join(", ") || "None" };
const layerList = open => { $("llist").hidden = !open; $("lopen").setAttribute("aria-expanded", open) };
for (const [title, own] of KINDS) $("llist").append(el("div", { role: "group", ariaLabel: title }, el("small", { textContent: title }), el("div", { className: own.recent ? "switch" : "picks" }, ...Object.entries(own).map(([k, textContent]) => {
  const paint = () => { b.setAttribute("aria-pressed", !!set.on[k]); if (k === "avalanche") $("ahavy").setAttribute("aria-pressed", !!set.on[k]); if (k === "radar" || k === "satellite") loopPanel(); listed(); low() }; repaint[k] = paint;
  const b = el("button", { textContent, onclick() { set.on[k] = !set.on[k]; const other = { recent: "depth", depth: "recent" }[k]; if (set.on[k] && set.on[other]) { set.on[other] = false; repaint[other](); DRAW[other]() } keep(); paint(); DRAW[k]() } }); b.dataset.k = k; return b;
}))));
for (const k in repaint) repaint[k]();
$("lopen").onclick = () => { menu(false); layerList($("llist").hidden) }; map.on("mousedown touchstart", () => layerList(false)); document.addEventListener("mode", () => layerList(false));
addEventListener("keydown", e => { if (e.key === "Escape" && !$("llist").hidden) { layerList(false); $("lopen").focus() } });
$("in").onclick = () => map.zoomIn(); $("out").onclick = () => map.zoomOut(); $("info").onclick = () => $("about").showModal(); $("aboutclose").onclick = () => $("about").close();
$("about").onclick = e => { if (e.target === $("about")) $("about").close() };
// On phones the map buttons sit above the lower panel, and as much lower as they need when it is tall
const lift = () => { for (const id of ["side", "menu"]) document.body.style.setProperty("--" + id, Math.max(8, Math.min($("low").offsetHeight + 30, innerHeight - 114 - (globalThis.above ?? 0) - $(id).offsetHeight)) + "px") }, lifts = new ResizeObserver(lift); for (const id of ["low", "side", "menu"]) lifts.observe($(id)); addEventListener("resize", lift);
const menu = open => { $("menu").hidden = !open; $("more").setAttribute("aria-expanded", open) }; $("more").onclick = () => { layerList(false); menu($("menu").hidden) }; map.on("mousedown touchstart", () => menu(false));
$("keys").onclick = () => { set.keys = !set.keys; keep(); low() };
choice("airwhat", [["aqi", "AQI"], ["smoke", "Smoke"]], "air", () => { airLayer(); document.dispatchEvent(new Event("air")) });
// On phones the row of forecast maps slides sideways; its end fades as long as there is more
const rows = [$("aheads")], edges = () => rows.forEach(r => r.classList.toggle("end", r.scrollLeft + r.clientWidth >= r.scrollWidth - 4)); rows.forEach(r => { r.onscroll = edges; r.addEventListener("click", e => e.target.closest("button")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" })) }); map.on("resize", edges);
document.addEventListener("mode", () => { rows.forEach(r => { const on = r.querySelector("[aria-pressed=true]"); if (on) r.scrollLeft = on.offsetLeft - r.offsetLeft - 60 }); edges() });
// The Android app: the map fills the screen, and buttons and windows keep clear of the camera and the status bar. The app calls this when the room changes. Its first versions could not, and until 1.18 the status bar was always hidden
const whole = !!offline.app?.top; function cameraRoom(top, left = 0, right = 0) { for (const [k, px] of Object.entries({ up: top, lt: left, rt: right })) document.documentElement.style.setProperty("--" + k, px + "px"); globalThis.above = top; lift() }
if (whole) { document.body.classList.add("whole"); cameraRoom(offline.app.top(), offline.app.left(), offline.app.right()); if (offline.app.under) { offline.app.under(); document.body.classList.add("under") } else offline.app.full(true) }
// Full screen, on phones: only the map. The app hides the bars of the phone too, browsers do where they can
const bare = on => {
  document.body.classList.toggle("bare", on); $("bare").setAttribute("aria-pressed", on); $("bare").setAttribute("aria-label", on ? "Leave full screen" : "Full screen"); $("bare").title = on ? "Leave full screen" : "Full screen"; menu(false);
  if (whole && !offline.app.under) return; if (offline.app?.full) offline.app.full(on); else if (on) document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => { }); else if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
};
$("bare").onclick = () => bare(!document.body.classList.contains("bare")); document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && document.body.classList.contains("bare")) bare(false) });
let me = null;
$("where").onclick = () => { trouble("place", "Finding your location…"); map.locate({ setView: true, maxZoom: Math.max(10, map.getZoom()), enableHighAccuracy: true, maximumAge: 30000, timeout: 40000 }) };   // by GPS, as there may be no signal for anything else
map.on("locationfound", e => { trouble("place"); me?.remove(); me = L.circleMarker(e.latlng, { radius: 7, color: "#fff", weight: 2, fillColor: "#3fdc97", fillOpacity: 1, interactive: false }).addTo(map) });
map.on("locationerror", () => { trouble("place", "Your location is not available."); setTimeout(() => trouble("place"), 6000) });

let settle; const moved = () => { clearTimeout(settle); settle = setTimeout(() => { const c = map.getCenter().wrap(); set.at = [+c.lat.toFixed(4), +c.lng.toFixed(4), map.getZoom()]; keep(); redraw(); drawWarnings(); drawReports(); drawLightning(); drawFronts(); if (live("recent")) drawRecent(); if (live("depth")) drawDepth(); if (live("air")) drawAir() }, 350) };
map.on("moveend resize", moved);
choice("look", [["color", "Color"], ["cold", "Infrared"]], "sky", () => { skyKey(); clearSky(true); times = live("radar") ? times : []; area = null; radarTimes() }); skyKey(); radarKey(); lightKey(); icon(); radarTimes(); drawWarnings(); drawReports(); drawLightning(); frontKey(); drawFronts(); recent(); depth();
// New data, only while someone is looking
let last = Date.now(); const fresh = () => { last = Date.now(); radarTimes(); drawWarnings(); drawReports(); drawLightning(); if (set.mode === "now") drawFronts(); DRAW.avalanche(); if (live("recent")) drawRecent(); if (live("depth")) drawDepth(); if (live("air")) drawAir() };
setInterval(() => { if (!document.hidden && Date.now() - last > 2.9 * MINUTE) fresh() }, 20e3);
document.addEventListener("connection", () => { if (offline.off()) return; fresh(); setTimeout(() => { if (troubles.size) fresh() }, 8000) });   // the first tries may come too early
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - last > 2 * MINUTE) fresh(); if (document.hidden) stop() });
