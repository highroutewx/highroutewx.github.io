// What lies under the weather: the base maps and their menu, and roads, names and contour lines over the pictures. The same choices as in Snow Stake
"use strict";
(() => {
const DAY = 864e5, SENTINEL = "https://planetarycomputer.microsoft.com/api/", sheet = (url, more) => L.tileLayer(url, { zIndex: 1, maxZoom: 18, maxNativeZoom: 16, ...more });   // the map zooms in further than the pictures go: there they are enlarged
for (const k of ["features", "contours", "paths"]) if (set[k] === undefined) set[k] = true;
const BASE = {
  terrain: ["Terrain", () => [sheet("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { className: "gray", maxNativeZoom: 17, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' })]],
  usgs: ["USGS topo", () => [sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", { attribution: "USGS The National Map" })]],
  photo: ["Satellite", () => [sheet("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", { maxNativeZoom: 15, attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX (Copernicus Sentinel data 2016)' }),
    sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}", { zIndex: 2, minZoom: 10, bounds: [[24, -125], [49.4, -66.5]], attribution: "USGS The National Map" })]],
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
  q = (async () => { const url = (await (planet ??= fetched("https://tiles.openfreemap.org/planet").catch(e => { planet = null; throw e }))).tiles[0], r = await fetch(url.replace("{z}", z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return []; if (!r.ok) throw Error(r.status); return trails.read(await r.arrayBuffer(), x, y, 0, true).filter(t => TRAILS.has(t.kind) ? t.slow < 4 || !/^(footway|steps)$/.test(t.kind) : ROADS[t.kind] && t.level >= 0) })();
  q.catch(() => squares.delete(k)); squares.set(k, q); if (squares.size > 150) squares.delete(squares.keys().next().value); return q;
};
// The motorized trails of a tile of zoom 12, in the US. The trails are drawn first, and again when these are here
const nets = new Map(), motors = (x, y) => {
  const k = `${x}/${y}`; let q = nets.get(k); if (q) return q; const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 4096))) * 180 / Math.PI, lon = x / 4096 * 360 - 180; if (offline.off() || lat < 24 || lat > 49.1 && lon > -130 || lon > -66) return null;
  const again = () => setTimeout(() => nets.delete(k), 60e3);   // one source alone is better than none
  q = Promise.allSettled(trails.motorUrls(12, x, y).map(async u => { const a = await fetched(u); trails.motorNet([a]); return a })).then(got => { if (got.some(g => g.reason)) again(); return trails.motorNet(got.flatMap(g => g.value ?? [])) }); nets.set(k, q); if (nets.size > 60) nets.delete(nets.keys().next().value); return q;
};
// "(no access)" beside the closed ones, from zoom 14, where a tile has a straight enough piece. The names themselves lie in the pictures, or in features.js, and do not tell
const NOTE = "(no access)";
function notes(g, list, dark) {   // list: lines in the tile's own pixels, [[x, y], …]
  g.font = "600 11px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; const long = g.measureText(NOTE).width + 6, n = Math.ceil(long / 4), used = [];
  for (const q of list) {
    const runs = [[]]; let left = 0;   // points every 4 pixels, as far as they are inside the tile
    for (let i = 1; i < q.length; i++) { const [ax, ay] = q[i - 1], dx = q[i][0] - ax, dy = q[i][1] - ay, d = Math.hypot(dx, dy); for (; left <= d && d; left += 4) { const x = ax + dx * left / d, y = ay + dy * left / d; if (x > 16 && x < 240 && y > 16 && y < 240) runs.at(-1).push([x, y]); else if (runs.at(-1).length) runs.push([]) } left -= d }
    let best = null; for (const r of runs) for (let i = 0; i + n < r.length; i++) {
      const [a, m, b] = [r[i], r[i + (n >> 1)], r[i + n]], straight = Math.hypot(b[0] - a[0], b[1] - a[1]) / (4 * n), score = straight - Math.abs(i + n / 2 - r.length / 2) / r.length * .1; if (straight < .9 || best && score <= best.score) continue;
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]); if (angle > Math.PI / 2) angle -= Math.PI; else if (angle <= -Math.PI / 2) angle += Math.PI;
      const x = (a[0] + b[0] + m[0]) / 3 + Math.sin(angle) * 11, y = (a[1] + b[1] + m[1]) / 3 - Math.cos(angle) * 11, w = Math.abs(Math.cos(angle)) * long / 2 + 5, h = Math.abs(Math.sin(angle)) * long / 2 + 5;
      if (x > w && x < 256 - w && y > h && y < 256 - h && !used.some(u => Math.hypot(u[0] - x, u[1] - y) < long + 10)) best = { score, x, y, angle };
    }
    if (!best) continue; used.push([best.x, best.y]); g.save(); g.translate(best.x, best.y); g.rotate(best.angle); g.lineWidth = 3; g.strokeStyle = dark ? "rgba(10,14,22,.85)" : "rgba(255,255,255,.9)"; g.strokeText(NOTE, 0, 0); g.fillStyle = dark ? "#fff" : INK; g.fillText(NOTE, 0, 0); g.restore();
  }
}
const Paths = L.GridLayer.extend({ createTile({ x, y, z }, done) {
  const sharp = Math.min(3, devicePixelRatio || 1), c = el("canvas", { width: 256 * sharp, height: 256 * sharp }), up = 2 ** Math.max(0, z - 14), tx = Math.floor(x / up), ty = Math.floor(y / up);
  walks(Math.min(z, 14), tx, ty).then(all => { const draw = net => {
    const motor = t => !shut(t) && t.kind === "track" || !shut(t) && !!net && trail(t) && trails.motored(t.points, net, 2 ** (14 - Math.min(z, 14))), g = c.getContext("2d"), k = 256 * up / trails.SIDE, grow = z < 13 ? .7 : z < 14 ? .85 : z < 15 ? 1 : z < 16 ? 1.3 : z < 17 ? 1.7 : 2.1, shape = list => { const p = new Path2D(); for (const { points: q } of list) for (let i = 0; i < q.length; i += 2) p[i ? "lineTo" : "moveTo"]((q[i] - tx * trails.SIDE) * k, (q[i + 1] - ty * trails.SIDE) * k); return p };
    const line = (p, color, width, alpha = 1) => { g.strokeStyle = color; g.lineWidth = width; g.globalAlpha = alpha; g.stroke(p) };
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, c.width, c.height); g.setLineDash([]); g.scale(sharp, sharp); g.translate((tx * up - x) * 256, (ty * up - y) * 256); g.lineJoin = g.lineCap = "round";
    if (this.options.roads) {   // only the edges: the middle stays the map's own, with the names on it
      const roads = Object.entries(ROADS).filter(([, [, from]]) => z >= from).map(([kind, [w, , edge]]) => [shape(all.filter(t => t.kind === kind)), w * grow, edge]); for (const [p, w, edge] of roads) line(p, INK, w + edge * Math.sqrt(grow), Math.min(1, edge * .7)); g.globalCompositeOperation = "destination-out"; for (const [p, w] of roads) line(p, "#000", w); g.globalCompositeOperation = "source-over"; for (const [p, w] of roads) line(p, "#fff", w, .45);
    }
    // In towns, where many footways are sidewalks, those are fainter until close up
    const town = z < 16 && all.filter(t => t.kind === "minor" || t.kind === "service").length > 60, walk = t => town && (t.kind === "footway" || t.kind === "steps"), wide = 1.5 * grow, dash = Math.sqrt(grow), ride = all.filter(motor), rides = new Set(ride);
    for (const [p, marks, seen, more = 1, color = INK] of [[shape(all.filter(t => shut(t) && t.kind === "track")), [11, 3, 2, 3], 1, 4 / 3, SHUT], [shape(all.filter(t => shut(t) && t.kind !== "track")), [4, 3 / dash], 1, 1, SHUT], [shape(all.filter(t => walk(t) && !rides.has(t))), [4, 3 / dash], .4], [shape(ride), [11, 3, 2, 3], 1, 4 / 3], [shape(all.filter(t => trail(t) && !shut(t) && !walk(t) && !rides.has(t))), [4, 3 / dash], 1]]) { g.setLineDash([]); g.lineCap = "round"; line(p, "#fff", wide * more + 1.5, color === SHUT ? .85 : .6 * seen); g.lineCap = "butt"; g.setLineDash(marks.map(m => m * dash)); line(p, color, wide * more, seen) }
    if (z >= 14) { g.setTransform(sharp, 0, 0, sharp, 0, 0); g.setLineDash([]); g.globalAlpha = 1; notes(g, all.filter(shut).map(({ points: q }) => { const l = []; for (let i = 0; i < q.length; i += 2) l.push([(q[i] - tx * trails.SIDE) * k + (tx * up - x) * 256, (q[i + 1] - ty * trails.SIDE) * k + (ty * up - y) * 256]); return l }), !this.options.roads) } };
    draw(null); done(null, c); const some = z >= 12 && all.some(trail) && motors(x >> z - 12, y >> z - 12); if (some) some.then(net => { if (net.size) draw(net) }, () => { });
  }, e => done(e, c)); return c;
} });
const strength = () => { map.getPane("paths").style.opacity = set.mode === "route" ? 1 : .55 }; document.addEventListener("mode", strength); strength();   // lighter under the weather

// ---- Over the pictures (features.js): contour lines, then roads, trails and names, all above the weather's colors. The other maps have their own
[["contours", 341], ["features", 343]].forEach(([p, z]) => { map.createPane(p).style.cssText = `z-index:${z};pointer-events:none` });
let library; const drawing = () => library ??= new Promise((done, fail) => document.head.append(el("script", { src: "features.js", onload: done, onerror: () => fail(Error("features.js")) }))).catch(e => { library = null; throw e });
const TOPS = {
  paths: { text: " Bold trails and roads", from: 12, always: true, make: async kind => new Paths({ pane: "paths", minZoom: 12, maxZoom: 22, roads: kind === "roads" }), failed: "", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>. Motorized trails: US Forest Service, USGS' },
  features: { text: " Roads and names", from: 0, make: unit => featureLayer("features", unit), failed: "Roads and names could not be loaded.", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  contours: { text: " Contour lines", from: 10, make: unit => featureLayer.contours("contours", unit), failed: "Contour lines could not be loaded.", credit: 'Heights: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' } };
for (const [k, t] of Object.entries(TOPS)) { t.box = el("input", { type: "checkbox", checked: set[k], onchange() { set[k] = t.box.checked; keep(); top(k) } }); t.note = el("p", { className: "soft", role: "status" }); t.row = el("div", { className: "row" }, el("label", {}, t.box, t.text), t.note) }
function off(t) { if (t.shown) { t.shown.remove(); map.attributionControl.removeAttribution(t.credit); t.shown = null } }
async function top(k) {
  const t = TOPS[k], unit = t.always ? pictures() ? "trails" : "roads" : set.meters ? "m" : "ft", on = () => set[k] && (t.always || pictures()) && map.getZoom() >= t.from, mine = t.asked = (t.asked ?? 0) + 1; t.row.hidden = !t.always && !pictures(); t.note.textContent = ""; if (t.always) t.box.nextSibling.textContent = pictures() ? " Trails" : t.text;
  if (!on() || t.unit !== unit) off(t); if (!on()) return;
  try { if (t.unit !== unit) { if (!t.always) await drawing(); const layer = await t.make(unit); if (mine !== t.asked) return; t.layer = layer; t.unit = unit } if (on() && !t.shown) { t.shown = t.layer.addTo(map); map.attributionControl.addAttribution(t.credit) } } catch { if (mine === t.asked && on()) t.note.textContent = t.failed }
}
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

function base() {
  keptMap(); if (offline.off()) { dayRow.hidden = shot.hidden = true; asked++; dateAsked++; ground.clearLayers(); lines(); tops(); return }
  dayRow.hidden = set.base !== "snow"; if (set.base === "snow") recentPictures(); else { asked++; dateAsked++; shot.hidden = true; ground.clearLayers(); BASE[set.base][1]().forEach(l => ground.addLayer(l)) }
  lines(); tops();
}
const dashes = (dash, text, color = INK) => { const s = el("span"); s.innerHTML = `<svg width="30" height="8" aria-hidden="true"><path d="M3 4H27" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M1 4H29" stroke="${color}" stroke-width="2.4" stroke-dasharray="${dash}"/></svg>`; s.append(text); return s };
TOPS.paths.row.append(el("div", { className: "ways" }, dashes("11 3 2 3", "Motor vehicles"), dashes("4 3", "Other trails"), dashes("11 3 2 3", "Closed or private", SHUT)));
$("over").append(TOPS.paths.row, TOPS.features.row, TOPS.contours.row, dayRow); choice("base", Object.entries(BASE).map(([k, [name]]) => [k, name]), "base", base); [...$("base").children].forEach((b, i) => { b.dataset.k = Object.keys(BASE)[i] }); base();
map.on("zoomend", () => { lines(); tops() }); map.on("moveend", pictureDate); document.addEventListener("units", tops);
})();
