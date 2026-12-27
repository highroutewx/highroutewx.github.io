// What lies under the weather: the base maps and their menu, and roads, names and contour lines over the pictures. The same choices as in Snow Stake
"use strict";
(() => {
const DAY = 864e5, SENTINEL = "https://planetarycomputer.microsoft.com/api/", sheet = (url, more) => L.tileLayer(url, { zIndex: 1, maxZoom: 20, maxNativeZoom: 16, ...more });   // the map zooms in further than the pictures go: there they are enlarged
for (const k of ["features", "contours", "paths"]) if (set[k] === undefined) set[k] = true;
// Aerial photos of the states, 1 to 2 feet a pixel: drawn by the server for each square, so only where the ready squares end. On fine screens at twice the size
const fine = devicePixelRatio > 1, box = ({ x, y, z }) => { const r = 20037508.342789, s = 2 * r / 2 ** z; return [x * s - r, r - (y + 1) * s, (x + 1) * s - r, r - y * s].join() };
const sharp = () => sheet("https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP_plus/ImageServer/exportImage?bbox={box}&bboxSR=3857&imageSR=3857&size={px},{px}&format=jpg&f=image", { box, px: fine ? 512 : 256, zIndex: 3, minZoom: fine ? 16 : 17, maxNativeZoom: fine ? 18 : 19, updateWhenZooming: false, bounds: [[24, -125], [49.4, -66.5]], attribution: "USDA NAIP, GeoPlatform" });
const BASE = {
  terrain: ["Terrain", () => [sheet("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { className: "gray", maxNativeZoom: 17, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' })]],
  usgs: ["USGS topo", () => [sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", { attribution: "USGS The National Map" })]],
  photo: ["Satellite", () => [sheet("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", { maxNativeZoom: 15, attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX (Copernicus Sentinel data 2016)' }),
    sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}", { zIndex: 2, minZoom: 10, bounds: [[24, -125], [49.4, -66.5]], attribution: "USGS The National Map" }), sharp()]],
  snow: ["Recent satellite", () => []] };
if (!BASE[set.base]) set.base = "terrain";
const pictures = () => !offline.off() && (set.base === "photo" || set.base === "snow"), ground = L.layerGroup().addTo(map);

// ---- Recent pictures: Sentinel-2 passes with little cloud in the 45 days up to the chosen one, newest first, over NASA's daily picture
const day = el("select"), dayNote = el("p", { className: "soft", role: "status" }), dayRow = el("div", { className: "row" }, el("label", {}, "Up to ", day), dayNote);
for (let n = 1; n <= 10; n++) { const d = new Date(Date.now() - n * DAY); day.append(new Option(d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }), d.toISOString().slice(0, 10))) }   // today's picture is not finished
const shot = el("div", { id: "shot", hidden: true }), daily = () => day.selectedOptions[0].textContent, dated = (note, date) => { dayNote.textContent = note; if (date) shot.textContent = "Picture: " + date; shot.hidden = set.base !== "snow" || !shot.textContent };
const corner = L.control({ position: innerWidth > 760 ? "bottomright" : "topleft" }); corner.onAdd = () => shot; corner.addTo(map);
const ask = async (path, body) => { const r = await fetch(SENTINEL + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) }); if (!r.ok) throw Error(r.status); return r.json() };
const passes = () => ({ collections: ["sentinel-2-l2a"], "filter-lang": "cql2-json", sortby: [{ field: "datetime", direction: "desc" }], filter: { op: "and", args: [{ op: "=", args: [{ property: "collection" }, "sentinel-2-l2a"] },
  { op: "anyinteracts", args: [{ property: "datetime" }, { interval: [new Date(Date.parse(day.value) - 45 * DAY).toISOString().slice(0, 10) + "T00:00:00Z", day.value + "T23:59:59Z"] }] }, { op: "<=", args: [{ property: "eo:cloud_cover" }, 40] }] } });
let asked = 0, dateAsked = 0;
async function recentPictures() {
  const mine = ++asked; dayNote.textContent = ""; ground.clearLayers();
  ground.addLayer(sheet(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${day.value}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`, { maxNativeZoom: 9, attribution: "Daily images: NASA EOSDIS GIBS" }));
  try {
    const { searchid } = await ask("data/v1/mosaic/register", passes()); if (mine !== asked) return;
    ground.addLayer(sheet(`${SENTINEL}data/v1/mosaic/${searchid}/tiles/WebMercatorQuad/{z}/{x}/{y}?collection=sentinel-2-l2a&assets=B04&assets=B03&assets=B02&nodata=0&format=png&rescale=1000,12000&color_formula=Gamma+RGB+1.6`, { zIndex: 2, minZoom: 9, maxNativeZoom: 14, updateWhenZooming: false, attribution: 'Contains modified Copernicus Sentinel data, via <a href="https://planetarycomputer.microsoft.com">Microsoft Planetary Computer</a>' })); pictureDate();
  } catch { if (mine === asked) dated("Sharp pictures could not be loaded. Showing NASA’s daily picture.", daily()) }
}
async function pictureDate() {   // when the picture in the middle of the map was taken
  if (set.base !== "snow") return; const n = ++dateAsked; if (map.getZoom() < 9) return dated("Zoom in for sharper pictures.", daily());
  const c = map.getCenter().wrap();
  try {
    const { features: [f] } = await ask("stac/v1/search", { ...passes(), intersects: { type: "Point", coordinates: [c.lng, c.lat] }, limit: 1 }); if (n !== dateAsked) return;
    const taken = f && new Date(f.properties.datetime).toLocaleDateString([], { month: "short", day: "numeric" }); taken ? dated(`Map center: taken about ${taken}.`, "about " + taken) : dated("No clear sharp picture here in the last 45 days.", daily());
  } catch { if (n === dateAsked) dated("", daily()) }
}
day.onchange = recentPictures;

// ---- Trails and roads, stronger than the maps show them, in the same dark ink and white: trails as short dark dashes on white, trails and dirt roads for motor vehicles as long dashes with dots between, roads as white with dark edges.
// From OpenFreeMap's tiles, which have trails from zoom 12 and all of them at 14. Under the names that lie over the pictures (features.js), which has roads of its own
map.createPane("paths").style.cssText = "z-index:342;pointer-events:none";
const INK = "#1c1f22", SHUT = "#747b81", TRAILS = new Set(["path", "footway", "bridleway", "cycleway", "steps", "track"]), ROADS = { service: [1.6, 15, .7], minor: [2.2, 13, .8], tertiary: [3, 12, 1.8], secondary: [3.4, 12, 1.9], primary: [4, 12, 2], trunk: [4.4, 12, 2], motorway: [4.8, 12, 2] }, squares = new Map(), trail = t => TRAILS.has(t.kind) && t.kind !== "track", shut = t => TRAILS.has(t.kind) && t.slow >= 4; let planet = null;   // shut: private, or closed to the public. ROADS: the width at zoom 14, the first zoom, and how strong the edges are
const walks = (z, x, y) => {   // the trails and roads of one tile; the last ones are kept
  const k = `${z}/${x}/${y}`; let q = squares.get(k); if (q) { squares.delete(k); squares.set(k, q); return q }
  q = (async () => { const url = (await (planet ??= fetched("https://tiles.openfreemap.org/planet").catch(e => { planet = null; throw e }))).tiles[0], r = await fetch(url.replace("{z}", z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return []; if (!r.ok) throw Error(r.status); const b = await r.arrayBuffer(), all = trails.read(b, x, y, 0, true).filter(t => TRAILS.has(t.kind) ? t.slow < 4 || !/^(footway|steps)$/.test(t.kind) : ROADS[t.kind] && t.level >= 0);
    if (z === 14 && all.some(shut)) { const names = trails.read(b, x, y, 0, true, true), of = list => list.flatMap(t => trails.called(t, names)), closed = of(all.filter(shut)), both = new Set(closed.map(n => n.name)); both.delete(""); all.names = [...closed.map(n => ({ ...n, shut: true })), ...of(all.filter(t => TRAILS.has(t.kind) && !shut(t))).filter(n => both.has(n.name))] }   // and the open pieces of the same name
    return all })();
  q.catch(() => squares.delete(k)); squares.set(k, q); if (squares.size > 150) squares.delete(squares.keys().next().value); return q;
};
// The motorized trails of a tile of zoom 12, in the US. The trails are drawn first, and again when these are here
const nets = new Map(), motors = (x, y) => {
  const k = `${x}/${y}`; let q = nets.get(k); if (q) return q; const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 4096))) * 180 / Math.PI, lon = x / 4096 * 360 - 180; if (offline.off() || lat < 24 || lat > 49.1 && lon > -130 || lon > -66) return null;
  const again = () => setTimeout(() => nets.delete(k), 60e3);   // one source alone is better than none
  q = Promise.allSettled(trails.motorUrls(12, x, y).map(async u => { const a = await fetched(u); trails.motorNet([a]); return a })).then(got => { if (got.some(g => g.reason)) again(); return trails.motorNet(got.flatMap(g => g.value ?? [])) }); nets.set(k, q); if (nets.size > 60) nets.delete(nets.keys().next().value); return q;
};
// The names of the closed ones, with "(no access)" behind them. Over pictures features.js writes them among its own; the other maps have their names in them, so there the old one is wiped away first
const GRAY = "grayscale(1) brightness(.92)", NOTE = "(no access)", noted = name => name ? `${name} ${NOTE}` : NOTE;
const writer = el("canvas").getContext("2d"), FONT = '11px "Noto Sans", "DejaVu Sans", Verdana, sans-serif';
function letters(list, size, places) {   // where each letter goes along the lines, in a square of that size: at most one label for every 350 pixels, on the straightest piece there. list: [{ text, line: [[x, y], …] }]
  writer.font = FONT; const out = [];
  for (const { text, line } of list) {
    const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const total = at.at(-1), widths = [...text].map(c => writer.measureText(c).width), long = widths.reduce((a, b) => a + b, 0); if (total < long + 8) continue;
    const spot = d => { let a = 0, b = at.length - 1; while (b - a > 1) { const m = a + b >> 1; at[m] <= d ? a = m : b = m } const t = (d - at[a]) / (at[b] - at[a] || 1); return [line[a][0] + t * (line[b][0] - line[a][0]), line[a][1] + t * (line[b][1] - line[a][1])] };
    const parts = Math.max(1, Math.floor(total / 350));
    for (let part = 0; part < parts; part++) {
      let best = null; const from = Math.max(4, total * part / parts), to = Math.min(total - long - 4, total * (part + 1) / parts - long / 2);
      for (let s = from; s <= to; s += 6) {
        const [a, b] = [spot(s), spot(s + long)], back = b[0] < a[0], set = []; let d = back ? s + long : s, turn = 0, ok = true, last = null;
        for (const [i, w] of widths.entries()) {
          const m = back ? d - w / 2 : d + w / 2, p = spot(Math.max(s, m - 5)), q = spot(Math.min(s + long, m + 5)), [x, y] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], angle = back ? Math.atan2(p[1] - q[1], p[0] - q[0]) : Math.atan2(q[1] - p[1], q[0] - p[0]); d += back ? -w : w;
          if (last !== null) { const by = Math.abs(Math.atan2(Math.sin(angle - last), Math.cos(angle - last))); turn += by; if (by > .6) { ok = false; break } } last = angle;
          if (x < 7 || y < 7 || x > size - 7 || y > size - 7) { ok = false; break } set.push([text[i], x, y, angle]);
        }
        const score = turn + Math.abs(s - (from + to) / 2) / 300; if (!ok || best && score >= best.score) continue;
        if (!out.some(o => o.some(([, x, y], i) => i % 3 === 0 && set.some(([, u, v]) => Math.abs(u - x) < 12 && Math.abs(v - y) < 12)))) best = { score, set, s };
      }
      if (best) { const { set, s } = best, more = long * .15; set.text = text; set.line = []; for (let d = Math.max(0, s - more), end = Math.min(total, s + long + more); d <= end; d += 6) set.line.push(spot(d)); out.push(set) }   // line: the piece it lies on, and a little more
    }
  }
  return out;
}
function write(g, labels) {
  g.font = FONT; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,.9)"; g.fillStyle = INK;
  for (const what of ["strokeText", "fillText"]) for (const label of labels) for (const [c, x, y, angle] of label) { const cos = Math.cos(angle), sin = Math.sin(angle); g.save(); g.transform(cos, sin, -sin, cos, x, y); g[what](c, 0, 0); g.restore() }
}
// The map's own picture, blurred, along lines whose name is in it. Only where the browser can blur
async function blurred(x, y, z) {
  const layer = ground.getLayers()[0], g = el("canvas", { width: 256, height: 256 }).getContext("2d"); if (!layer?._url || offline.off() || !("filter" in g)) return null;
  const { maxNativeZoom: top, subdomains: s, className } = layer.options, by = 2 ** Math.max(0, z - top), tx = Math.floor(x / by), ty = Math.floor(y / by), side = 256 / by, img = new Image();
  img.src = L.Util.template(layer._url, { s: s[Math.abs(tx + ty) % s.length], x: tx, y: ty, z: Math.min(z, top) }); await img.decode();
  g.filter = (className === "gray" ? GRAY + " " : "") + "blur(7px)"; g.drawImage(img, (x - tx * by) * side, (y - ty * by) * side, side, side, 0, 0, 256, 256); return g.canvas;
}
const Paths = L.GridLayer.extend({ createTile({ x, y, z }, done) {
  const sharp = Math.min(3, devicePixelRatio || 1), c = el("canvas", { width: 256 * sharp, height: 256 * sharp }), up = 2 ** Math.max(0, z - 14), tx = Math.floor(x / up), ty = Math.floor(y / up);
  walks(Math.min(z, 14), tx, ty).then(all => { let under = null, latest = null; const draw = net => { latest = net;
    const motor = t => !shut(t) && t.kind === "track" || !shut(t) && !!net && trail(t) && trails.motored(t.points, net, 2 ** (14 - Math.min(z, 14))), g = c.getContext("2d"), k = 256 * up / trails.SIDE, grow = z < 13 ? .7 : z < 14 ? .85 : z < 15 ? 1 : z < 16 ? 1.3 : z < 17 ? 1.7 : 2.1, shape = list => { const p = new Path2D(); for (const { points: q } of list) for (let i = 0; i < q.length; i += 2) p[i ? "lineTo" : "moveTo"]((q[i] - tx * trails.SIDE) * k, (q[i + 1] - ty * trails.SIDE) * k); return p };
    const line = (p, color, width, alpha = 1) => { g.strokeStyle = color; g.lineWidth = width; g.globalAlpha = alpha; g.stroke(p) };
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, c.width, c.height); g.setLineDash([]); g.scale(sharp, sharp); g.translate((tx * up - x) * 256, (ty * up - y) * 256); g.lineJoin = g.lineCap = "round";
    if (under) { const old = el("canvas", { width: c.width, height: c.height }), o = old.getContext("2d"); o.setTransform(g.getTransform()); o.lineCap = o.lineJoin = "round"; o.lineWidth = 13; o.stroke(shape(all.names.filter(n => n.shut && n.name))); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = "source-in"; o.drawImage(under, 0, 0, c.width, c.height); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(old, 0, 0); g.restore() }
    if (this.options.roads) {   // only the edges: the middle stays the map's own, with the names on it
      const roads = Object.entries(ROADS).filter(([, [, from]]) => z >= from).map(([kind, [w, , edge]]) => [shape(all.filter(t => t.kind === kind)), w * grow, edge]); for (const [p, w, edge] of roads) line(p, INK, w + edge * Math.sqrt(grow), Math.min(1, edge * .7)); g.globalCompositeOperation = "destination-out"; for (const [p, w] of roads) line(p, "#000", w); g.globalCompositeOperation = "source-over"; for (const [p, w] of roads) line(p, "#fff", w, .45);
    }
    // In towns, where many footways are sidewalks, those are fainter until close up
    const town = z < 16 && all.filter(t => t.kind === "minor" || t.kind === "service").length > 60, walk = t => town && (t.kind === "footway" || t.kind === "steps"), wide = 1.5 * grow, dash = Math.sqrt(grow), ride = all.filter(motor), rides = new Set(ride);
    for (const [p, marks, seen, more = 1, color = INK] of [[shape(all.filter(t => shut(t) && t.kind === "track")), [11, 3, 2, 3], 1, 4 / 3, SHUT], [shape(all.filter(t => shut(t) && t.kind !== "track")), [4, 3 / dash], 1, 1, SHUT], [shape(all.filter(t => walk(t) && !rides.has(t))), [4, 3 / dash], .4], [shape(ride), [11, 3, 2, 3], 1, 4 / 3], [shape(all.filter(t => trail(t) && !shut(t) && !walk(t) && !rides.has(t))), [4, 3 / dash], 1]]) { g.setLineDash([]); g.lineCap = "round"; line(p, "#fff", wide * more + 1.5, color === SHUT ? .85 : .6 * seen); g.lineCap = "butt"; g.setLineDash(marks.map(m => m * dash)); line(p, color, wide * more, seen) }
    if (this.options.roads && z >= 14 && all.names) {   // worked out for the whole square of zoom 14, so that a label may cross from one tile to the next
      const key = up, labels = (all.letters ??= {})[key] ??= letters(all.names.filter(n => n.shut).map(({ name, points: q }) => ({ text: noted(name), line: Array.from({ length: q.length / 2 }, (_, i) => [(q[2 * i] - tx * trails.SIDE) * k, (q[2 * i + 1] - ty * trails.SIDE) * k]) })), 256 * up);
      g.setTransform(sharp, 0, 0, sharp, ((tx * up - x) * 256) * sharp, ((ty * up - y) * 256) * sharp); g.setLineDash([]); g.globalAlpha = 1; write(g, labels);
    } };
    draw(null); done(null, c); if (this.options.roads && z >= 14 && all.names?.some(n => n.shut && n.name)) blurred(x, y, z).then(p => { if (p) { under = p; draw(latest) } }, () => { }); const some = z >= 12 && all.some(trail) && motors(x >> z - 12, y >> z - 12); if (some) some.then(net => { if (net.size) draw(net) }, () => { });
  }, e => done(e, c)); return c;
} });
const strength = () => { map.getPane("paths").style.opacity = set.mode === "route" ? 1 : .55 }; document.addEventListener("mode", strength); strength();   // lighter under the weather

// ---- Slope angles (slope.js), under the weather. The data is finest at zoom 13; along a route kept for use without a connection it is there up to 12
map.createPane("slope").style.cssText = "z-index:287;pointer-events:none;opacity:.5";
const Slopes = L.GridLayer.extend({ createTile(at, done) {
  const px = devicePixelRatio > 1 ? 512 : 256, c = el("canvas", { width: px, height: px }), n = 2 ** at.z, draw = from => slope.picture(at.z, (at.x % n + n) % n, at.y, px, from, groundAt);
  (offline.off() ? draw(12) : draw(13).catch(() => draw(12))).then(p => { c.getContext("2d").putImageData(new ImageData(p, px, px), 0, 0); done(null, c) }, e => done(e, c)); return c;
} });
const colorKey = (id, name, about, parts) => { const c = L.control({ position: innerWidth > 760 ? "bottomright" : "topleft" }); c.onAdd = () => el("div", { id, className: "colorkey", hidden: true, role: "img", ariaLabel: about + ": " + parts.map(p => p[1]).join(", ") }, el("b", { textContent: name }), ...parts.map(([text, title, color]) => { const s = el("span", { textContent: text, title }); s.style.setProperty("--c", `rgb(${color})`); return s })); c.addTo(map); return c.getContainer() };
const slopeKey = colorKey("slopekey", "Slope", "Slope angle", slope.LEVELS.map(([from, ...c], i) => [i + 1 < slope.LEVELS.length ? from + "°" : from + "°+", slope.names[i], c]));

// ---- Avalanche runout (reaches.js), worked out by helpers beside the page, for one square of zoom 12 after the other: first what is nearest to the middle of the map
map.createPane("runout").style.cssText = "z-index:286;pointer-events:none;opacity:.5";
const runKey = colorKey("runkey", "Runout", "Smallest avalanche that could reach a place", reaches.COLORS.map((c, i) => ["D" + (i + 1), i ? `Size D${i + 1}` : "Size D1, and slopes that can release", c]));
/** Squares that could not be worked out: said on the map while one is in view, as a blank there does not mean that nothing gets there */
const missed = new Set(), runWarn = (() => { const c = L.control({ position: innerWidth > 760 ? "bottomright" : "topleft" }); c.onAdd = () => el("div", { id: "runwarn", hidden: true, role: "status" }); c.addTo(map); return c.getContainer() })();
function warnRuns() {
  let bad = false; if (missed.size && TOPS.runout.shown) { const b = map.getBounds(), n = 4096, a = map.project(b.getNorthWest(), 12).divideBy(256), c = map.project(b.getSouthEast(), 12).divideBy(256); bad = [...missed].some(k => { const [x, y] = k.split("/").map(Number); return y + 1 > a.y && y < c.y && [-n, 0, n].some(o => x + o + 1 > a.x && x + o < c.x) }) }
  if (runWarn.hidden === !bad) return; runWarn.textContent = bad ? "Runout could not be worked out for part of this map. Blank does not mean safe." : ""; runWarn.hidden = !bad;
}
map.on("moveend", warnRuns);
const reached = new Map(), queued = []; let runners = null, busy = 0, runId = 0; const running = new Map();
function hire() {
  if (runners) return; const fail = why => { for (const job of running.values()) job.no(Error(why)); running.clear(); busy = 0; runners?.forEach(w => w.terminate()); runners = null; next() };
  runners = Array.from({ length: (navigator.hardwareConcurrency ?? 2) >= 4 ? 2 : 1 }, () => { const w = new Worker("reaches.js"); w.onerror = () => fail("runout"); w.onmessage = ({ data }) => { const job = running.get(data.id); running.delete(data.id); w.busy = false; busy--; data.error ? job?.no(Error(data.error)) : job?.ok(data.out); next() }; return w });
}
function next() {
  runKey.firstChild.textContent = busy || queued.length ? "Runout…" : "Runout"; if (!queued.length) return; try { hire() } catch { queued.splice(0).forEach(j => j.no(Error("runout"))); runKey.firstChild.textContent = "Runout"; return }
  const free = runners.find(w => !w.busy); if (!free) return; const c = map.project(map.getCenter(), 12).divideBy(256), far = j => Math.hypot(j.x + .5 - c.x, j.y + .5 - c.y); queued.sort((a, b) => far(a) - far(b)); const job = queued.shift(); free.busy = true; busy++;
  reaches.ground(job.x, job.y, groundAt).then(({ margin, ...g }) => { if (!runners?.includes(free)) return job.no(Error("runout")); const id = ++runId; running.set(id, job); free.postMessage({ id, g, margin }, [g.h.buffer]) }, e => { free.busy = false; busy--; job.no(e); next() }); next();
}
function reachIn(x, y) {
  const k = x + "/" + y; let had = reached.get(k); if (had) { reached.delete(k); reached.set(k, had); return had }
  had = new Promise((ok, no) => queued.push({ x, y, ok, no })); had.then(() => { if (missed.delete(k)) warnRuns() }, () => { if (reached.get(k) === had) reached.delete(k); missed.add(k); warnRuns() }); reached.set(k, had); if (reached.size > 60) reached.delete(reached.keys().next().value); next(); return had;
}
const Runs = L.GridLayer.extend({ createTile(at, done) {
  const px = devicePixelRatio > 1 ? 512 : 256, c = el("canvas", { width: px, height: px }), n = 2 ** at.z, x = (at.x % n + n) % n, f = 2 ** (at.z - 12);
  reachIn(Math.floor(x / f), Math.floor(at.y / f)).then(got => { c.getContext("2d").putImageData(new ImageData(reaches.picture(got, at.z, x, at.y, px), px, px), 0, 0); done(null, c) }, e => { TOPS.runout.note.textContent = TOPS.runout.failed; done(e, c) }); return c;
} });

const RUNS = 1;   // the words before the first use of the runout (index.html, trial); a higher number shows them again

// ---- Over the pictures (features.js): contour lines, then roads, trails and names, all above the weather's colors. The other maps have their own
[["contours", 341], ["features", 343]].forEach(([p, z]) => { map.createPane(p).style.cssText = `z-index:${z};pointer-events:none` });
let library; const drawing = () => library ??= new Promise((done, fail) => document.head.append(el("script", { src: "features.js", onload: done, onerror: () => fail(Error("features.js")) }))).catch(e => { library = null; throw e });
set.steep ??= set.slope ? "slope" : "none"; if (set.steep === "runout" && set.runs !== RUNS) set.steep = "none"; const steep = () => ["slope", "runout"].forEach(k => { set[k] = set.steep === k }); steep();   // one of the two, or none
const TOPS = {
  slope: { text: " Slope angle", from: 12, always: true, soft: "Zoom in to see it.", key: slopeKey, make: async () => new Slopes({ pane: "slope", minZoom: 12, maxZoom: 22, updateWhenZooming: false }), failed: "", credit: 'Heights: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' },
  runout: { text: " Avalanche runout", from: 12, always: true, soft: "Zoom in to see it.", key: runKey, make: async () => new Runs({ pane: "runout", minZoom: 12, maxZoom: 22, updateWhenZooming: false }), failed: "Runout could not be worked out for all of the map.", credit: 'Heights: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' },
  paths: { text: " Bold trails and roads", from: 12, always: true, make: async kind => new Paths({ pane: "paths", minZoom: 12, maxZoom: 22, roads: kind !== "trails" }), failed: "", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>. Motorized trails: US Forest Service, USGS' },
  features: { text: " Roads and names", from: 0, make: unit => featureLayer("features", unit), failed: "Roads and names could not be loaded.", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  contours: { text: " Contour lines", from: 10, make: unit => featureLayer.contours("contours", unit), failed: "Contour lines could not be loaded.", credit: 'Heights: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' } };
for (const [k, t] of Object.entries(TOPS)) { t.box = el("input", { type: "checkbox", checked: set[k], onchange() { set[k] = t.box.checked; keep(); top(k) } }); t.note = el("p", { className: "soft", role: "status" }); t.row = el("div", { className: "row" }, el("label", {}, t.box, t.text), t.note) }
function off(t) { if (t.shown) { t.shown.remove(); map.attributionControl.removeAttribution(t.credit); t.shown = null; warnRuns() } }
async function top(k) {
  const t = TOPS[k], unit = t.soft ? "" : t.always ? pictures() ? "trails" : "roads " + set.base : set.meters ? "m" : "ft", on = () => set[k] && (t.always || pictures()) && map.getZoom() >= t.from, mine = t.asked = (t.asked ?? 0) + 1; t.row.hidden = !t.always && !pictures(); t.note.textContent = ""; if (t.soft) { t.note.textContent = set[k] && !on() ? t.soft : ""; t.key.hidden = !on() } else if (t.always) t.box.nextSibling.textContent = pictures() ? " Trails" : t.text;
  if (!on() || t.unit !== unit) off(t); if (!on()) return; const size = map.getSize().toString(); if (!t.shown && !t.always && t.size !== size) { t.unit = null; t.size = size }   // one that was away while the window changed keeps its old size: made anew
  try { if (t.unit !== unit) { if (!t.always) await drawing(); const layer = await t.make(unit); if (mine !== t.asked) return; t.layer = layer; t.unit = unit } if (on() && !t.shown) { t.shown = t.layer.addTo(map); map.attributionControl.addAttribution(t.credit); closed(); warnRuns() } } catch { if (mine === t.asked && on()) t.note.textContent = t.failed }
}
// Over pictures: the names of closed trails and tracks in view go to features.js, which leaves those out of its own
let closing = 0;
async function closed() {
  const layer = TOPS.features.shown, mine = ++closing; if (!layer || !featureLayer.shut) return; const b = map.getPixelBounds(map.getCenter(), map.getZoom()), by = 256 * 2 ** (map.getZoom() - 14), all = [];
  const side = trails.SIDE, turned = n => Math.atan(Math.sinh(Math.PI * (1 - 2 * n / 16384))) * 180 / Math.PI;
  if (map.getZoom() >= 14) for (let x = Math.floor(b.min.x / by); x <= b.max.x / by; x++) for (let y = Math.floor(b.min.y / by); y <= b.max.y / by; y++) all.push(walks(14, x, y).then(({ names }) => {
    if (!names) return []; const at = names.map(({ name, shut, points: q }) => ({ text: shut ? noted(name) : name, line: Array.from({ length: q.length / 2 }, (_, i) => [(q[2 * i] / side - x) * by, (q[2 * i + 1] / side - y) * by]) }));
    return { names: names.map(n => n.name), labels: letters(at, by).map(({ text, line }) => ({ text, line: line.map(([u, v]) => [(x + u / by) / 16384 * 360 - 180, turned(y + v / by)]) })) };
  }).catch(() => []));
  const got = (await Promise.all(all)).filter(g => g.names); if (mine === closing && TOPS.features.shown === layer) featureLayer.shut(layer, got.flatMap(g => g.names), got.flatMap(g => g.labels));
}
map.on("moveend", closed);
const tops = () => Object.keys(TOPS).forEach(top);

// ---- Lines between states, provinces and countries on the terrain map, up to the zoom where it has clear ones of its own. borders.json: steps in 1/1000 degree
let borders = null; map.createPane("borders").style.cssText = "z-index:345;pointer-events:none";
function lines() { if (borders) map.getZoom() < 10 && (set.base === "terrain" || offline.off()) ? borders.addTo(map) : borders.remove() }
fetched("borders.json").then(all => {
  const renderer = L.canvas({ pane: "borders", padding: .3 }), path = flat => { const p = []; let x = 0, y = 0; for (let i = 0; i < flat.length; i += 2) p.push([(y += flat[i + 1]) / 1000, (x += flat[i]) / 1000]); return p };
  const draw = (list, ...looks) => looks.map(look => L.polyline(list.map(path), { renderer, interactive: false, smoothFactor: 1.2, lineJoin: "round", ...look }));
  borders = L.layerGroup([...draw(all.states, { color: "#04130c", weight: 3, opacity: .6 }, { color: "#fff", weight: 1.2, opacity: .95 }), ...draw(all.countries, { color: "#04130c", weight: 4.2, opacity: .6 }, { color: "#fff", weight: 2, opacity: 1 })]); lines();
}).catch(() => { });

// Without a connection: the base map that the Android app keeps (offline.js), if there is one
map.createPane("kept").style.cssText = "z-index:201;pointer-events:none"; let stored = null, making = null, storedAs = ""; const STORED = `${TOPS.features.credit}. ${TOPS.contours.credit}`;
async function keptMap() {
  const on = () => offline.off() && offline.state().sets?.["map-base"]?.at, unit = set.meters ? "m" : "ft"; if (!on() || storedAs !== unit) { stored?.remove(); map.attributionControl.removeAttribution(STORED); if (storedAs !== unit) stored = making = null } if (!on()) return;
  const mine = making ??= drawing().then(() => featureLayer.feet("kept", unit, true)); storedAs = unit; let layer; try { layer = await mine } catch { if (making === mine) making = null; return } if (making !== mine) return; stored = layer; if (on() && !map.hasLayer(stored)) { stored.addTo(map); map.attributionControl.addAttribution(STORED) }
}
document.addEventListener("connection", base); document.addEventListener("units", keptMap);

// ---- The terrain map with heights in feet, from zoom 10: its own pictures (OpenTopoMap) have contour lines and heights in meters only. USGS maps for the US, over a map
// drawn by features.js for Canada, as in Snow Stake. Until they have loaded, or if they cannot, the other one stays
map.createPane("usgs").style.cssText = "z-index:202;pointer-events:none";
const CANADA = new Set("AB BC MB NB NL NS ON PE QC SK YT NT NU".split(" ")), NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let shapes = null, shapesFile = null, usgs = null; const drawn = {}, drawnAsked = {}; const states = {};
const inside = (rings, x, y) => { let is = false; for (const r of rings) { let a = 0, b = 0; for (let i = 0; i < r.length; i += 2) { a += r[i]; b += r[i + 1] } let p = a, q = b; a = b = 0; for (let i = 0; i < r.length; i += 2) { a += r[i]; b += r[i + 1]; if (b > y !== q > y && x < (p - a) * (y - b) / (q - b) + a) is = !is; p = a; q = b } } return is };
function stateAt(lat, lon) {   // simplified borders can leave gaps of about 100 m
  if (!shapes) return null; const key = `${lat.toFixed(4)},${lon.toFixed(4)}`; if (key in states) return states[key];
  for (const [dy, dx] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]]) for (const s in shapes) if (inside(shapes[s], lon * 1e4 + dx, lat * 1e4 + dy)) return states[key] = s;
  return states[key] = null;
}
const Usgs = L.TileLayer.extend({ getTileUrl(c) { const n = 2 ** this._tileZoom, s = stateAt(Math.atan(Math.sinh(Math.PI * (1 - 2 * (c.y + .5) / n))) * 180 / Math.PI, (c.x + .5) / n * 360 - 180); return s && !CANADA.has(s) ? L.TileLayer.prototype.getTileUrl.call(this, c) : NOTHING } });
const inFeet = () => set.base === "terrain" && !set.meters && !offline.off() && map.getZoom() >= 10, closeUp = () => set.base === "terrain" && !offline.off() && map.getZoom() >= 18;   // close up the pictures would only be enlarged: the drawn map takes their place everywhere
const canada = () => { const b = map.getBounds(); for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (CANADA.has(stateAt(b.getSouth() + (b.getNorth() - b.getSouth()) * i / 4, b.getWest() + (b.getEast() - b.getWest()) * j / 4))) return true; return false };
async function feet() {
  const wanted = () => closeUp() || inFeet() && !!shapes && canada() ? set.meters ? "m" : "ft" : null;
  const fit = () => { const unit = wanted(); for (const u in drawn) if (u !== unit && map.hasLayer(drawn[u])) { drawn[u].remove(); map.attributionControl.removeAttribution(STORED) } if (drawn[unit] && !map.hasLayer(drawn[unit])) { drawn[unit].addTo(map); map.attributionControl.addAttribution(STORED) } };
  if (!inFeet()) usgs?.remove(); fit();
  try {
    if (inFeet()) {
      if (!shapes) shapes = await (shapesFile ??= fetched("https://snowstake.github.io/ski/regions.json").catch(e => { shapesFile = null; throw e }));
      usgs ??= new Usgs("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", { pane: "usgs", className: "gray", minZoom: 10, maxZoom: 17, maxNativeZoom: 16, attribution: "USGS The National Map" }); if (inFeet() && !map.hasLayer(usgs)) usgs.addTo(map);
    }
  } catch { }
  try { const unit = wanted(); if (unit) drawn[unit] ??= await (drawnAsked[unit] ??= drawing().then(() => featureLayer.feet("kept", unit)).catch(e => { drawnAsked[unit] = null; throw e })); fit() } catch { }
}
map.on("moveend", feet); document.addEventListener("units", feet);

function base() {
  keptMap(); feet(); if (offline.off()) { dayRow.hidden = shot.hidden = true; asked++; dateAsked++; ground.clearLayers(); lines(); tops(); return }
  dayRow.hidden = set.base !== "snow"; if (set.base === "snow") recentPictures(); else { asked++; dateAsked++; shot.hidden = true; ground.clearLayers(); BASE[set.base][1]().forEach(l => ground.addLayer(l)) }
  lines(); tops();
}
const dashes = (dash, text, color = INK) => { const s = el("span"); s.innerHTML = `<svg width="30" height="8" aria-hidden="true"><path d="M3 4H27" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M1 4H29" stroke="${color}" stroke-width="2.4" stroke-dasharray="${dash}"/></svg>`; s.append(text); return s };
TOPS.paths.row.append(el("div", { className: "ways" }, dashes("11 3 2 3", "Motor vehicles"), dashes("4 3", "Other trails"), dashes("11 3 2 3", "Closed or private", SHUT)));
$("over").append(TOPS.paths.row, TOPS.features.row, TOPS.contours.row, el("div", { className: "row steep" }, el("b", { id: "steeplab", textContent: "Avalanche terrain" }), (() => { const s = el("div", { className: "switch", id: "steep" }); s.setAttribute("role", "group"); s.setAttribute("aria-labelledby", "steeplab"); return s })(), TOPS.slope.note, TOPS.runout.note), dayRow); let lately = set.steep; const picks = () => choice("steep", [["none", "Off"], ["slope", "Slope angle"], ["runout", "Runout"]], "steep", picked);
function picked() { if (set.steep === "runout" && set.runs !== RUNS) { set.steep = lately; picks(); keep(); $("trial").showModal(); return } lately = set.steep; steep(); keep(); top("slope"); top("runout") }   // the runout comes on once its words are accepted
$("trialok").onclick = () => { set.runs = RUNS; set.steep = "runout"; $("trial").close(); picks(); picked() }; $("trialno").onclick = () => $("trial").close(); picks(); choice("base", Object.entries(BASE).map(([k, [name]]) => [k, name]), "base", base); [...$("base").children].forEach((b, i) => { b.dataset.k = Object.keys(BASE)[i] }); base();
map.on("zoomend", () => { lines(); tops() }); map.on("moveend", pictureDate); document.addEventListener("units", tops);
})();
