// What lies under the weather: the base maps and their menu, and roads, names and contour lines over the pictures. The same choices as in Snow Stake
"use strict";
(() => {
const DAY = 864e5, SENTINEL = "https://planetarycomputer.microsoft.com/api/", sheet = (url, more) => L.tileLayer(url, { zIndex: 1, maxZoom: 16, ...more });
for (const k of ["features", "contours", "paths"]) if (set[k] === undefined) set[k] = true;
const BASE = {
  terrain: ["Terrain", () => [sheet("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { className: "gray", attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' })]],
  usgs: ["USGS topo", () => [sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", { attribution: "USGS The National Map" })]],
  photo: ["Satellite", () => [sheet("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", { maxNativeZoom: 15, attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX (Copernicus Sentinel data 2016)' }),
    sheet("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}", { zIndex: 2, minZoom: 10, bounds: [[24, -125], [49.4, -66.5]], attribution: "USGS The National Map" })]],
  snow: ["Recent snow cover", () => []] };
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

// ---- Trails, stronger than the maps show them: from OpenFreeMap's tiles, which have them from zoom 12 and all of them at 14
map.createPane("paths").style.cssText = "z-index:344;pointer-events:none";
const TRAILS = new Set(["path", "footway", "bridleway", "cycleway", "steps", "track"]), squares = new Map(); let planet = null;
const walks = (z, x, y) => {   // the trails of one tile; the last ones are kept
  const k = `${z}/${x}/${y}`; let q = squares.get(k); if (q) { squares.delete(k); squares.set(k, q); return q }
  q = (async () => { const url = (await (planet ??= fetched("https://tiles.openfreemap.org/planet").catch(e => { planet = null; throw e }))).tiles[0], r = await fetch(url.replace("{z}", z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return []; if (!r.ok) throw Error(r.status); return trails.read(await r.arrayBuffer(), x, y).filter(t => TRAILS.has(t.kind) && t.slow < 4) })();
  q.catch(() => squares.delete(k)); squares.set(k, q); if (squares.size > 150) squares.delete(squares.keys().next().value); return q;
};
const Paths = L.GridLayer.extend({ createTile({ x, y, z }, done) {
  const sharp = Math.min(3, devicePixelRatio || 1), c = el("canvas", { width: 256 * sharp, height: 256 * sharp }), up = 2 ** Math.max(0, z - 14), tx = Math.floor(x / up), ty = Math.floor(y / up);
  walks(Math.min(z, 14), tx, ty).then(all => {
    const g = c.getContext("2d"), k = 256 * up / trails.SIDE, wide = z < 13 ? 1.5 : z < 14 ? 2 : z < 15 ? 2.5 : 3.2, shape = list => { const p = new Path2D(); for (const { points: q } of list) for (let i = 0; i < q.length; i += 2) p[i ? "lineTo" : "moveTo"]((q[i] - tx * trails.SIDE) * k, (q[i + 1] - ty * trails.SIDE) * k); return p };
    g.scale(sharp, sharp); g.translate((tx * up - x) * 256, (ty * up - y) * 256); g.lineJoin = "round"; g.lineCap = "round"; const foot = shape(all.filter(t => t.kind !== "track")), track = shape(all.filter(t => t.kind === "track"));
    g.strokeStyle = "#04130c"; g.globalAlpha = .8; g.lineWidth = wide + 2.4; g.stroke(foot); g.lineWidth = wide + 1.4; g.stroke(track); g.globalAlpha = 1; g.strokeStyle = "#ff8a1f"; g.lineWidth = wide; g.stroke(foot); g.lineCap = "butt"; g.setLineDash([7, 4]); g.lineWidth = wide * .8; g.stroke(track); done(null, c);
  }, e => done(e, c)); return c;
} });
const strength = () => { map.getPane("paths").style.opacity = set.mode === "route" ? 1 : .55 }; document.addEventListener("mode", strength); strength();   // lighter under the weather

// ---- Over the pictures (features.js): contour lines, then roads, trails and names, all above the weather's colors. The other maps have their own
[["contours", 341], ["features", 343]].forEach(([p, z]) => { map.createPane(p).style.cssText = `z-index:${z};pointer-events:none` });
let library; const drawing = () => library ??= new Promise((done, fail) => document.head.append(el("script", { src: "features.js", onload: done, onerror: () => fail(Error("features.js")) }))).catch(e => { library = null; throw e });
const TOPS = {
  paths: { text: " Highlight trails", from: 12, always: true, make: async () => new Paths({ pane: "paths", minZoom: 12, maxZoom: 22 }), failed: "", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  features: { text: " Roads, trails and names", from: 0, make: unit => featureLayer("features", unit), failed: "Roads and names could not be loaded.", credit: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  contours: { text: " Contour lines", from: 10, make: unit => featureLayer.contours("contours", unit), failed: "Contour lines could not be loaded.", credit: 'Heights: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' } };
for (const [k, t] of Object.entries(TOPS)) { t.box = el("input", { type: "checkbox", checked: set[k], onchange() { set[k] = t.box.checked; keep(); top(k) } }); t.note = el("p", { className: "soft", role: "status" }); t.row = el("div", { className: "row" }, el("label", {}, t.box, t.text), t.note) }
function off(t) { if (t.shown) { t.shown.remove(); map.attributionControl.removeAttribution(t.credit); t.shown = null } }
async function top(k) {
  const t = TOPS[k], unit = t.always ? "any" : set.meters ? "m" : "ft", on = () => set[k] && (t.always || pictures()) && map.getZoom() >= t.from, mine = t.asked = (t.asked ?? 0) + 1; t.row.hidden = !t.always && !pictures(); t.note.textContent = "";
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
$("over").append(TOPS.paths.row, TOPS.features.row, TOPS.contours.row, dayRow); choice("base", Object.entries(BASE).map(([k, [name]]) => [k, name]), "base", base); [...$("base").children].forEach((b, i) => { b.dataset.k = Object.keys(BASE)[i] }); base();
map.on("zoomend", () => { lines(); tops() }); map.on("moveend", pictureDate); document.addEventListener("units", tops);
})();
