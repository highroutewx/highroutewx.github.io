// Offline use, in the Android app only: routes to keep on the phone, parts of the base map, and the window for them. offline.js picks the files
"use strict";
(() => {
const { app, state, off } = offline; if (!app) return;
const NAMES = { AB: "Alberta", AK: "Alaska", AL: "Alabama", AR: "Arkansas", AZ: "Arizona", BC: "British Columbia", CA: "California", CO: "Colorado", CT: "Connecticut", DC: "District of Columbia", DE: "Delaware", FL: "Florida", GA: "Georgia", IA: "Iowa", ID: "Idaho", IL: "Illinois", IN: "Indiana", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", MA: "Massachusetts", MB: "Manitoba", MD: "Maryland", ME: "Maine", MI: "Michigan", MN: "Minnesota", MO: "Missouri", MS: "Mississippi", MT: "Montana", NB: "New Brunswick", NC: "North Carolina", ND: "North Dakota", NE: "Nebraska", NH: "New Hampshire", NJ: "New Jersey", NL: "Newfoundland and Labrador", NM: "New Mexico", NS: "Nova Scotia", NT: "Northwest Territories", NV: "Nevada", NY: "New York", OH: "Ohio", OK: "Oklahoma", ON: "Ontario", OR: "Oregon", PA: "Pennsylvania", PE: "Prince Edward Island", QC: "Quebec", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", SK: "Saskatchewan", TN: "Tennessee", TX: "Texas", UT: "Utah", VA: "Virginia", VT: "Vermont", WA: "Washington", WI: "Wisconsin", WV: "West Virginia", WY: "Wyoming", YT: "Yukon" };
const LEFT = "highroute-offline", OLD = 183 * 864e5, trips = shared.trips, box = $("offliner");
let want = (() => { try { const a = JSON.parse(localStorage.getItem(LEFT)); return a?.routes ? a : null } catch { return null } })() ?? { wifi: false, routes: {} }; want.spots ??= {};
const save = () => { try { localStorage.setItem(LEFT, JSON.stringify(want)) } catch { } };
const size = mb => mb >= 1000 ? (mb / 1000).toFixed(1) + " GB" : mb >= 10 ? Math.round(mb) + " MB" : Math.max(mb, .1).toFixed(1) + " MB", when = t => new Date(t).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
// Hands the choices to the app: it downloads what is missing or old, now and every few hours
function hand() { const there = new Set(trips.ids()); for (const id of Object.keys(want.routes)) if (!there.has(id)) forget(id); save(); return app.keep(JSON.stringify(offline.plan(want.routes, want.wifi, want.spots))) }
function forget(id) { delete want.routes[id]; app.dropMap(`map-roads-r-${id}`); app.dropMap(`map-terrain-r-${id}`) }

// ---- The base map. Each download starts only when the reader asks, as OpenFreeMap wants it
const parts = what => ["roads", "terrain"].map(k => `map-${k}-${what}`), drawer = () => window.featureLayer ? Promise.resolve() : new Promise((done, fail) => document.head.append(el("script", { src: "features.js", onload: done, onerror: () => fail(Error("features.js")) })));
let rings = null; const outlines = () => rings ??= fetched("https://snowstake.github.io/ski/regions.json").catch(e => { rings = null; throw e });
async function maps(make) {
  await drawer(); const version = /\/planet\/([^/]+)\//.exec((await fetched("https://tiles.openfreemap.org/planet")).tiles[0])[1], sets = [...(state(true)?.sets?.["map-base"]?.at ? [] : offline.far(version, featureLayer.library)), ...await make(version)];
  if (!app.keepMap(JSON.stringify(sets))) throw Error("not taken"); state(true);
}
const lineKey = line => line.map(p => p.join()).join(" "), mapOf = id => maps(async version => { const r = want.routes[id]; r.drawn = lineKey(r.line); save(); return offline.strip(id, version, r.line) });
const regionOf = code => maps(async version => offline.region(code, version, (await outlines())[code]));

// ---- The open route
let busy = "", failed = "";
async function keepTrip() {
  const id = trips.current; if (!id) return; busy = id; failed = ""; trips.show();
  try { const { live, still, line } = await trips.parts(); want.routes[id] = { ...want.routes[id], live, still, line }; if (!hand()) throw Error("not taken"); await mapOf(id) } catch { failed = id } busy = ""; state(true); trips.show(); fill();
}
let later; function changed() {   // a kept route was changed: its forecast follows by itself, the map when the reader asks
  clearTimeout(later); later = setTimeout(async () => {
    const id = trips.current, was = want.routes[id]; if (!was || off()) return; try { const { live, still, line } = await trips.parts(); if (trips.current !== id || !want.routes[id] || JSON.stringify([live, still]) === JSON.stringify([was.live, was.still])) return; want.routes[id] = { ...was, live, still, line }; hand(); trips.show() } catch { }
  }, 5000);
}
const waits = (k, ...sets) => !k.online ? "Waiting for a connection" : !k.wifi && sets.some(s => s?.wifi) ? "Waiting for Wi-Fi" : "Next";   // why an asked for map is not downloading now
function about(id) {   // what there is of a kept route: { text, act: what to do about it }
  const k = state(), r = want.routes[id], trip = k?.sets?.["trip-" + id], [roads, land] = parts("r-" + id).map(n => k?.sets?.[n]), mine = [...parts("r-" + id), "trip-" + id], now = mine.includes(k?.doing), later = roads?.waiting || land?.waiting, bad = trip?.trouble || roads?.trouble || land?.trouble, stale = r.drawn !== lineKey(r.line);
  if (now) return { text: `Downloading: ${k.done} of ${k.total} files` }; if (later) return { text: waits(k, roads, land) + "." }; if (bad === "space") return { text: "Not enough space on the phone.", act: "Try again" };
  const text = (trip?.at ? `Forecast saved ${when(trip.at)}` : "Forecast not saved yet") + (k?.sets?.["near-" + id]?.at ? " with the area around it" : "") + (roads?.at && land?.at ? `, ${size(((trip?.bytes ?? 0) + (k.sets["near-" + id]?.bytes ?? 0) + roads.bytes + land.bytes) / 1e6)}` : "");
  if (!roads?.at || !land?.at) return { text: text + ". Its map is not saved.", act: "Download the map" }; if (stale) return { text: text + ". The route has changed since its map was saved.", act: "Update the map" };
  if (Date.now() - roads.at > OLD) return { text: text + `. Its map is from ${new Date(roads.at).toLocaleDateString([], { month: "long", year: "numeric" })}.`, act: "Refresh the map" }; return { text: text + (trip?.trouble && trip.at ? ". The last update did not finish; it tries again by itself." : "") };
}
let guess = [null, 0]; function mb() {   // of what "Save for offline" would download
  if (guess[0] !== trips.list) { const have = state()?.sets?.["map-base"]?.at; guess = [trips.list, offline.weigh([...(have ? [] : offline.far("v", [])), ...offline.strip("x", "v", trips.line)]) + 3] } return guess[1];
}
function row(id) {   // in the route's own window
  const line = el("div", { className: "keeping" }), out = trips.kept; if (off()) { line.textContent = out ? `No connection. Forecast from ${when(out)}.` : "No connection."; return line }
  if (busy === id) { line.textContent = "Preparing the download…"; return line } if (!want.routes[id]) { line.append(el("button", { textContent: "Save for offline", disabled: !trips.current, onclick: keepTrip }), ...(failed === id ? [el("span", { textContent: "Could not save. Check the connection and try again." })] : trips.current ? [el("span", { textContent: `About ${size(mb())}` })] : [])); return line }
  const { text, act } = about(id); line.append(el("span", { textContent: failed === id ? "The download could not start." : text }), ...(act || failed === id ? [el("button", { textContent: act ?? "Try again", onclick: keepTrip })] : [])); return line;
}

// ---- Spots: their forecast, warnings and avalanche forecast, and what a spot without its own gets from the forecasts around it
const SPOTS = 30, placed = (lat, lon) => { const [a, b] = [lat, lon].map(v => +v.toFixed(4)); return { lat: a, lon: b, key: offline.keyOf(a, b) } };
async function keepSpot(lat, lon, name) {
  const p = placed(lat, lon), H = hazard, zone = H.zoneAt(await shared.zones().catch(() => []), p.lat, p.lon), u = weather.atPoint(p.lat, p.lon);
  want.spots[p.key] = { lat: p.lat, lon: p.lon, name: String(name).slice(0, 60), live: [forecast.spot(p.lat, p.lon), ...(app.full ? [air.along([{ lat: p.lat, lon: p.lon }])] : []), u.us, ...(p.lat > 41.5 ? [u.canada] : []), ...(zone ? [H.ZONES, H.product(zone), H.centerOf(zone.center)] : [])].map(v => new URL(v).href) };
  if (!hand()) { delete want.spots[p.key]; hand(); throw Error("not taken") } shared.calls(p.lat, p.lon, want.spots[p.key].name); state(true);
}
function dropSpot(key) { delete want.spots[key]; hand(); state(true) }
function aboutSpot(key) { const k = state(), s = k?.sets?.["spot-" + key]; return k?.doing === "spot-" + key ? "Downloading" : s?.at ? `Forecast saved ${when(s.at)}` : s?.trouble === "space" ? "Not enough space on the phone" : waits(k ?? {}, { wifi: want.wifi }) === "Next" ? "Downloading" : waits(k ?? {}, { wifi: want.wifi }) }
// The line in a spot's forecast. name: gives its name
function spotRow(lat, lon, name) {
  const { key } = placed(lat, lon), line = el("div", { className: "keeping" }), say = text => el("span", { role: "status", textContent: text });
  const paint = word => line.replaceChildren(...(want.spots[key] ? [say("Saved for offline"), el("button", { textContent: "Remove", onclick() { dropSpot(key); paint() } })] : [el("button", { textContent: "Save for offline", disabled: off(), async onclick(e) {
    if (Object.keys(want.spots).length >= SPOTS) return paint(`${SPOTS} spots are saved. Remove one first.`); e.currentTarget.disabled = true; try { await keepSpot(lat, lon, name()); paint() } catch { paint("Could not save. Try again.") } } }), ...(word ? [say(word)] : [])])); paint(); return line;
}
// Without a connection: a spot's forecast from the kept ones around it, for its own height where that is known
async function heightAt(lat, lon) {
  for (let z = 12; z >= 8; z--) try { const n = 2 ** z * 256, x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n, g = await groundAt(z, Math.floor(x / 256), Math.floor(y / 256)); return g[Math.floor(y % 256) * 256 + Math.floor(x % 256)] } catch { } return null;
}
async function nearby(lat, lon) {
  const urls = [...Object.values(want.spots).map(s => s.live[0]), ...Object.values(want.routes).flatMap(r => [r.live[0], ...(r.line?.length ? [offline.areaOf(r.line)] : [])])], had = new Map();
  let from = urls.map(u => new URL(u).href), near = []; while (true) {   // a file that is not there yet: the next nearest without it
    near = offline.nearest(from, lat, lon); const gone = []; await Promise.all([...new Set(near.map(p => p.url))].map(async u => { if (!had.has(u)) try { had.set(u, [].concat(await fetched(u))) } catch { gone.push(u) } })); if (!gone.length) break; from = from.filter(u => !gone.includes(u));
  }
  if (!near.length) throw Error("none near"); return { ...offline.blend(near.map(p => ({ km: p.km, a: had.get(p.url)[p.i] })), await heightAt(lat, lon)), nearby: { km: near[0].km, at: Math.min(...near.map(p => offline.from.get(p.url) ?? Infinity)) } };
}
function origin(got, lat, lon) {   // what a forecast shown without a connection is from
  const at = got.nearby ? got.nearby.at : offline.from.get(new URL(forecast.spot(lat, lon)).href); if (!off() || !at || at === Infinity) return null; const km = got.nearby?.km;
  return el("p", { className: "wx", textContent: `No connection. Forecast from ${when(at)}${km > .5 ? `, worked out from saved places nearby, the nearest ${set.metric ? `${km.toFixed(km < 10 ? 1 : 0)} km` : `${(km / 1.609).toFixed(km < 16 ? 1 : 0)} mi`} away` : ""}.` });
}
for (const s of Object.values(want.spots)) shared.calls(s.lat, s.lon, s.name);
shared.kept = { row, changed, spotRow, nearby, origin };

// ---- The window
let shown = "", choice_ = "";
function fill(force) {
  if (!box.open) return; const k = state(), sets = k?.sets ?? {}, there = Object.keys(sets).filter(n => /^map-roads-[a-z]{2}$/.test(n)).map(n => n.slice(10).toUpperCase()), now = JSON.stringify([k && { ...k, free: 0 }, want.wifi, Object.keys(want.routes), Object.keys(want.spots)]); if (!force && now === shown || document.activeElement?.tagName === "SELECT" && !force) return; shown = now; const at = box.scrollTop;
  const act = (textContent, name, go, always) => { const b = el("button", { textContent, ariaLabel: `${textContent}: ${name}`, disabled: !always && !k?.online, async onclick() { b.disabled = true; try { await go(); word.textContent = "" } catch { word.textContent = "Could not start the download. Check the connection and try again." } state(true); fill(true) } }); return b }, word = el("p", { className: "soft", role: "status" });
  const sure = (textContent, name, go) => { const b = act(textContent, name, async () => { }, true); b.onclick = () => { if (b.textContent === textContent) { b.textContent = "Really?"; return } go(); state(true); fill(true); trips.show() }; return b };
  const routes = Object.keys(want.routes).filter(id => trips.ids().includes(id)).map(id => { const a = about(id), name = trips.name(id); return el("div", { className: "keep" }, el("span", {}, name, el("small", { textContent: a.text })), ...(a.act ? [act(a.act, name, () => mapOf(id))] : []), sure("Remove", name, () => { forget(id); hand() })) });
  const spots = Object.entries(want.spots).map(([key, s]) => el("div", { className: "keep" }, el("span", {}, s.name, el("small", { textContent: aboutSpot(key) })), act("Open", s.name, async () => { box.close(); openSpot(s.lat, s.lon) }, true), sure("Remove", s.name, () => dropSpot(key))));
  const regions = there.map(c => { const [r, t] = parts(c.toLowerCase()).map(n => sets[n]), now = [r, t].some(s => s?.waiting) || parts(c.toLowerCase()).includes(k.doing); return el("div", { className: "keep" }, el("span", {}, NAMES[c] ?? c, el("small", { textContent: parts(c.toLowerCase()).includes(k.doing) ? `Downloading ${Math.floor(k.done / (k.total || 1) * 100)}%` : now ? waits(k, r, t) : r?.trouble || t?.trouble ? "Did not finish" : r?.at ? `${size((r.bytes + (t?.bytes ?? 0)) / 1e6)}, ${new Date(r.at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}` : "" })), ...(now ? (app.stopMap ? [act("Stop", NAMES[c], async () => parts(c.toLowerCase()).forEach(n => app.stopMap(n)), true)] : []) : [act(r?.trouble || t?.trouble ? "Try again" : "Refresh", NAMES[c], () => regionOf(c)), sure("Remove", NAMES[c], () => parts(c.toLowerCase()).forEach(n => app.dropMap(n)))])) });
  const pick = el("select", { ariaLabel: "Region", onchange() { choice_ = pick.value; get.disabled = !choice_ || !k?.online } }, el("option", { value: "", textContent: "Choose a state or province" }), ...Object.entries(NAMES).filter(([c]) => !there.includes(c)).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => el("option", { value: c, textContent: n }))); pick.value = there.includes(choice_) ? "" : choice_;
  const get = act("Download", "map of the region", async () => { const c = pick.value; if (c) { await regionOf(c); choice_ = "" } }); get.disabled = !pick.value || !k?.online;
  const net = el("select", { ariaLabel: "Connection for forecasts", onchange() { want.wifi = net.value === "1"; hand(); state(true); net.blur() } }, el("option", { value: "0", textContent: "Any connection" }), el("option", { value: "1", textContent: "Wi-Fi only" })); net.value = want.wifi ? "1" : "0";
  box.replaceChildren(el("h2", { id: "offtitle", textContent: "Offline use" }), ...(k?.online === false ? [el("p", { textContent: "No connection now." })] : []), ...(k?.doing && k.doing !== "page" ? [el("progress", { max: k.total || 1, value: k.done, ariaLabel: "Download" })] : []), word,
    el("div", { className: "item" }, el("b", { textContent: "Routes" }), ...(routes.length ? [...routes, el("p", { className: "soft", textContent: "Each with rougher forecasts for the area around it." })] : [el("p", { className: "soft", textContent: "Open a route’s forecast and choose Save for offline." })])),
    el("div", { className: "item" }, el("b", { textContent: "Spots" }), ...(spots.length ? spots : [el("p", { className: "soft", textContent: "Open a spot’s forecast and choose Save for offline." })])),
    ...(routes.length || spots.length ? [el("div", { className: "item" }, el("p", { className: "soft", textContent: "Forecasts, avalanche forecasts and warnings update by themselves every few hours." }), net)] : []),
    el("div", { className: "item" }, el("b", { textContent: "Base map" }), ...regions, el("p", { className: "soft", textContent: "Main roads, names and terrain of a whole region." + (app.stopMap ? "" : " Keep the app open while it downloads.") }), el("div", { className: "keep" }, pick, get)),
    el("div", { className: "ends" }, ...(routes.length || spots.length ? [act("Update now", "forecasts", async () => app.keepNow())] : []), ...(routes.length || spots.length || Object.keys(sets).some(n => n.startsWith("map-")) ? [sure("Delete offline data", "all", () => { Object.keys(want.routes).forEach(forget); want.spots = {}; hand(); app.dropMap("map-") })] : []), el("button", { textContent: "Close", onclick: () => box.close() }))); box.scrollTop = at;
}
$("offopen").hidden = false; $("offopen").onclick = () => { box.showModal(); fill(true) }; box.onclick = e => { if (e.target === box) box.close() };

// ---- The connection, and downloads that go on
let online = null, seen = ""; const GONE = "No connection: only saved routes, spots and maps.";
function look() {
  if (document.hidden) return; const k = state(); if (!k) return; if (k.online !== online) { const first = online === null; online = k.online; document.body.classList.toggle("away", !online); trouble("offline", online ? "" : GONE); if (!first || !online) document.dispatchEvent(new Event("connection")); if (online) changed() }
  fill(); const now = JSON.stringify([k.doing, k.done, k.sets]); if (now !== seen) { seen = now; const line = document.querySelector("#trip .keeping"); if (line && trips.current && !line.contains(document.activeElement)) line.replaceWith(row(trips.current)) }
}
setInterval(look, 2500); document.addEventListener("visibilitychange", look); hand(); look();

// ---- Home screen widgets (android/src/WidgetData.java): the units, where the routes start and the spots whose full forecast was opened last
if (app.widgets) {
  const SEEN = "highroute-spots"; let spots = []; try { const a = JSON.parse(localStorage.getItem(SEEN)); if (Array.isArray(a)) spots = a } catch { }
  const short = s => String(s).slice(0, 60), tell = () => app.widgets(JSON.stringify({ metric: !!set.metric, cm: !!set.cm, spots, routes: shared.routes.read().filter(r => r.points.length).slice(0, 200).map(r => ({ id: r.id, name: short(r.name || "Route without a name"), lat: r.points[0].lat, lon: r.points[0].lon })) }));
  shared.lookedAt = (lat, lon, name) => { spots = [{ name: short(name), lat, lon }, ...spots.filter(s => Math.abs(s.lat - lat) > .002 || Math.abs(s.lon - lon) > .002)].slice(0, 12); try { localStorage.setItem(SEEN, JSON.stringify(spots)) } catch { } tell() };
  shared.widget = (lat, lon, name) => { shared.lookedAt(lat, lon, name); if (!app.addWidget(lat, lon, short(name))) alert("Press and hold on the home screen, choose Widgets, then High Route.") };
  if (app.addMap) shared.widgetMap = (lat, lon, name) => { shared.lookedAt(lat, lon, name); if (!app.addMap(lat, lon, short(name))) shared.widget(lat, lon, name) };
  for (const e of ["routes", "units", "visibilitychange"]) document.addEventListener(e, tell); tell();
}

// ---- A newer version of the app: said once when the app opens, and under About until it is installed. Asked at most once an hour, and each time About is opened.
// Versions up to 8 cannot tell which one they are
const APK = "https://github.com/highroutewx/highroutewx.github.io/releases/latest/download/HighRoute.apk", APP = "highroute-app";
async function newer(about) {
  if (document.hidden) return; const mine = app.version?.() || 8; let was = {}; try { was = JSON.parse(localStorage.getItem(APP)) ?? {} } catch { } const keepIt = () => { try { localStorage.setItem(APP, JSON.stringify(was)) } catch { } };
  if (!(Date.now() - was.at < (about ? 6e4 : 36e5))) try { const n = /^android-(\d+)$/.exec((await fetched("https://api.github.com/repos/highroutewx/highroutewx.github.io/releases/latest")).tag_name); if (n) { was.newest = +n[1]; was.at = Date.now(); keepIt() } } catch { }
  const out = was.newest > mine, ask = $("updater"); const told = app.version?.(); $("newer").hidden = !out && !told; if (!out) { $("newer").replaceChildren(told ? `App version 1.${mine}${was.newest ? ", the newest" : ""}` : ""); return }
  $("newer").replaceChildren(el("a", { href: APK, textContent: `Update the app to version 1.${was.newest}` }));
  if (was.later >= was.newest || document.querySelector("dialog[open]")) return;
  $("updatenote").textContent = `Version 1.${was.newest} of the app is out. Open the downloaded file to install it. Your routes stay.`; $("updatenow").href = APK;
  let go = false; $("updatenow").onclick = () => { go = true; ask.close() }; $("updatelater").onclick = () => ask.close(); ask.onclose = () => { if (!go) { was.later = was.newest; keepIt() } }; ask.showModal();
}
$("info").addEventListener("click", () => newer(true)); setTimeout(newer, 2500); document.addEventListener("visibilitychange", () => setTimeout(newer, 1000));
})();
