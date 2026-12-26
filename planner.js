// The route planner: drawing, importing and saving routes, their times, and the forecast along the way. The numbers come from trails.js, trip.js and forecast.js
"use strict";
(() => {
const FC = forecast, P = trip, H = hazard, HOUR = P.HOUR, { amount, svg, when, windRow, bandOf, downfall } = shared, planning = () => set.mode === "route";
map.createPane("risks").style.cssText = "z-index:415;pointer-events:none"; map.createPane("others").style.cssText = "z-index:417;pointer-events:none"; map.createPane("route").style.cssText = "z-index:420;pointer-events:none";

// ---- The routes kept on this device. A route: { id, name, type, pace, start, points }. A point: { id, lat, lon, line: the way there from the point before, how: "snap" | "straight" | "file", stop, name, stay, fixed, clock: recorded times of the way there }. recorded: whether these count.
// Points are never changed, only replaced: that makes undoing simple
const LEFT = "highroute-routes", newId = () => Math.random().toString(36).slice(2, 10), soon = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.setHours(8, 0, 0, 0) };
const blank = () => ({ id: newId(), name: "", type: route?.type ?? "hike", pace: route?.pace ?? "normal", start: soon(), points: [] });
let route = null, book = (() => { try { const a = JSON.parse(localStorage.getItem(LEFT)); return Array.isArray(a?.routes) ? a : null } catch { return null } })() ?? { open: null, routes: [] };
route = book.routes.find(r => r.id === book.open) ?? blank();
const digits = (k, v) => typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(5) : v;
let wrote = (() => { try { return localStorage.getItem(LEFT) } catch { return null } })();
// Another tab may have changed the routes since: they are taken over here, or this tab would undo that. keep: the open route stays as it is here
function fresh(keep) {
  let text = null, got; try { text = localStorage.getItem(LEFT) } catch { } if (text === null || text === wrote) return; wrote = text; try { got = JSON.parse(text) } catch { } if (!Array.isArray(got?.routes)) return;
  const had = book.routes.some(r => r.id === route.id), now = got.routes.find(r => r.id === route.id); book.routes = got.routes; if (!keep && (now ? plain(now) !== plain(route) : had)) adopt(now ?? blank()); else { if (now && !keep) route = now; paintOthers() }
}
const plain = r => JSON.stringify({ ...r, edited: undefined }, digits);
function save() { try { const text = JSON.stringify(book, digits); localStorage.setItem(LEFT, text); wrote = text; trouble("store") } catch { trouble("store", "This route could not be saved: the browser's storage is full.") } }
function store() {
  const old = book.routes.find(r => r.id === route.id), changed = old !== route && (old || route.points.length > 1); fresh(true); if (changed && route.points.length > 1) route = { ...route, edited: Date.now() };
  const i = book.routes.findIndex(r => r.id === route.id); if (route.points.length > 1) i < 0 ? book.routes.unshift(route) : book.routes[i] = route; else if (i >= 0 && !route.points.length) book.routes.splice(i, 1); book.open = route.id;
  save(); if (changed) document.dispatchEvent(new Event("routes"))
}
let past = [], drawing = false, more = false; if (set.snap === undefined) set.snap = true;
function change(points, undoable = true) { if (undoable) { past.push(route.points); if (past.length > 60) past.shift() } route = { ...route, points }; store(); paint(); work() }
const alter = (id, props, undoable) => change(route.points.map(p => p.id === id ? { ...p, ...props } : p), undoable);

// ---- Following roads and trails. Tiles of OpenFreeMap, at most 4 at a time; each is kept as its lines
const tiles = new Map(), waiting = []; let loading = 0, source = null;
const pump = () => { while (loading < 4 && waiting.length) { loading++; waiting.shift()().finally(() => { loading--; pump() }) } };
const address = () => source ??= fetched("https://tiles.openfreemap.org/planet").then(a => a.tiles[0]).catch(e => { source = null; throw e });
function linesOf(x, y) {
  const k = x + "," + y; let had = tiles.get(k); if (had) { tiles.delete(k); tiles.set(k, had); return had }
  had = new Promise((done, fail) => { waiting.push(async () => { try { const r = await fetch((await address()).replace("{z}", trails.Z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return done([]); if (!r.ok) throw Error(r.status); done(trails.read(await r.arrayBuffer(), x, y)) } catch (e) { tiles.delete(k); fail(e) } }); pump() });
  tiles.set(k, had); if (tiles.size > 400) tiles.delete(tiles.keys().next().value); return had;
}
const WHY = { none: "", far: "Too far apart to follow trails: drawn as a straight line. Add points in between.", apart: "No connected way there: drawn as a straight line.", failed: "Trails could not be loaded: drawn as a straight line." };
let chain = Promise.resolve(), jobs = 0, said = "";
const at = p => [p.lat, p.lon], still = (p, q) => p.lat === q.lat && p.lon === q.lon, resume = () => { for (const p of route.points) if (p.how === "wait") find(p.id) };
// How near a road or trail must be for a point to go onto it: some pixels on the screen when the point is placed, so that zooming in allows a point beside a trail
const nearby = lat => Math.min(1200, Math.max(6, 18 * 40075017 / 256 / 2 ** map.getZoom() * Math.cos(lat * Math.PI / 180)));
// The way to a point from the one before, one after the other, as a snapped point moves onto its trail. moves: whether the points may
function find(id, moves = true) {
  if (!jobs++) said = ""; trouble("snap", "Following trails…");
  chain = chain.then(async () => {
    const i = route.points.findIndex(p => p.id === id); if (i < 1) return; const a = route.points[i - 1], b = route.points[i], reach = [a, b].map(p => p.near ?? nearby(p.lat));
    let got; try { got = await trails.leg(at(a), at(b), linesOf, reach) } catch { got = { why: "failed" } }
    const now = route.points, j = now.findIndex(p => p.id === id); if (j < 1 || now[j].how !== "wait" || !still(now[j], b) || !still(now[j - 1], a)) return;   // moved in the meantime: another search follows
    const next = now.slice(), A = now[j - 1], B = now[j], first = j === 1 && moves, last = moves && !(now[j + 1] && now[j + 1].how !== "straight" && now[j + 1].how !== "wait"); if (got.points) {
      const line = got.points.slice(); if (!first && P.meters(at(a), line[0]) > 1) line.unshift(at(a)); if (!last && P.meters(at(b), line.at(-1)) > 1) line.push(at(b));
      if (first) next[0] = { ...A, lat: line[0][0], lon: line[0][1] }; next[j] = { ...B, lat: line.at(-1)[0], lon: line.at(-1)[1], line, how: "snap" }; if (now[j + 1] && last) next[j + 1] = { ...now[j + 1], line: [line.at(-1), ...now[j + 1].line.slice(1)] };
    } else { said = WHY[got.why] || said; const start = first && got.start || at(a), end = last && got.end || at(b); if (first) next[0] = { ...A, lat: start[0], lon: start[1] }; next[j] = { ...B, lat: end[0], lon: end[1], line: [start, end], how: "straight" }; if (now[j + 1] && last) next[j + 1] = { ...now[j + 1], line: [end, ...now[j + 1].line.slice(1)] } }
    change(next, false);
  }).catch(() => { }).finally(() => { if (!--jobs) trouble("snap", said) });
}
function add(latlng) {
  const { lat, lng: lon } = latlng, prev = route.points.at(-1), p = { id: newId(), lat, lon, near: nearby(lat), ...(prev ? { line: [at(prev), [lat, lon]], how: set.snap ? "wait" : "straight" } : {}) }; trouble("snap"); change([...route.points, p]); if (prev && set.snap) find(p.id);
}
function redo(points, ids) { change(points); for (const id of ids) { const p = route.points.find(q => q.id === id); if (p?.how === "wait") find(id, false) } }
function moved(id, { lat, lng: lon }) {
  const i = route.points.findIndex(p => p.id === id), a = route.points[i - 1], b = route.points[i + 1], next = route.points.slice(), how = set.snap ? "wait" : "straight"; next[i] = { ...next[i], clock: undefined, split: undefined, lat, lon, near: nearby(lat), ...(a ? { line: [at(a), [lat, lon]], how } : {}) }; if (b) next[i + 1] = { ...b, clock: undefined, line: [[lat, lon], at(b)], how }; change(next);
  if (set.snap) { if (a) find(id); if (b) find(b.id, !a) }
}
// Back to the start by the same way: one more point, so that Undo takes all of it back. The place to turn around becomes a stop
let returned = null, wasDrawing = false; const canReturn = () => route.points.length > 1 && P.meters(at(route.points[0]), at(route.points.at(-1))) > 30;
function goBack() {
  if (!canReturn()) return; const id = route.id, turn = route.points.at(-1).id; wasDrawing = drawing; drawing = false; map.closePopup(); paint(); show();
  chain = chain.then(() => {   // once the last points are on their trails
    if (route.id !== id || route.points.at(-1).id !== turn || !canReturn()) return; const rest = route.points.slice(1), start = route.points[0], line = rest.flatMap((p, i) => i ? p.line.slice(1) : p.line).reverse();
    change([...route.points.slice(0, -1), { ...route.points.at(-1), stop: true, stay: route.points.at(-1).stay ?? 0 }, { id: newId(), lat: start.lat, lon: start.lon, line, how: rest.every(p => p.how === "straight") ? "straight" : "snap" }]); returned = route.points; paint();
  });
}
function drop(id) {
  const i = route.points.findIndex(p => p.id === id), p = route.points[i], b = route.points[i + 1], next = route.points.filter(q => q !== p); if (!next.length) return change([]);
  if (i === 0) { const { line, how, fixed, clock, ...rest } = next[0]; next[0] = rest; return change(next) } if (!b) return change(next);
  const whole = p.split || p.how === "file" || b.how === "file"; next[i] = { ...b, clock: whole && p.clock && b.clock ? P.join(p.clock, P.long(p.line), b.clock, P.long(b.line)) : undefined, fixed: null, split: b.split && p.split, line: whole ? [...p.line, ...b.line.slice(1)] : [at(next[i - 1]), at(b)], how: whole ? b.how : set.snap ? "wait" : "straight" }; whole ? change(next) : redo(next, [b.id]);
}
// A new point halfway to a point, dragged from the line to where it belongs, or left on the line without a place. An imported line is kept, but for the part near it: the farther it is dragged, the longer that part
function halfway(id, to) {
  const i = route.points.findIndex(p => p.id === id), b = route.points[i], a = route.points[i - 1]; if (!a) return; const all = P.long(b.line), cut = (from, till) => ({ line: P.piece(b.line, from, till), clock: b.clock && all ? P.part(b.clock, from / all, till / all) : undefined }), put = (...some) => { const next = route.points.slice(); next.splice(i, 1, ...some); return next };
  const [lat, lon] = P.piece(b.line, 0, all / 2).at(-1), s = { id: newId(), lat, lon, near: 8, split: true, how: b.how, ...cut(0, all / 2) }; if (!to) { change(put(s, { ...b, ...cut(all / 2, all) })); return s }
  const how = set.snap ? "wait" : "straight", n = { id: s.id, lat: to.lat, lon: to.lng, near: nearby(to.lat), how }, wide = 2 * P.meters([lat, lon], [n.lat, n.lon]) + 50, straight = (p, q) => ({ line: [at(p), at(q)], how, clock: undefined }); let next, end = b;
  if (b.how === "file" && wide < all * .4) { const p = cut(0, all / 2 - wide), q = cut(all / 2 + wide, all), kept = ([lat, lon]) => ({ id: newId(), lat, lon, near: 8 }), from = { ...kept(p.line.at(-1)), ...p, how: "file" }; end = kept(q.line[0]); next = put(from, { ...n, ...straight(from, n) }, { ...end, ...straight(n, end) }, { ...b, ...q }) }
  else next = put({ ...n, ...straight(a, n) }, { ...b, ...straight(n, b), split: undefined });
  change(next); if (set.snap) { find(n.id); find(end.id, false) } return n;
}
function stopHere(latlng) {   // a stop on the line, which cuts the way there in two
  let best = null; route.points.forEach((p, i) => { if (!i) return; const o = P.onLine(p.line, at({ lat: latlng.lat, lon: latlng.lng })); if (o && (!best || o.far < best.far)) best = { ...o, k: i } }); if (!best) return;
  const b = route.points[best.k], cut = best.d / P.long(b.line), clock = b.clock && cut > 0 && cut < 1 ? [P.part(b.clock, 0, cut), P.part(b.clock, cut, 1)] : [], s = { id: newId(), lat: best.at[0], lon: best.at[1], near: 8, line: [...b.line.slice(0, best.i + 1), best.at], how: b.how, stop: true, stay: clock[0] && route.recorded ? 0 : 15, split: true, clock: clock[0] }, next = route.points.slice(); next.splice(best.k, 1, s, { ...b, line: [best.at, ...b.line.slice(best.i + 1)], fixed: null, clock: clock[1] }); change(next); return s;
}

// ---- On the map
let drawnLines = [], pins = L.layerGroup().addTo(map), here = null; const renderer = L.svg({ pane: "route", padding: .4 });
// A trip that starts after the forecast ends is gray until the forecast reaches it
// ---- The time zone where a route starts, kept on this device. Until it is known, times are the device's
const ZONES = "highroute-zones"; let zones = (() => { try { return JSON.parse(localStorage.getItem(ZONES)) ?? {} } catch { return {} } })(); const zoneAsked = new Map();
function zoneOf(r = route) {
  const p = r?.points?.[0]; if (!p) return undefined; const k = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`; if (zone.known(zones[k])) return zones[k];
  if (r === route && Date.now() - (zoneAsked.get(k) ?? 0) > 2 * MINUTE) { zoneAsked.set(k, Date.now()); zone.find(p.lat, p.lon, fetched).then(z => { const all = Object.entries({ ...zones, [k]: z }); zones = Object.fromEntries(all.slice(-300)); try { localStorage.setItem(ZONES, JSON.stringify(zones)) } catch { } if (planning() && !sliding) show() }).catch(() => { }) }
  return undefined;
}
const zoned = (t, r = route) => zone.other(t, zoneOf(r)) ? zone.name(t, zoneOf(r)) : "";   // named only where it is not the device's
const DAYS = 15, nowish = () => Math.floor(Date.now() / MINUTE) * MINUTE, lastly = () => nowish() + DAYS * 24 * HOUR, distant = r => r.start > lastly(), GRAY = "#aab4b0", begins = r => { const z = zoneOf(r), [y, m, d, h, i] = zone.parts(r.start, z), t = zone.at(z, y, m, d - DAYS, h, i); return new Date(t).toLocaleDateString([], { month: "short", day: "numeric", timeZone: z, ...(zone.parts(t, z)[0] === zone.parts(Date.now(), z)[0] ? {} : { year: "numeric" }) }) };
let grays = ""; const graysNow = () => [route, ...book.routes].filter(distant).map(r => r.id).join();
setInterval(() => { if (!document.hidden && planning() && !drawing && grays !== graysNow()) { paint(); show(); sky() } }, 5 * MINUTE);
// The other routes kept here: a click opens one with its forecast
const others = L.layerGroup().addTo(map), otherPen = L.svg({ pane: "others", padding: .4 }); let othersNow = [];
function paintOthers() {
  const next = planning() ? book.routes.filter(r => r.id !== route.id && r.points.length > 1) : []; if (next.length === othersNow.length && next.every((r, i) => r === othersNow[i]) && grays === graysNow()) return; othersNow = next; others.clearLayers();
  for (const r of next) { const path = r.points.slice(1).map(p => p.line); for (const look of [{ color: "#04130c", weight: 6, opacity: .7 }, { color: distant(r) ? GRAY : "#c9a6ff", weight: 3, opacity: 1 }]) L.polyline(path, { renderer: otherPen, interactive: false, smoothFactor: 1, lineJoin: "round", ...look }).addTo(others);
    L.polyline(path, { renderer: otherPen, color: "#000", opacity: 0, weight: 22 }).on("click", e => { if (drawing) return; L.DomEvent.stop(e); clearTimeout(leaving); map.closePopup(); switchTo(r); openUp() }).bindTooltip(el("span", { textContent: (r.name || "Route without a name") + (distant(r) ? `, forecast from ${begins(r)}` : "") }), { sticky: true }).addTo(others) }
}
// Whether the last part goes back over all the others: drawn once, as the dashes of two lines on each other would look like none
function retraced(rest) { const way = rest.slice(0, -1).flatMap((p, i) => i ? p.line.slice(1) : p.line), back = rest.at(-1)?.line ?? []; return rest.length > 1 && way.length === back.length && way.every((p, i) => still({ lat: p[0], lon: p[1] }, { lat: back[back.length - 1 - i][0], lon: back[back.length - 1 - i][1] })) }
// Between the points, while drawing: small ones to drag, where there is room for them on the screen
const halves = L.layerGroup().addTo(map);
function paintHalves() {
  halves.clearLayers(); if (!planning() || !drawing) return; const spot = p => map.latLngToLayerPoint(p), there = route.points.map(p => spot(at(p)));
  route.points.forEach((p, i) => {
    if (!i || p.how === "wait") return; const mid = P.piece(p.line, 0, P.long(p.line) / 2).at(-1), s = mid && spot(mid); if (!s || there.some(q => q.distanceTo(s) < 24)) return; there.push(s);
    const m = L.marker(mid, { draggable: true, title: "Drag to add a point", alt: "Add a point here", zIndexOffset: -500, icon: L.divIcon({ className: "pin", html: '<div class="half"></div>' }) }); m.on("dragend", () => halfway(p.id, m.getLatLng().wrap())).on("click", () => { const s = halfway(p.id); if (s) pointPopup(s.id) }).addTo(halves);
  });
}
map.on("zoomend", paintHalves);
const stopsOf = (r = route) => r.points.filter((p, i, a) => i === 0 || i === a.length - 1 || p.stop);
function paint() {
  paintOthers(); grays = graysNow(); const gray = distant(route); drawnLines.forEach(l => l.remove()); drawnLines = []; pins.clearLayers(); const on = planning(), rest = route.points.slice(1), there = retraced(rest) ? rest.slice(0, -1) : rest;
  for (const [look, pane] of [[{ color: "#04130c", weight: 7, opacity: .75 }], [{ color: gray ? GRAY : "#3fdc97", weight: 3.6, opacity: 1 }]]) for (const straight of [false, true]) { const part = there.filter(p => (p.how === "straight" || p.how === "wait") === straight).map(p => p.line); if (part.length) drawnLines.push(L.polyline(part, { renderer, interactive: false, smoothFactor: 1, lineJoin: "round", ...look, ...(straight && look.weight < 5 ? { dashArray: "7 7" } : {}) }).addTo(map)) }
  if (on) {
    if (rest.length) drawnLines.push(L.polyline(rest.map(p => p.line), { color: "#000", opacity: 0, weight: 22 }).on("click", e => { if (drawing) return; L.DomEvent.stop(e); linePopup(e.latlng) }).addTo(map));
    const stops = stopsOf(); for (const p of drawing ? route.points : stops) { const n = stops.indexOf(p), name = n < 0 ? "Point of the route" : p.name || label(n, stops.length), m = L.marker(at(p), { draggable: drawing, title: name, alt: name, zIndexOffset: n < 0 ? 0 : 500, icon: L.divIcon({ className: "pin", html: n < 0 ? "<div></div>" : `<div class="stop${gray ? " later" : ""}">${n + 1}</div>` }) }); m.on("dragend", () => moved(p.id, m.getLatLng())).on("click", () => { if (drawing && p === route.points[0] && route.points.length > 2) return add(m.getLatLng()); pointPopup(p.id) }).addTo(pins) }
  }
  paintHalves(); zoomByClicks(); $("rdraw").setAttribute("aria-pressed", drawing); $("rsnap").setAttribute("aria-pressed", set.snap); $("rsnap").hidden = !drawing; $("rback").hidden = !drawing && !canReturn(); $("routes").classList.toggle("drawing", drawing); $("rundo").hidden = !drawing && returned !== route.points; $("rback").disabled = !canReturn(); $("rsync").hidden = drawing; $("rundo").disabled = !past.length; $("map").style.cursor = on && drawing ? "crosshair" : "";
}
const label = (n, count) => n === 0 ? "Start" : n === count - 1 ? "End" : `Stop ${n + 1}`;
function pointPopup(id) {
  const p = route.points.find(q => q.id === id), stops = stopsOf(), n = stops.indexOf(p), i = route.points.indexOf(p), middle = i > 0 && i < route.points.length - 1, name = el("input", { value: p.name ?? "", placeholder: "Name", ariaLabel: "Name of this stop", maxLength: 60, onchange: () => alter(id, { name: name.value.trim() }) });
  popup(at(p), el("div", { className: "pop" }, el("h2", { textContent: n < 0 ? "Point of the route" : label(n, stops.length) }), ...(n < 0 ? [] : [name]), ...(n < 0 || stops.length < 2 ? [] : [el("button", { textContent: "Set times", onclick() { map.closePopup(); openUp("points", n) } })]), ...(middle ? [el("button", { textContent: p.stop ? "No stop here" : "Make this a stop", onclick() { map.closePopup(); alter(id, p.stop ? { stop: false, stay: 0, fixed: null } : { stop: true, stay: 15 }) } })] : []), ...(drawing ? [el("button", { textContent: "Delete point", onclick() { map.closePopup(); drop(id) } })] : [])));
}
function linePopup(latlng) { popup(latlng, el("div", { className: "pop" }, el("h2", {}, el("button", { className: "go", textContent: route.name || "Route", title: "Forecast for this route", onclick() { map.closePopup(); openUp() } })), el("button", { textContent: "Add a stop here", onclick() { map.closePopup(); const s = stopHere(latlng); if (s) pointPopup(s.id) } }), deleter(() => route.id))) }
// A click on the map adds a point while drawing. Otherwise it leaves the route, which stays under Routes; but not a click that only closes a popup or the menu, nor one of a double click to zoom in
let closing = false, leaving = 0;
$("map").addEventListener("pointerdown", () => { closing = !$("menu").hidden || !!document.querySelector(".leaflet-popup") }, true);
map.on("click", e => { if (!planning()) return; if (drawing) return add(e.latlng.wrap()); clearTimeout(leaving); if (closing || !route.points.length) return; const was = route.id; leaving = setTimeout(() => { if (planning() && !drawing && route.id === was) switchTo(blank()) }, 300) });
map.on("dblclick zoomstart movestart", () => clearTimeout(leaving));
// A double click or tap on the last point ends the drawing: its second click adds nothing and does not zoom. It may land on the marker that the first one just made
let tapped = null, zoomBack = 0;
$("map").addEventListener("click", e => {
  if (!drawing || !planning()) return tapped = null; const before = tapped; tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY }; if (!before || e.timeStamp - before.t > 400 || Math.hypot(e.clientX - before.x, e.clientY - before.y) > 24) return;
  e.stopImmediatePropagation(); e.preventDefault(); tapped = null; if (route.points.length > 1) { drawing = false; map.closePopup(); paint(); show() }
}, true);
function zoomByClicks() { clearTimeout(zoomBack); if (drawing) map.doubleClickZoom.disable(); else zoomBack = setTimeout(() => map.doubleClickZoom.enable(), 500) }

// ---- Heights along the line
async function heights(list) {
  const z = list.at(-1).d > 60000 ? 12 : 13, all = 256 * 2 ** z, spots = list.map(s => { const [x, y] = trails.unit(s.lat, s.lon).map(v => v / trails.SIDE / 2 ** trails.Z * all - .5); return [x, y] }), need = new Map(), tile = (x, y) => [Math.floor(x / 256), Math.floor(y / 256)].join();
  for (const [x, y] of spots) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = tile(Math.floor(x) + a, Math.floor(y) + b); if (!need.has(k)) need.set(k, null) }
  const got = await Promise.allSettled([...need.keys()].map(async k => need.set(k, await groundAt(z, ...k.split(","))))), pick = (x, y) => need.get(tile(x, y))?.[(y & 255) * 256 + (x & 255)] ?? null;
  const raw = spots.map(([x, y]) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, q = [pick(i, j), pick(i + 1, j), pick(i, j + 1), pick(i + 1, j + 1)]; return q.includes(null) ? null : (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[2] * (1 - u) + q[3] * u) * v });
  return { h: P.smooth(raw), failed: got.some(g => g.status === "rejected") };
}

// ---- The trip worked out: samples with heights, times, forecast
let land = null, turnLand = 0, risks = null, list = null, plan = null, weatherAt = null, turnPlan = 0, turnSky = 0, wake, skyState = "";
const rough = r => JSON.parse(JSON.stringify(r.points, digits)), sampled = points => P.samples(points, P.spacing(points.reduce((s, p) => s + (p.line ? P.long(p.line) : 0), 0)));
async function work() {
  const mine = ++turnPlan; if (route.points.length < 2) { list = plan = weatherAt = land = risks = null; trouble("heights"); return show() }
  const next = sampled(rough(route)); if (!(next.at(-1).d > 0)) { list = plan = weatherAt = land = risks = null; return show() } const same = list?.whole && list.length === next.length && next.every((s, i) => s.lat === list[i].lat && s.lon === list[i].lon);
  if (same) { next.forEach((s, i) => { s.h = list[i].h }); next.whole = true } else { land = null; ++turnLand; if (list) show(); const got = await heights(next); if (mine !== turnPlan) return; next.forEach((s, i) => { s.h = got.h[i] }); next.whole = !got.failed; trouble("heights", got.failed ? "Some heights could not be loaded: times may be too short." : ""); weatherAt = land = null }
  list = next; timing(); sky(); study(); shared.kept?.changed();
}
function timing() { if (!list) return show(); [planned, plan] = plans(route, list); show() }
function plans(r, list) { const first = P.schedule(list, stopsOf(r), r.type, r.pace, r.start, r.recorded ? r.points.map(p => p.clock) : null), g = seen(r, list); return [first, g ? P.moved(list, first, g.d, g.at) : first] }

// ---- On the way: where the traveler said to be ("I'm here"), kept on this device only and beside the route, whose own plan stays as it is
const GOING = "highroute-going"; let planned = null, finding = false, marker = null;
let been = (() => { try { return JSON.parse(localStorage.getItem(GOING)) ?? {} } catch { return {} } })();
const seen = (r = route, l = list) => { const g = been[r.id]; return g && g.start === r.start && Math.abs(g.whole - l.at(-1).d) < 5 && g.at >= r.start && g.at <= Date.now() + MINUTE ? g : null };
const underway = () => !!plan && plan.start < Date.now() && plan.end > Date.now(), over = () => !!plan && plan.end <= Date.now();
function note(d) { if (d === null) delete been[route.id]; else been[route.id] = { start: route.start, whole: list.at(-1).d, d, at: Date.now() }; for (const id in been) if (Date.now() - been[id].at > 40 * 24 * HOUR) delete been[id]; try { localStorage.setItem(GOING, JSON.stringify(been)) } catch { } timing(); sky() }
function imHere() {
  if (finding || !list) return; const from = list, id = route.id, done = text => { finding = false; trouble("going", text); if (text) setTimeout(() => trouble("going"), 9000); show() }; finding = true; trouble("going"); show();
  if (!navigator.geolocation) return done("Your location is not available.");
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    if (id !== route.id || !list || list.length !== from.length) return done(""); if (c.accuracy > 1000) return done("Your location is not exact enough yet. Try again in a moment.");
    let { least, all } = P.passes(list, [c.latitude, c.longitude]); if (least > Math.max(250, c.accuracy * 1.5)) return done(`You are ${far(least)} from the route. The times stay as they are.`);
    // Where the route passes here more than once: what is behind for certain is left out, and the rest is asked
    const g = seen(), ahead = g ? all.filter(q => q.d > g.d - 200) : all; if (ahead.length) all = ahead; done("");
    if (all.length < 2) return note(all[0].d); const now = Date.now(), best = all.reduce((a, b) => Math.abs(P.timeAt(list, plan, b.d, now) - now) < Math.abs(P.timeAt(list, plan, a.d, now) - now) ? b : a);
    if (all.length > 5) all = all.slice().sort((a, b) => Math.abs(a.d - best.d) - Math.abs(b.d - best.d)).slice(0, 5).sort((a, b) => a.d - b.d);
    $("book").replaceChildren(el("h2", { id: "booktitle", textContent: "Where on the route?" }), el("p", { className: "soft", textContent: "It passes here more than once." }), el("div", { className: "passes" }, ...all.map(q => el("button", { className: q === best ? "best" : "", onclick: () => { $("book").close(); note(q.d) } }, el("b", { textContent: `At ${far(q.d)}` }), `, planned ${clockOf(P.timeAt(list, planned, q.d))}`))), el("button", { textContent: "Cancel", onclick: () => $("book").close() })); $("book").showModal();
  }, () => done("Your location is not available."), { enableHighAccuracy: true, maximumAge: 15000, timeout: 40000 });
}
function going() {   // how the trip stands, from its start until a day after its end
  if (!plan || plan.start > Date.now() || plan.end < Date.now() - 24 * HOUR) return []; const g = plan.at ? seen() : null, min = g ? Math.round(plan.late / MINUTE) : 0, at = P.where(list, plan, Date.now()).d, whole = far(list.at(-1).d);
  const text = over() ? g && g.d > list.at(-1).d - 60 ? "Finished." : "By the plan this trip is over." : g ? `${Math.abs(min) < 3 ? "On time" : `${lasts(Math.abs(min))} ${min > 0 ? "behind" : "ahead of"} plan`} at ${new Date(g.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zoneOf() })}. Now about ${far(at)} of ${whole}, done ${clockOf(plan.end)}.` : `Under way: ${far(at)} of ${whole} by the plan.`;
  return [el("div", { className: "going" }, el("span", { textContent: text }), el("button", { className: "main", textContent: finding ? "Finding you…" : "I'm here", title: "Move the times to where you are now", disabled: finding, onclick: imHere }), ...(g ? [el("button", { textContent: "Back to plan", onclick: () => note(null) })] : []))];
}
function paintNow() {
  if (!planning() || !underway() || !list) { marker?.remove(); marker = null; return } const p = P.where(list, plan, Date.now()), name = seen() ? "About where you are now" : "Where the plan has you now";
  marker ??= L.marker([0, 0], { interactive: false, keyboard: false, zIndexOffset: 850, icon: L.divIcon({ className: "pin", html: '<div class="now">Now</div>' }) }); marker.options.alt = name; marker.setLatLng([p.lat, p.lon]).addTo(map);
}
// Time goes on by itself while the page is open, but not under a finger or in a field that is being filled in
let was = 0; const tick = () => { if (document.hidden || !planning() || drawing || sliding || !plan || pane.open && tab === "points" || /INPUT|SELECT/.test(document.activeElement?.tagName) || pane.matches(":active") || side.matches(":active")) return; const state = underway() ? 1 : over() ? 2 : 0; if (state || state !== was) { was = state; show(); sky() } }; setInterval(tick, 2 * MINUTE); document.addEventListener("visibilitychange", tick);
function sky() {   // asked only while the forecast is open, and once the route has been still for a moment
  clearTimeout(wake); if (distant(route)) { turnSky++; skyState = ""; return } if (!more || !list || !planning() || weatherAt && Date.now() - weatherAt.asked < 30 * MINUTE) return; const mine = ++turnSky, from = list; skyState = "Loading the forecast…"; show();
  wake = setTimeout(async () => {
    try { const spots = P.places(from), few = P.places(from, 6), [got, dust] = await Promise.all([fetched(FC.along(spots)).then(a => [].concat(a)), fetched(air.along(few)).then(a => [].concat(a).map(air.read)).catch(() => null)]), nearest = d => dust?.[few.reduce((b, p, i) => Math.abs(p.d - d) < Math.abs(few[b].d - d) ? i : b, 0)]; if (mine !== turnSky || from !== list && from.length !== list?.length) return; weatherAt = { asked: Date.now(), kept: offline.from.get(new URL(FC.along(spots)).href), airless: !dust, nws: got.some(a => a.nws), all: spots.map((s, i) => ({ d: s.d, hours: air.join(FC.readSpot(got[i], Math.min(Date.now(), Math.max(route.start, Date.now() - 48 * HOUR))).hours, nearest(s.d)) })) }; weatherAt.next = weatherAt.all.map(p => ({ ...p, hours: p.hours.filter(h => h.t >= weatherAt.asked - HOUR) })); skyState = ""; windsOf(weatherAt, spots, got) } catch { if (mine !== turnSky) return; skyState = offline.off() ? "No connection, and no saved forecast for this route." : "The forecast could not be loaded." } show();
  }, weatherAt ? 50 : 700);
}

// ---- What the route passes: steep slopes, ridges, trees, streams, avalanche zones and warnings. Once for a route, while its forecast is open
const LONGEST = 200000, spotsIn = (z, all = 256 * 2 ** z) => s => trails.unit(s.lat, s.lon).map(v => v / trails.SIDE / 2 ** trails.Z * all - .5);
async function inTurn(jobs, wide = 6) { let i = 0, bad = 0; await Promise.all(Array.from({ length: wide }, async () => { while (i < jobs.length) try { await jobs[i++]() } catch { bad++ } })); return bad }
// The squares of terrain data near a route: closely around it, at zoom 12 as far as avalanches are followed, and at zoom 10 as far as mountains can shade it. [[zoom, squares]]
const groundsNear = from => [[from.at(-1).d > 60000 ? 12 : 13, 350], [12, runout.LONG + 100], [10, sun.FAR]].map(([z, meters]) => [z, groundsWithin(from, z, meters)]);
function groundsWithin(from, z, meters) { const reach = meters / (40075017 * Math.cos(from[0].lat * Math.PI / 180) / 256 / 2 ** z), need = new Set(); for (const [x, y] of from.map(spotsIn(z))) for (let a = Math.floor((x - reach) / 256); a <= (x + reach) / 256; a++) for (let b = Math.floor((y - reach) / 256); b <= (y + reach) / 256; b++) need.add(a + "," + b); return need }
// Snow on the ground and in the forecast, from Snow Stake's numbers. at(sample, x, y): the depth in inches at a pixel of the world at zoom 7, or null; stake(d): the forecast's totals at a place of the route (hazard.matched)
let snowFiles = new Map(), snowTime = 0;
async function snowOf(from) {
  if (Date.now() - snowTime > HOUR) { snowFiles = new Map(); snowTime = Date.now() }
  const spots = from.map(s => trails.unit(s.lat, s.lon).map(v => v / trails.SIDE / 2 ** trails.Z * 256 * 128)), near = 6, square = (x, y) => `${Math.floor(x / 256)}/${Math.floor(y / 256)}`, need = [...new Set(spots.flatMap(([x, y]) => [-near, near].flatMap(a => [-near, near].map(b => square(x + a, y + b)))))], known = from.some(s => H.charted(s.lat, s.lon));
  const ask = n => fetch(H.VALUES + n, { signal: AbortSignal.timeout(25000) }), file = n => { if (!snowFiles.has(n)) snowFiles.set(n, (async () => { const r = await ask(n + ".bin"); if (r.ok) return H.readDepth(await r.arrayBuffer()); if (r.status === 404 && (await ask(n.split("/")[0] + "/ok")).ok) return 0; throw Error(r.status) })().catch(e => { snowFiles.delete(n); throw e })); return snowFiles.get(n) };   // a square without a file has no snow
  const layer = async name => { const got = new Map(await Promise.all(need.map(async k => [k, await file(`${name}/${k}`)]))); return (x, y) => { const v = got.get(square(x, y)); return v ? H.depthIn(v, x, y) : v ?? null } };
  const info = await snowInfo().catch(() => null), main = info?.models.find(m => m.prefix === ""), long = info?.models.find(m => m.prefix === "gefs-"), last = Date.parse(info?.past?.end), lag = Math.min(3, Math.round((last - Date.parse(info?.depth)) / (24 * HOUR)));   // the snow that fell since the depth was measured, in whole days
  const sums = main ? [...Object.entries(main.end).map(([d, t]) => [Date.parse(t), `${d}day`]), ...(long?.end["15"] ? [[Date.parse(long.end["15"]), "gefs-15day"]] : [])].sort((a, b) => a[0] - b[0]) : [];
  const [deep, since, ...ahead] = await Promise.all([known && info?.depth ? layer("depth").catch(() => null) : null, known && lag > 0 ? layer(`past-${lag}day`).catch(() => null) : null, ...sums.map(([, n]) => layer(n).catch(() => null))]);
  let bad = false, model = null; const few = P.places(from, 8), closest = (list, d) => list.reduce((b, p, i) => Math.abs(p.d - d) < Math.abs(list[b].d - d) ? i : b, 0);
  if (!deep || from.some(s => !H.charted(s.lat, s.lon))) try { const v = [].concat(await fetched(H.depthsAt(few))).map(a => H.modelDepth(a, Date.now())); model = d => v[closest(few, d)] } catch { bad = true }
  return { bad, at: (i, x, y) => { const v = deep && H.charted(from[i].lat, from[i].lon) ? deep(x, y) : null; return v === null ? model?.(from[i].d) ?? null : v + (since?.(x, y) ?? 0) },
    stake: d => { if (ahead.length < 2 || !ahead[0]) return null; const i = closest(from, d), charted = deep && H.charted(from[i].lat, from[i].lon), out = [[Date.parse(main.start), 0]]; sums.forEach(([t], k) => { const v = ahead[k]?.(...spots[i]); if (v !== null && v !== undefined) out.push([t, Math.max(v, out.at(-1)[1])]) }); if (!charted && out.length > 1) { const [[a], [b, high]] = out, now = Date.now(); if (now > a && now < b) out[0] = [now, high * (now - a) / (b - a)] } return out } };   // the model's depth is that of now, so what fell before is in it
}
async function terrainOf(from, trees, depths) {
  let bad = 0; const cell = (s, z) => 40075017 * Math.cos(s.lat * Math.PI / 180) / 256 / 2 ** z, all = await Promise.all(groundsNear(from).map(async ([z, need]) => {
    const at = [...need].map(k => k.split(",").map(Number)), x0 = Math.min(...at.map(t => t[0])), y0 = Math.min(...at.map(t => t[1])), w = Math.max(...at.map(t => t[0])) - x0 + 1, h = Math.max(...at.map(t => t[1])) - y0 + 1, grid = new Array(w * h).fill(null);
    const lost = await inTurn(at.map(([x, y]) => async () => { grid[(y - y0) * w + x - x0] = await groundAt(z, x, y) }), 4); bad += lost; return { z, spots: from.map(spotsIn(z)), get: (x, y) => { const a = (x >> 8) - x0, b = (y >> 8) - y0; return a < 0 || b < 0 || a >= w || b >= h ? null : grid[b * w + a]?.[(y & 255) * 256 + (x & 255)] ?? null } };
  })), [near, wide, far] = all, reaches = [330, runout.LONG, sun.FAR];
  const cover = await trees.catch(() => undefined), wooded = z => { const R = 6378137 * Math.PI, all = 256 * 2 ** z; return cover && ((x, y) => cover.share(((x + .5) / all * 2 - 1) * R, (1 - (y + .5) / all * 2) * R) >= .6) };   // without the tree cover, no slope counts as wooded
  const deep = await depths.catch(() => undefined), snow = z => deep && ((i, x, y) => deep.at(i, (x + .5) / 2 ** (z - 7), (y + .5) / 2 ** (z - 7))), out = [], here = snow(near.z), woods = wooded(near.z), pause = () => new Promise(r => setTimeout(r));
  for (let i = 0; i < from.length; i++) { out.push(H.ground(near.get, ...near.spots[i], cell(from[i], near.z), woods, here && ((x, y) => here(i, x, y)))); if (i % 300 === 299) await pause() }
  const runs = await runout.reach({ ...wide, cell: i => cell(from[i], wide.z), wooded: wooded(wide.z), snow: snow(wide.z), pause }); out.forEach((o, i) => o?.steep.push(...runs[i]));
  return { out, bad, hides: (s, light) => sun.hidden([near, wide, far].map(({ z, get }, k) => { const [x, y] = spotsIn(z)(s); return { get, x, y, cell: cell(s, z), reach: reaches[k] } }), light) };
}
// Trees: land cover at 10 m from satellite pictures. out: the open share within 90 m of each sample; share(x, y): that of trees around a place in map meters, for the slopes above
function coverOf(from) {
  const R = 6378137, merc = s => [s.lon * Math.PI / 180 * R, Math.log(Math.tan(Math.PI / 4 + s.lat * Math.PI / 360)) * R], all = from.map(merc), wide = 1 / Math.cos(from[0].lat * Math.PI / 180), xs = all.map(p => p[0]), ys = all.map(p => p[1]), low = (a, b) => Math.min(a, b), high = (a, b) => Math.max(a, b), pad = 1000 * wide, box = [xs.reduce(low) - pad, ys.reduce(low) - pad, xs.reduce(high) + pad, ys.reduce(high) + pad], one = Math.max(12 * wide, (box[2] - box[0]) / 2400, (box[3] - box[1]) / 2400), size = [0, 1].map(k => Math.ceil((box[k + 2] - box[k]) / one)); box[2] = box[0] + size[0] * one; box[1] = box[3] - size[1] * one;
  return { all, wide, box, one, size, url: "https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer/exportImage?" + new URLSearchParams({ bbox: box.join(), bboxSR: 3857, imageSR: 3857, size: size.join(), format: "png", interpolation: "RSP_NearestNeighbor", renderingRule: '{"rasterFunction":"None"}', f: "image" }) };
}
async function treesOf(from) {
  const { all, wide, box, one, size, url } = coverOf(from);
  const { image: { data } } = await pixels(url), n = Math.max(1, Math.round(90 * wide / one));
  const W1 = size[0] + 1, sums = [2, 0].map(kind => { const t = new Int32Array(W1 * (size[1] + 1)); for (let j = 0; j < size[1]; j++) for (let i = 0, row = 0; i < size[0]; i++) { const v = data[(j * size[0] + i) * 4]; row += kind ? v === 2 : v && v !== 10; t[(j + 1) * W1 + i + 1] = t[j * W1 + i + 1] + row } return t }), half = Math.max(1, Math.round(40 * wide / one));
  const share = (x, y) => { const cx = Math.floor((x - box[0]) / one), cy = Math.floor((box[3] - y) / one), a = Math.max(0, cx - half), b = Math.max(0, cy - half), c = Math.min(size[0], cx + half + 1), d = Math.min(size[1], cy + half + 1); if (a >= c || b >= d) return 0; const [t, known] = sums.map(q => q[d * W1 + c] - q[b * W1 + c] - q[d * W1 + a] + q[b * W1 + a]); return known ? t / known : 0 };
  return { share, out: all.map(([x, y]) => { const cx = Math.floor((x - box[0]) / one), cy = Math.floor((box[3] - y) / one); let known = 0, trees = 0; for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { if (i * i + j * j > n * n || cx + i < 0 || cy + j < 0 || cx + i >= size[0] || cy + j >= size[1]) continue; const v = data[((cy + j) * size[0] + cx + i) * 4]; if (!v || v === 10) continue; known++; if (v === 2) trees++ } return known ? 1 - trees / known : null }) };
}
async function streamsOf(from) {   // whether a stream or river runs within 30 m
  const Z = 13, S = trails.SIDE, big = S * 2 ** (trails.Z - Z), spots = from.map(s => trails.unit(s.lat, s.lon)), one = 40075017 * Math.cos(from[0].lat * Math.PI / 180) / S / 2 ** trails.Z, near = 30 / one, need = new Set(spots.map(([x, y]) => `${Math.floor(x / big)},${Math.floor(y / big)}`)), cells = new Map(), side = 256;
  const bad = await inTurn([...need].map(k => async () => { const [x, y] = k.split(",").map(Number), r = await fetch((await address()).replace("{z}", Z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return; if (!r.ok) throw Error(r.status); for (const q of trails.read(await r.arrayBuffer(), x, y, Z)) for (let i = 0; i + 3 < q.length; i += 2) { const s = q.slice(i, i + 4); for (let a = Math.floor((Math.min(s[0], s[2]) - near) / side); a <= (Math.max(s[0], s[2]) + near) / side; a++) for (let b = Math.floor((Math.min(s[1], s[3]) - near) / side); b <= (Math.max(s[1], s[3]) + near) / side; b++) { const c = a + "," + b; cells.has(c) ? cells.get(c).push(s) : cells.set(c, [s]) } } }), 4);
  return { bad, out: spots.map(([x, y]) => (cells.get(`${Math.floor(x / side)},${Math.floor(y / side)}`) ?? []).some(([ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + t * dx - x, ay + t * dy - y) <= near })) };
}
// NOAA's river maps now and then leave a request hanging that takes a second when asked again
const twice = async url => { const ask = async ms => { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw Error(r.status); return r.json() }; try { return await ask(5000) } catch { return ask(15000) } };
// Where the route crosses streams without a bridge on the map, and the high water that NOAA's model has there (water.js)
async function crossingsOf(from, points) {
  const S = trails.SIDE, one = 40075017 * Math.cos(from[0].lat * Math.PI / 180) / S / 2 ** trails.Z, line = []; let d = 0, last = null;
  for (const p of points) for (const q of p.line ?? [[p.lat, p.lon]]) { if (last) d += P.meters(last, q); last = q; line.push([...trails.unit(...q), d]) }
  const need = new Set(); line.forEach(([x, y], i) => { const [u, v] = line[Math.max(0, i - 1)], n = Math.max(1, Math.ceil(Math.hypot(x - u, y - v) / S * 4)); for (let k = 0; k <= n; k++) need.add(`${Math.floor((u + (x - u) * k / n) / S)},${Math.floor((v + (y - v) * k / n) / S)}`) });
  const ways = [], streams = [], areas = {}, names = {}; let bad = await inTurn([...need].map(k => async () => { const [x, y] = k.split(",").map(Number), r = await fetch((await address()).replace("{z}", trails.Z).replace("{x}", x).replace("{y}", y), { signal: AbortSignal.timeout(25000) }); if (r.status === 404 || r.status === 204) return; if (!r.ok) throw Error(r.status); const b = await r.arrayBuffer(); ways.push(...trails.read(b, x, y, 0, true)); streams.push(...trails.read(b, x, y, trails.Z)); areas[k] = trails.read(b, x, y, 0, false, false, "water"); if (areas[k].length) names[k] = trails.read(b, x, y, 0, false, false, "water_name") }), 4);
  const sample = d => { let a = 0, b = from.length - 1; while (b - a > 1) { const m = (a + b) >> 1; from[m].d <= d ? a = m : b = m } return d - from[a].d < from[b].d - d ? a : b };
  const found = water.joined(water.crossings(line, ways, streams, one), water.waters(line, ways, areas, names, S, one)).map(c => { const i = sample(c.d); return { ...c, i, ...(c.wide && { a: sample(c.start), b: sample(c.end) }), high: [], usual: null, now: null } }), known = found.filter(c => water.covered(from[c.i].lat, from[c.i].lon)), reaches = [], usual = [], flows = [], gauged = [], spots = known.map(c => [from[c.i].lon, from[c.i].lat]);
  bad += await inTurn([...water.urls(spots).map(([k, url]) => async () => { reaches.push(...water.read(k, await twice(url))) }), ...water.usualUrls(spots).map(url => async () => { usual.push(...water.readUsual(await twice(url))) }), ...water.nowUrls(known.flatMap((c, k) => c.off ? [spots[k]] : [])).map(url => async () => { flows.push(...water.readNow(await twice(url))) }),
    ...new Set(found.filter(c => c.off && c.name).flatMap(c => { const { lat, lon } = from[c.i]; return gauges.squares([lon - .06, lat - .05, lon + .06, lat + .05]) }))].map(j => typeof j === "string" ? async () => { gauged.push(...gauges.readStreams(await fetched(gauges.squareUrl(j)))) } : j), 4); for (const c of known) Object.assign(c, water.known(c, reaches, usual, flows, trails.unit, one)); for (const c of found) if (c.off) c.now = water.gauged(c, from[c.i], gauged) ?? c.now; return { bad, found, beyond: found.length - known.length };
}
async function warningsOf(from) {
  let bad = 0; const ask = async ({ lat, lon }) => { const url = W.atPoint(lat, lon), us = fetch(url.us, { signal: AbortSignal.timeout(25000) }).then(async r => { if (r.status === 404 && offline.off()) return []; if (r.status === 400) { if (/out of bounds/.test((await r.json()).detail)) return []; throw Error("400") } if (!r.ok) throw Error(r.status); return W.readUS(await r.json()) }), got = await Promise.allSettled([us, ...(lat > 41.5 ? [fetched(url.canada).then(a => W.readCanada(a))] : [])]); bad += got.filter(g => g.status === "rejected").length; return got.flatMap(g => g.value ?? []) };
  const spots = P.places(from, 8), all = (await Promise.all(spots.map(ask))).flat(), kept = new Map(all.map(w => [[w.title, w.from, w.until, w.text].join("|"), w])); return { list: W.sorted([...kept.values()]), bad };
}
async function avalanchesOf(from) {
  const zones = await shared.zones(), used = [], out = from.map(s => { const z = H.zoneAt(zones, s.lat, s.lon); if (!z) return -1; const i = used.indexOf(z); return i < 0 ? used.push(z) - 1 : i }); return { used, out, bulletins: await Promise.all(used.map(shared.bulletin)) };
}
// Blowing snow, after the forecast itself, which does not wait for it
async function windsOf(mine, spots, got) {
  const tracks = got.map(a => FC.readSpot(a, mine.asked - drift.DAYS * 24 * HOUR).hours), blow = await blowingAt(spots, got.map((a, i) => a.nws ? a.blow : drift.cold(tracks[i]) ? undefined : null)); mine.winds = tracks.map((t, i) => drift.place(t, blow[i], mine.asked)); if (weatherAt === mine) show();
}
async function study() {
  if (!more || !list || !planning() || land && Date.now() - land.at < 30 * MINUTE) return; const mine = ++turnLand, from = list; if (from.at(-1).d > LONGEST) { land = { at: Date.now(), long: true }; return show() }
  land = { at: Date.now(), loading: true }; const cover = treesOf(from), depths = snowOf(from), [t, trees, brooks, avy, warned, deep, over] = await Promise.allSettled([terrainOf(from, cover, depths), cover, streamsOf(from), avalanchesOf(from), warningsOf(from), depths, crossingsOf(from, rough(route))]); if (mine !== turnLand) return;
  const failed = [(t.reason || t.value.bad) && "terrain", trees.reason && "tree cover", (deep.reason || deep.value.bad) && "snow depth", (brooks.reason || brooks.value.bad) && "streams", (over.reason || over.value.bad) && "water levels at stream crossings", (avy.reason || avy.value.used.some(z => z.missed)) && "avalanche forecasts", (warned.reason || warned.value.bad) && "warnings"].filter(Boolean);
  land = { at: failed.length ? Date.now() - 28 * MINUTE : Date.now(), failed, hides: t.value?.hides, stake: deep.value?.stake, crossings: over.value?.found ?? [], beyond: over.value?.beyond ?? 0, zones: avy.value?.used ?? [], bulletins: avy.value?.bulletins ?? [], warned: warned.value?.list ?? [], facts: from.map((_, i) => ({ steep: [], on: false, ridge: false, canyon: false, ...t.value?.out[i], open: trees.value?.out[i] ?? null, water: !!brooks.value?.out[i], zone: avy.value?.out[i] ?? -1 })) }; show();
}
// Sun, shade, twilight or night where the traveler is, p: from P.where. Shade is that of the terrain; trees are left out
const sampleAt = d => { let a = 0, b = list.length - 1; while (b - a > 1) { const m = a + b >> 1; list[m].d <= d ? a = m : b = m } return d - list[a].d < list[b].d - d ? a : b };
const factsAt = p => land?.facts?.length === list.length ? land.facts[sampleAt(p.d)] : null, lightAt = (t, p) => sun.kind(t, p.lat, p.lon, s => land?.hides ? land.hides(p, s) : null);
// The snow expected on the ground there and then, in inches, or null: what lies there now, and from the next hour on as the forecast changes it (hazard.pack)
let packs = { of: null };
function snowAt(t, p) {
  const deep = factsAt(p)?.snow ?? null, all = weatherAt?.next; if (deep === null || !all?.length || !all[0].hours.length) return null; const i = sampleAt(p.d), now = weatherAt.asked; if (t <= now) return deep;
  if (packs.of !== land || packs.at !== weatherAt) packs = { of: land, at: weatherAt, kept: new Map() }; const near = all.reduce((a, b) => Math.abs(b.d - list[i].d) < Math.abs(a.d - list[i].d) ? b : a), n = (t - near.hours[0].t) / HOUR; if (n > near.hours.length - 1) return null;
  if (!packs.kept.has(i)) { const there = list[sampleAt(near.d)].h, own = list[i].h; packs.kept.set(i, H.pack(near.hours, land.stake?.(near.d), deep, there === null || own === null ? 0 : (there - own) * .0117)) }   // 6.5 °C for each km of height
  const a = packs.kept.get(i), k = Math.max(0, Math.floor(n)), f = Math.max(0, n - k); return a[k] + f * ((a[k + 1] ?? a[k]) - a[k]);
}
const winter = t => { const m = new Date(t).getMonth(); return m > 9 || m < 5 };
function findRisks() { risks = more && planning() && land?.facts && weatherAt && plan && land.facts.length === list?.length && plan.end > Date.now() && weatherAt.next.every(p => p.hours.length) ? [...H.periods(list, plan, weatherAt.next, land.facts, land.bulletins, winter, P.weather, land.stake, weatherAt.winds ?? null), ...water.periods(land.crossings, plan)].sort((a, b) => a.from - b.from) : null; if (risks && underway()) risks = toCome(risks); paintRisks() }
// Only what is still ahead
function toCome(all) { const now = Date.now(), i = plan.arrive.findLastIndex(t => t <= now); return all.filter(r => r.to > now).map(r => r.from >= now ? r : { ...r, from: now, a: Math.min(r.b, Math.max(r.a, i)), meters: Math.min(r.meters, Math.max(0, list[r.b].d - list[Math.max(r.a, i)].d)) }) }
let risky = []; const riskPen = L.svg({ pane: "risks", padding: .4 });
// The sign of a kind of hazard, the same on the chart, in the list and on the map: a disc of its color, 24 wide around the middle
// With a danger level of avalanches, its number is on the corner in the color of the danger scale. Blizzard conditions, the higher level, are white on navy; the lower one, whiteout, keeps the pale disc
const sign = (kind, x = 0, y = 0, level = 0) => { const [, color, path, line, white] = H.KINDS[kind], dark = kind === "blizzard" && level > 1, ink = dark ? "#fff" : "#04130c", place = "translate(-6.1 -6.1) scale(.76)", g = svg("g", { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(1.15)`, class: "sign" }); g.append(svg("circle", { r: 9.5, style: dark ? "fill:#14285c;stroke:#fff;stroke-width:1.5" : `fill:${color};stroke:#04130c;stroke-width:1.5` }), svg("path", { d: path, transform: place, style: line ? `fill:none;stroke:${ink};stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round` : "fill:#04130c;stroke:none" })); if (white) g.append(svg("path", { d: white, transform: place, style: "fill:#fff;stroke:none" }));
  if (kind === "avalanche" && level) { const n = svg("text", { x: 8, y: -4.1, style: `font-size:9.5px;font-weight:700;text-anchor:middle;fill:${level > 3 ? "#fff" : "#04130c"};stroke:none` }); n.textContent = level; g.append(svg("circle", { cx: 8, cy: -7.5, r: 6, style: `fill:${H.DANGER[level][1]};stroke:${level > 4 ? "#fff" : "#04130c"};stroke-width:1.3` }), n) } return g };
const badge = (kind, level) => { const b = svg("svg", { viewBox: "-12 -12 24 24", width: 26, height: 26, class: "badge", role: "img", "aria-label": (kind === "blizzard" && level < 2 ? "Whiteout" : H.KINDS[kind][0]) + (kind === "avalanche" && level ? ` danger ${level}` : "") }); b.append(sign(kind, 0, 0, level)); return b };
const gray = k => k === "unknown" || k === "perhaps";   // no forecast, or not confirmed
function paintRisks() {   // bands beside the route line, one color for each kind, with its sign at the longest
  risky.forEach(l => l.remove()); risky = []; if (!risks || !list) return; const signsAt = []; const kinds = ["unknown", "possible", "perhaps", "avalanche", "flood", "crossing", "blow", "blizzard", "storm"].filter(k => risks.some(r => r.kind === k));
  kinds.forEach((k, i) => { const part = risks.filter(r => r.kind === k).map(r => list.slice(Math.max(0, r.a - (r.a === r.b)), r.b + 2).map(s => [s.lat, s.lon])).filter(p => p.length > 1); const weight = 9 + (kinds.length - i) * 5; if (part.length && gray(k)) risky.push(L.polyline(part, { renderer: riskPen, interactive: false, color: "#04130c", weight: weight + 3, opacity: .8, lineCap: "butt", lineJoin: "round" }).addTo(map));   // the gray dashes need a dark ground
    if (part.length) risky.push(L.polyline(part, { renderer: riskPen, interactive: false, color: gray(k) ? "#dfe8e3" : H.KINDS[k][1], weight, opacity: .9, lineCap: "butt", lineJoin: "round", ...(gray(k) ? { dashArray: "5 5" } : {}) }).addTo(map));
    if (!part.length) return; const top = Math.max(...risks.filter(r => r.kind === k).map(r => r.level)), worst = risks.filter(r => r.kind === k && r.level === top).map(r => list.slice(Math.max(0, r.a - (r.a === r.b)), r.b + 2).map(s => [s.lat, s.lon])).filter(p => p.length > 1), most = (worst.length ? worst : part).reduce((a, b) => P.long(b) > P.long(a) ? b : a), aside = (i - (kinds.length - 1) / 2) * 32;
    // Beside the middle of the stretch, or beside another part of it where that is clear of the signs already there
    let spot = null, clear = -1; for (const f of [.5, .35, .65, .2, .8, 0, 1]) for (const dx of [aside, 0, -aside]) { const at = most[Math.round(f * (most.length - 1))], q = map.latLngToLayerPoint(at).add([dx, 0]), room = Math.min(34, ...signsAt.map(o => o.distanceTo(q))); if (room > clear) { clear = room; spot = { at, q, dx } } }
    signsAt.push(spot.q); const icon = L.divIcon({ className: "hazard", html: badge(k, top).outerHTML, iconSize: [26, 26], iconAnchor: [13 - spot.dx, 46] }); risky.push(L.marker(spot.at, { icon, interactive: false, keyboard: false, zIndexOffset: k === "avalanche" ? 800 : 700 }).addTo(map)) });
}
map.on("zoomend", () => { if (risky.length) paintRisks() });
const spanOf = r => { const date = v => zone.parts(v, zoneOf()).slice(0, 3).join(), same = date(r.from) === date(r.to), t = v => new Date(v).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zoneOf() }); return r.to - r.from < 60e3 ? clockOf(r.from) : `${clockOf(r.from)} to ${same ? t(r.to) : clockOf(r.to)}` };
const flowing = cfs => { const v = set.metric ? cfs * .0283168 : cfs, n = v >= 100 ? 2 - Math.floor(Math.log10(v)) + 0 : v >= 10 ? 0 : 1; return `${(+(n < 0 ? Math.round(v * 10 ** n) / 10 ** n : v.toFixed(n))).toLocaleString()} ${set.metric ? "m³/s" : "cubic feet a second"}` };
function hazards() {   // in words, above the chart
  const out = [], note = (t, cls = "soft") => out.push(el("p", { className: cls, textContent: t })); if (land?.long) { note("Hazards are worked out for routes up to 200 km (124 miles)."); return out } if (!land || land.loading) { note("Working out hazards…"); return out } if (!risks) return out;
  const during = land.warned.filter(w => (w.until === null || w.until > Math.max(plan.start, Date.now())) && (w.from === null || w.from < plan.end)); for (const w of during) { const d = el("details", { className: "alert" }, el("summary", { textContent: w.title }), el("small", { textContent: `${w.until ? `Until ${clockOf(w.until)}. ` : ""}${w.by}` }), ...[w.headline, w.text, w.advice].filter(Boolean).map(t => el("p", { className: "words", textContent: t }))); d.style.setProperty("--c", ["#90b3a4", "#f2d94e", "#ffb02e", "#ff7a2f", "#ff4d4d"][w.hard]); out.push(d) }
  const groups = new Map(); for (const r of risks) { const k = r.kind + (r.day ?? "") + (r.by ?? "") + (["avalanche", "blizzard"].includes(r.kind) ? r.level : r.kind === "blow" ? r.sure : "") + (r.big ? "big" : r.now && r.kind === "crossing" ? "now" : ""); groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]) }
  for (const rs of [...groups.values()].sort((a, b) => gray(a[0].kind) - gray(b[0].kind) || (a[0].kind === "avalanche" && b[0].kind === "avalanche" ? b[0].level - a[0].level : 0))) {
    const { kind, day, by } = rs[0], level = Math.max(...rs.map(r => r.level)), why = [...new Set(rs.flatMap(r => [...r.why]))].join(" and "), meters = rs.reduce((a, r) => a + r.meters, 0), times = rs.slice(0, 3).map(spanOf).join("; ") + (rs.length > 3 ? `; ${rs.length - 3} more` : ""), dot = badge(kind, level);
    const title = kind === "perhaps" ? rs.length > 1 ? `${rs.length} off-trail crossings of streams that may be large` : `Off-trail crossing of ${rs[0].name || "a stream"}, which may be large` : rs[0].big ? rs.length > 1 ? `Wide or deep water in the way in ${rs.length} places` : `Wide or deep water in the way: ${rs[0].name || (rs[0].lake ? "a lake" : "a river")}` : kind === "crossing" && rs[0].now ? rs.length > 1 ? `${rs.length} off-trail crossings of large streams` : `Off-trail crossing of ${rs[0].name || "a large stream"}` : kind === "crossing" ? rs.length > 1 ? `High water at ${rs.length} stream crossings` : `High water at a crossing of ${rs[0].name || "a stream"}` : kind === "air" ? `${level > 1 ? "Unhealthy air" : "Air unhealthy for sensitive groups"}: AQI up to ${Math.max(...rs.map(r => r.aqi))}` : kind === "heat" ? level > 1 ? "Dangerous heat" : "Excessive heat" : kind === "cold" ? `${level > 1 ? "Dangerous" : "Excessive"} cold: frostbite possible within ${level > 1 ? 10 : 30} minutes` : kind === "avalanche" ? `Exposed to forecast avalanche danger: ${level} ${H.DANGER[level][0]}` : kind === "possible" ? "Avalanches could reach here" : kind === "unknown" ? "Avalanche terrain, no forecast for this time" : kind === "storm" ? level > 1 ? "High chance of lightning" : "Lightning possible" : kind === "blow" ? drift.name(rs[0]) + (level > 1 ? ", low visibility" : "") : kind === "blizzard" ? level > 1 ? "Blizzard conditions" : "Whiteout" : level > 1 ? "Heavy rain: flood danger" : "Flooding possible";
    out.push(el("button", { className: "risk", title: "Show on the map", onclick() { const b = L.latLngBounds(rs.flatMap(r => list.slice(r.a, r.b + 1).map(s => [s.lat, s.lon]))); map.fitBounds(b, { ...room(), maxZoom: 15 }) } }, dot, kind === "crossing" || kind === "perhaps" ? el("span", {}, el("b", { textContent: title }), ". " + rs.slice(0, 3).map(r => `${rs.length > 1 ? `${r.name || (r.lake ? "Unnamed lake" : r.big ? "Unnamed river" : "Unnamed stream")}, ` : ""}${clockOf(r.from)}: ${r.big ? [r.wide && `${r.wide < 300 ? high(r.wide) : far(r.wide)} of water${r.lake ? " or ice" : ""}`, !r.lake && (r.now ? `now ${flowing(r.now.flow)}` : r.usual && `usually about ${flowing(r.usual)} in ${new Date(r.from).toLocaleDateString([], { month: "long" })}`)].filter(Boolean).join(", ") : kind === "perhaps" ? (r.usual === null ? "a river on the map, usual flow not known" : `usually about ${flowing(r.usual)} in ${new Date(r.from).toLocaleDateString([], { month: "long" })}`) + (r.now ? `, now ${flowing(r.now.flow)} by ${r.now.gauge ? "a gauge nearby" : "NOAA’s model"}` : ", present flow not known") : r.now ? `now ${flowing(r.now.flow)} by ${r.now.gauge ? "a gauge nearby" : "NOAA’s model"}` : `${r.ford ? "a ford" : r.off ? "off trail" : "no bridge on the map"}, up to ${flowing(r.flow)}, high from ${flowing(r.high)}`}.`).join(" ") + (rs.length > 3 ? ` ${rs.length - 3} more.` : "")) : el("span", {}, el("b", { textContent: title }), `${meters >= 80 ? `, ${far(meters)}` : ""}${rs[0].peak === undefined ? "" : `, feels like ${W.units(set.metric).temp(kind === "heat" ? Math.max(...rs.map(r => r.peak)) : Math.min(...rs.map(r => r.peak)))}`}${why ? " " + why : ""}. ${times}.${kind === "avalanche" ? ` ${day ? "Next day's danger level only" : `${rs.some(r => r.whole) ? "The center shares one level for all slopes here" : "Today's forecast"}${rs.some(r => r.names?.length) ? `: ${[...new Set(rs.flatMap(r => r.names))].join(", ")}` : ""}`} (${by}).` : kind === "possible" ? ` Not from what the forecast warns of${Math.min(...rs.map(r => r.size)) > 1 ? `: size ${Math.min(...rs.map(r => r.size))} or larger` : ""}.` : ""}${rs.some(r => r.blown) ? ` Wind may have loaded ${rs.every(r => r.blown === r.moments) ? "" : "some of "}these slopes.` : ""}`)));
  }
  if (land.beyond) note("High water at stream crossings is checked in the lower 48 states only."); else if (land.crossings.some(c => plan.arrive[c.i] > Date.now() + water.AHEAD)) note("The forecast of high water at stream crossings ends after about 10 days: later ones are not checked.");
  if (weatherAt?.airless) note("Air quality could not be loaded.");
  if (!weatherAt?.winds) note("Checking for blowing snow…"); else if (!risks.length && !during.length) note("No hazard periods found.");
  const p = el("p", { className: "soft" }, "Unmarked parts are not necessarily safe."), links = [...new Map(land.zones.map(z => [z.link, z])).values()], twice = z => links.filter(o => o.by === z.by).length > 1; if (risks.some(r => ["avalanche", "possible", "unknown"].includes(r.kind)) || land.facts.some(f => H.loaded(f).length) && winter(plan.start)) { p.append(" Read the avalanche forecast: "); if (!links.length) links.push(list[0].lat > 49 ? { link: "https://avalanche.ca/", name: "Avalanche Canada" } : { link: "https://avalanche.org/", name: "avalanche.org" }); links.forEach((z, i) => p.append(i ? ", " : "", el("a", { href: z.link, target: "_blank", rel: "noopener", textContent: z.by && !twice(z) ? z.by : z.name }))); p.append(".") } out.push(p);
  if (land.failed.length) out.push(el("p", { className: "wx", textContent: `Some hazards may be missing: ${land.failed.join(", ")} could not be loaded.` })); if (!FC.total(P.hours(list, plan, weatherAt.all).filter(Boolean), 1).whole || P.hours(list, plan, weatherAt.all).some(h => !h || h.storm === null)) note("The lightning forecast ends after about 8 days: later parts are not checked for it."); return out;
}

// ---- The panel
const far = m => set.metric ? `${(m / 1000).toFixed(m < 99500 ? 1 : 0)} km` : `${(m / 1609.344).toFixed(m < 160000 ? 1 : 0)} mi`, high = m => set.meters ? `${Math.round(m)} m` : `${Math.round(m * 3.28084).toLocaleString()} ft`, lasts = min => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` };
const clockOf = t => new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: zoneOf() });
const picker = (name, options, value, then) => { const s = el("select", { onchange: () => then(s.value) }, ...Object.entries(options).map(([k, [text]]) => el("option", { value: k, textContent: text }))); s.value = value; return el("label", {}, name, s) };
// A time as a slider in the forecast's steps of an hour, from the soonest time possible. The panel stays as it is while a slider is held
let sliding = false; const release = () => setTimeout(() => { if (sliding) { sliding = false; show() } }); addEventListener("pointerup", release); addEventListener("pointercancel", release);
const day = t => new Date(t + 5000).toLocaleString([], { weekday: "short", month: "short", day: "numeric", ...(zone.parts(t, zoneOf())[0] === zone.parts(Date.now(), zoneOf())[0] ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit", timeZone: zoneOf() }) + (zoned(t) && ` ${zoned(t)}`);
function dial(id, name, t, soonest, latest, then, extra) {
  const first = Math.floor(soonest / HOUR) * HOUR, timeAt = k => k < 1 ? soonest : first + k * HOUR, k0 = (t - first) / HOUR, most = Math.max(1, Math.floor((latest - first) / HOUR)), said = el("b", { textContent: day(t) }), go = k => { sliding = false; then(timeAt(k)) };
  const bar = el("input", { type: "range", id: `dial${id}`, min: 0, max: most, step: 1, value: t < soonest + MINUTE ? 0 : Math.max(1, Math.round(k0)), ariaLabel: name, ariaValueText: day(t), onpointerdown() { sliding = true }, oninput() { said.textContent = bar.ariaValueText = day(timeAt(+bar.value)) }, onchange() { go(+bar.value) } });
  const step = (way, title, icon, k, off) => { const b = el("button", { id: `dial${id}${way}`, title, ariaLabel: `${name}: ${title.toLowerCase()}`, disabled: off, onclick: () => go(k) }); b.innerHTML = `<svg viewBox="0 0 16 16"><path d="${icon}"/></svg>`; return b };
  return el("div", { className: "dial" }, el("div", { className: "head" }, el("span", {}, name + " ", said)), el("div", { className: "player" }, step("less", "An hour earlier", "M11 2v12L4 8z", Math.min(most, Math.max(0, Math.ceil(k0) - 1)), t <= soonest), bar, step("more", "An hour later", "M5 2v12l7-6z", t < soonest ? 0 : Math.floor(k0) + 1, k0 >= most), ...(extra ? [extra] : [])));
}
// Any date from now on, for a trip after the forecast's end
function pickDate() {
  const z = zoneOf(), local = t => zone.field(t, z), name = zoned(route.start), i = el("input", { type: "datetime-local", value: local(Math.max(route.start, nowish())), min: local(nowish()), required: true }), why = el("p", { className: "soft", role: "status", textContent: `The forecast covers ${DAYS} days. A later trip stays gray until its forecast begins.` });
  const form = el("form", { onsubmit(e) { e.preventDefault(); const v = zone.read(i.value, z); if (!(v >= nowish())) { why.textContent = "Choose a time from now on."; return } $("book").close(); reset({ start: v }) } }, el("label", {}, name ? `Start, ${name} ` : "Start ", i), why, el("button", { textContent: "Set" }), " ", el("button", { type: "button", textContent: "Cancel", onclick: () => $("book").close() })); form.noValidate = true;
  $("book").replaceChildren(el("h2", { id: "booktitle", textContent: "Start on any date" }), form); $("book").showModal();
}
// At a stop the slider covers a day, or more once the time is late in it: an hour is wide enough to touch
const dayFrom = (from, t) => { const to = Math.max(from + 24 * HOUR, t + 12 * HOUR); return distant(route) ? to : Math.max(from + HOUR, t, Math.min(lastly(), to)) }, fact = (name, t, more = "") => el("div", { className: "dial" }, name + " ", el("b", { textContent: day(t) }), more);
// Hours and minutes of a stop or of the way to it: taken when both fields are left, or with Enter
function lasting(what, minutes, then) {
  const now = Math.round(minutes), num = (value, max, name) => el("input", { type: "number", inputMode: "numeric", min: 0, max, value, ariaLabel: name, onfocus() { this.select() } }), h = num(Math.floor(now / 60), 999, what + ", hours"), m = num(now % 60, 59, what + ", minutes");
  const take = () => { const v = Math.min(60000, Math.max(0, Math.round((+h.value || 0) * 60 + (+m.value || 0)))); if (v !== now) then(v) };
  const box = el("div", { className: "stay", role: "group", ariaLabel: what, onkeydown: e => { if (e.key === "Enter") e.target.blur() } }, what, el("span", {}, h, "h", m, "min")); box.addEventListener("focusout", e => { if (!redrawing && !box.contains(e.relatedTarget)) take() }); return box;
}
const reset = props => { route = { ...route, ...props }; store(); if (grays !== graysNow()) paint(); timing(); sky() };
// The route's name: a title that opens the forecast, or a field while it has no name or is being changed
let field = null, redrawing = false;
// Deletes a route after a second click
function remove(id) { fresh(); book.routes = book.routes.filter(r => r.id !== id); document.dispatchEvent(new Event("routes")); map.closePopup(); if (id === route.id) switchTo(blank()); else { store(); paintOthers() } }
function deleter(which, then) {
  let sure = null, wait = 0; const calm = () => { sure = null; b.textContent = "Delete" }, b = el("button", { className: "delete", textContent: "Delete", title: "Delete this route", onclick() { clearTimeout(wait); const id = which(); if (sure !== id) { sure = id; b.textContent = "Really delete?"; wait = setTimeout(calm, 6000); return } calm(); remove(id); then?.() } }); return b;
}
// The forecast has a window of its own beside the map, or below it on a phone; the map stays in use. Escape and the way back in the browser close it
// It shows the graphs, after "Waypoints" the weather at each waypoint, or after "Edit waypoint times" the names and times to change, until Done. On a wide screen the graphs stay, and the waypoints have a window beside them
const pane = $("trip"), side = $("ways"), roomy = matchMedia("(min-width:1280px)"), two = () => roomy.matches && tab !== "forecast"; let wentIn = false, tab = "forecast", behind = "forecast";
const turnTo = (next, n) => {
  if (next !== tab) { const had = two(); behind = next === "points" && tab === "stops" ? "stops" : "forecast"; tab = next; here?.remove(); if (roomy.matches) side.scrollTop = 0; else pane.scrollTop = 0; show(); if (two() && !had) fit() }
  if (n === undefined) return; const on = two() ? side : pane, at = on.querySelectorAll(".stopat")[n]; if (at) on.scrollTop += at.getBoundingClientRect().top - on.querySelector(".bar").getBoundingClientRect().bottom - 6;
};
const openUp = (next = "forecast", n) => { if (!pane.open) { tab = next; behind = "forecast" } more = true; if (!pane.open) { history.pushState({ trip: true }, ""); wentIn = true } const fresh = !pane.open; show(); sky(); study(); if (fresh) fit(); if (fresh || next !== "forecast" || !two()) turnTo(next, n) };
addEventListener("keydown", e => { if (e.key === "Escape" && pane.open && !e.defaultPrevented && !document.querySelector("dialog:modal, .leaflet-popup")) { if (side.open) turnTo("forecast"); else pane.close() } });
pane.addEventListener("close", () => { more = false; here?.remove(); document.body.classList.remove("beside", "two"); sliding = false; pane.replaceChildren(); side.close(); side.replaceChildren(); if (wentIn) { wentIn = false; history.back() } show() });
addEventListener("popstate", () => { if (pane.open) { wentIn = false; pane.close() } }); let wideAs = innerWidth; addEventListener("resize", () => { if (pane.open && innerWidth !== wideAs) { show(); setTimeout(fit, 200) } wideAs = innerWidth });
function fillTrip(how) {
  if (!pane.open) { pane.replaceChildren(el("div", { className: "bar" }, el("h2", { id: "triptitle" }), el("button", { className: "done", onclick: () => turnTo(behind) }), Object.assign(deleter(() => route.id), { className: "shut delete" }), el("button", { className: "shut", textContent: "Close", onclick: () => pane.close() })), el("div")); pane.show(); document.body.classList.add("beside"); pane.scrollTop = 0 }
  const wide = two(), focus = document.activeElement, on = /^dial/.test(focus?.id) && focus.id, home = side.contains(focus) ? side : pane; document.body.classList.toggle("two", wide); pane.dataset.tab = wide ? "forecast" : tab; pane.classList.toggle("later", distant(route)); $("triptitle").textContent = route.name || "Route without a name";
  if (wide && !side.open) { side.replaceChildren(el("div", { className: "bar" }, el("h2", { id: "waystitle" }), el("button", { className: "done", onclick: () => turnTo(behind) })), el("div")); side.show() } else if (!wide && side.open) { side.close(); side.replaceChildren() }
  redrawing = true; fill(pane, wide ? "forecast" : tab, how); if (wide) { $("waystitle").textContent = tab === "stops" ? "Waypoints" : "Waypoint times"; fill(side, tab, how) } redrawing = false;
  const back = on && (home.open ? home : pane).querySelector("#" + on); if (back) (back.disabled ? back.parentNode.querySelector("input") : back).focus({ preventScroll: true });
}
function fill(box, tab, how) {
  const was = box.scrollTop; box.classList.toggle("editing", tab === "points"); box.querySelector(".done").textContent = tab !== "stops" ? "Done" : box === side ? "Close" : "Graphs";
  box.lastChild.replaceChildren(...(!plan || plan.stops.length !== stopsOf().length ? [el("p", { className: "soft", textContent: "Working out the route…" })] : [...(box === side ? [] : [...sums(), ...(sayings("offline").length ? [el("p", { className: "wx", textContent: sayings("offline").join(" ") })] : [])]), ...(tab === "points" || box === side ? [] : going()), ...(tab === "points" ? waypoints() : tab === "stops" ? atStops() : [how(), ...(shared.kept ? [shared.kept.row(route.id)] : []), ...details()])])); box.scrollTop = was;
}
function sums() {
  const { up, down } = P.climb(list.map(s => s.h));
  const min = Math.round((plan.end - plan.start) / 60e3), h = Math.round(min / 60), one = (name, text) => el("div", {}, el("dt", { textContent: name }), el("dd", {}, ...text.split(/([\d.,]+)/).filter(Boolean).map(s => /\d/.test(s) ? el("b", { textContent: s }) : el("span", { textContent: s }))));
  return [el("dl", { className: "sums" }, one("Distance", far(list.at(-1).d)), ...(list.some(s => s.h !== null) ? [one("Up", high(up)), one("Down", high(down))] : []), one("Time", min < 2880 ? lasts(min) : `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ""}`)), ...(distant(route) ? [el("div", { className: "tocome", textContent: `No forecast yet: it begins ${begins(route)}.` })] : [])];
}
function naming(focus) {
  const box = el("div", { className: "named" }), input = () => {
    let left = false; const i = el("input", { className: "name", value: route.name, placeholder: "Name this route", ariaLabel: "Name of the route", maxLength: 80, enterKeyHint: "done", onkeydown: e => { if (e.isComposing) return; if (e.key === "Escape") i.value = route.name; if (e.key === "Enter" || e.key === "Escape") i.blur() }, onblur() { if (redrawing || left) return; left = true; const name = i.value.trim(); if (name !== route.name) { route = { ...route, name }; store() } box.replaceWith(naming()) } }); return i };
  if (!route.name || focus) { box.append(field = input()); return box }
  box.append(el("button", { className: "go", textContent: route.name, title: "Forecast for this route", onclick: () => openUp() }), el("button", { className: "pen", textContent: "✎", title: "Rename", ariaLabel: "Rename the route", onclick() { box.replaceWith(naming(true)); field.focus(); field.select() } })); return box;
}
const travel = small => { const timed = route.points.some(p => p.clock); return [picker("By", P.TYPES, route.type, type => reset({ type })), picker("Pace", timed ? { recorded: ["As recorded"], ...P.PACES } : P.PACES, route.recorded && timed ? "recorded" : route.pace, v => reset(v === "recorded" ? { recorded: true } : { recorded: false, pace: v }))].map((l, i) => { if (!small) return l; const s = l.querySelector("select"); s.id = ["dialby", "dialpace"][i]; s.ariaLabel = ["Way of traveling", "Pace"][i]; if (i) for (const o of s.options) if (o.value !== "recorded") o.textContent += " pace"; return s }) };
const startDial = (name, id = "start") => dial(id, name, route.start, underway() ? Math.min(route.start, nowish()) : nowish(), lastly(), start => reset({ start }), el("button", { id: id === "start" ? "dialdate" : "dialdate0", textContent: "Later date…", onclick: pickDate }));
function show() {
  if (sliding && planning()) return; const box = $("plan"); box.hidden = !planning(); findRisks(); paintNow(); if (!planning()) return; const n = route.points.length, edit = () => el("button", { className: "edit", textContent: "Edit times", title: "Names and times of the waypoints", onclick: () => openUp("points") }), how = () => el("div", { className: "how" }, el("div", { className: "by" }, ...travel(true), more ? el("button", { className: "tostops", textContent: "Waypoints", ...(roomy.matches ? { ariaPressed: String(two()) } : {}), onclick: () => turnTo(two() ? "forecast" : "stops") }) : edit()), startDial("Start"));
  if (more) { if (n > 1) fillTrip(how); else if (pane.open) return pane.close(); else more = false } if (n < 2 || !plan) { box.replaceChildren(el("div", { className: "soft", textContent: n === 0 ? drawing ? "Tap the map where the route starts." : book.routes.length ? "Click a route on the map to open it, or draw or import another." : "Draw a route on the map, or import one from a GPX, KML or GeoJSON file." : n === 1 ? drawing ? "Now tap where it goes next. Double-tap the last point to finish." : "Tap Draw to go on with the route." : "Working out the route…" })); return low() }
  const typing = field && document.activeElement === field ? field : null, marks = typing && [typing.selectionStart, typing.selectionEnd], on = !more && /^dial/.test(document.activeElement?.id) && document.activeElement.id; redrawing = true;
  box.replaceChildren(el("div", { className: "top" }, typing?.parentNode ?? naming(), el("button", { textContent: "Forecast", onclick: () => openUp() }), deleter(() => route.id)), ...sums(), ...(more ? [] : [...going(), how()])); box.classList.toggle("later", distant(route));
  if (typing) { typing.focus({ preventScroll: true }); typing.setSelectionRange(...marks) } redrawing = false;
  if (on && $(on)) ($(on).disabled ? $(on).parentNode.querySelector("input") : $(on)).focus({ preventScroll: true }); low();
}
function details() {
  const u = W.units(set.metric), out = [], on = underway(), hrs = weatherAt ? P.hours(list, plan, weatherAt.all) : null, rest = on && hrs ? P.hours(list, { ...plan, start: Date.now() }, weatherAt.all) : hrs, known = rest?.filter(Boolean) ?? [], late = over();
  if (late) out.push(el("p", { className: "wx", textContent: "Choose a later start for a forecast." }));
  else if (distant(route)) { }
  else if (!weatherAt) { if (skyState) out.push(el("p", { className: "wx", textContent: skyState }), ...(/not/.test(skyState) ? [el("button", { textContent: "Try again", onclick: sky })] : [])) }
  else if (!known.length) out.push(el("p", { className: "wx", textContent: on ? "There is no forecast for the rest of this trip." : "The forecast does not reach this trip yet." }));
  else {
    const t = known.map(h => h.temp).filter(v => v !== null), all = FC.total(known, known.length), gust = Math.max(...known.map(h => h.gust ?? h.wind ?? 0)), storm = known.map(h => h.storm).filter(v => v !== null), worst = known.reduce((a, h) => (h.gust ?? 0) > (a.gust ?? 0) ? h : a);
    out.push(el("p", { className: "wx" }, el("b", { textContent: on ? "Still ahead: " : "On the way: " }), `${u.temp(Math.min(...t))} to ${u.temp(Math.max(...t))}, gusts to ${u.wind(gust)} ${u.speed}${gust ? ` (${clockOf(worst.t)})` : ""}, snow ${amount(all.snow, true)}, rain or mix ${amount(all.rain, false)}, lightning ${storm.length ? `${Math.round(Math.max(...storm))}%${storm.length < known.length ? " while covered" : ""}` : "not covered"}.${known.length < rest.length ? " The forecast ends before the trip does." : ""}`), ...hazards(), chart(hrs, u));
  }
  out.push(el("p", { className: "soft", innerHTML: (zoneOf() ? zoned(plan.start) ? `Times are where the route starts: ${zoned(plan.start)}. ` : "" : "Times are in this device's time zone. ") + (weatherAt?.nws ? shared.NWS : '<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>') })); return out;
}
function atStops() {   // the time and weather at each waypoint; one opens to change its name and times
  const u = W.units(set.metric), out = [el("div", { className: "how" }, el("button", { className: "edit", textContent: "Edit waypoint times", onclick: () => turnTo("points") }))];
  stopsOf().forEach((p, n, stops) => {
    const s = plan.stops[n], gone = s.leave < Date.now() && plan.start < Date.now(), w = weatherAt && !gone ? P.weather(weatherAt.all, list[s.i].d, Math.max(s.arrive, Math.min(Date.now(), s.leave))) : null; out.push(el("button", { className: gone ? "stopat gone" : "stopat", title: "Name and times", onclick: () => turnTo("points", n) }, el("i", { textContent: n + 1 }), el("span", {}, el("b", { textContent: p.name || label(n, stops.length) }), `, ${s.leave - s.arrive < MINUTE ? clockOf(s.arrive) : spanOf({ from: s.arrive, to: s.leave })}`, el("br"), w ? `${u.temp(w.temp)}, ${(FC.WORDS[w.code] ?? "").toLowerCase()}${w.wind === null ? "" : `, wind ${w.from === null ? "" : W.compass(w.from) + " "}${u.wind(w.wind)}${w.gust ? `, gusts ${u.wind(w.gust)}` : ""} ${u.speed}`}` : gone ? n ? "Behind you" : "Started" : "No forecast for this time")));
  });
  return out;
}
function waypoints() {   // names, travel and stops, to change: those of the plan, wherever the traveler is
  const plan = planned;
  const stops = stopsOf(), out = [el("div", { className: "how" }, ...travel())]; stops.forEach((p, n) => {
    const s = plan.stops[n], last = n === stops.length - 1, before = plan.stops[n - 1], from = Math.floor((s.arrive + 5000) / 60e3) * 60e3;
    if (n) { const part = list.slice(before.i, s.i + 1), c = P.climb(part.map(q => q.h)), took = (s.arrive - before.leave) / 60e3; out.push(el("div", { className: "legat" }, `${far(part.at(-1).d - part[0].d)}, up ${high(c.up)}, down ${high(c.down)}`, s.recorded ? el("div", { textContent: `Travel ${lasts(took)}, ${s.recorded === "all" ? "" : "partly "}as recorded` }) : el("div", { className: "travel" }, lasting("Travel", took, v => alter(p.id, { fixed: v || null })), ...(p.fixed != null ? [el("button", { textContent: `Use the pace: ${lasts(s.pace)}`, onclick: () => alter(p.id, { fixed: null }) })] : [])))) }
    const name = el("input", { className: "name", value: p.name ?? "", placeholder: label(n, stops.length), ariaLabel: `Name of ${label(n, stops.length)}`, maxLength: 60, onchange: () => alter(p.id, { name: name.value.trim() }) });
    out.push(el("div", { className: "stopat" }, el("i", { textContent: n + 1 }), el("div", {}, name, el("div", { className: "times" }, ...(n ? [s.recorded ? fact("Arrive", s.arrive) : dial(`arrive${n}`, "Arrive", s.arrive, before.leave + MINUTE, dayFrom(before.leave, s.arrive), v => alter(p.id, { fixed: (v - before.leave) / 60e3 }))] : [startDial("Leave", "leave0")]), ...(n && !last ? [lasting("Stay", (s.leave - s.arrive) / 60e3, stay => alter(p.id, { stay })), dial(`leave${n}`, "Leave", s.leave, from, dayFrom(from, s.leave), v => alter(p.id, { stay: (v - from) / 60e3 }))] : [])))));
  });
  out.push(el("p", { className: "soft", textContent: "Times are in this device's time zone." })); return out;
}
function chart(hrs, u) {   // height, rain and snow, temperature, wind and lightning over the hours of the trip
  const wide = Math.max(280, pane.lastChild.clientWidth - (innerWidth < 761 ? 28 : 40)), left = 44, right = 5, from = plan.start, to = plan.end, long = (to - from) / HOUR, x = t => left + (t - from) / (to - from) * (wide - left - right), box = svg("svg", { role: "img", "aria-label": "Height, sun and shade, temperature, rain and snow, lightning, wind, sky cover and snow depth during the trip" }), read = el("div", { className: "read", ariaLive: "polite" });
  const text = (a, b, words, anchor = "end") => svg("text", { x: a, y: b, "text-anchor": anchor }, words), path = (pts, y, cls) => { let d = "", open = false; for (const [t, v] of pts) { if (v === null) { open = false; continue } d += `${open ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`; open = true } return svg("path", { d, class: cls }) };
  const n = 240, steps = Array.from({ length: n + 1 }, (_, i) => { const t = from + (to - from) * i / n, p = P.where(list, plan, t); return { t, p, w: P.weather(weatherAt.all, p.d, t) } }); let top = 22; const tall = innerWidth > 760 ? 110 : 88, gap = 48, frames = [];
  // Each plot has a frame, lines and times of its own, at the same places as the others'
  const every = [1, 2, 3, 6, 12, 24, 48, 96].find(k => long / k <= Math.max(6, wide / 75)) ?? 168, z = zoneOf(), [y0, m0, d0] = zone.parts(from, z), ticks = []; for (let t = new Date(zone.at(z, y0, m0, d0)), i = 0; t <= to && i < 900; t = new Date(zone.at(z, y0, m0, d0, ++i * every))) if (t >= from) { const px = x(+t); ticks.push([px, px > left + 8 && px < wide - 18 ? zone.parts(+t, z)[3] || every >= 24 ? every >= 24 ? t.toLocaleDateString([], { month: "numeric", day: "numeric", timeZone: z }) : t.toLocaleTimeString([], { hour: "numeric", timeZone: z }) : t.toLocaleDateString([], { weekday: "short", timeZone: z }) : ""]) }
  // Lines and numbers between the lowest and the highest, at round values
  const between = (lo, hi, y0, tall_) => { const rough = (hi - lo) / 4, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map(k => k * ten).find(k => k >= rough * .999); for (let k = Math.floor(lo / step) + 1; k * step < hi; k++) { const y = y0 + tall_ - (k * step - lo) / (hi - lo) * tall_; box.append(svg("line", { x1: left, x2: wide - right, y1: y, y2: y, class: "grid" })); if (y - y0 > 14 && y0 + tall_ - y > 12) box.append(text(left - 4, y + 4, (+(k * step).toFixed(3)).toLocaleString())) } };
  const strip = (name, make, tall_ = tall) => {
    const title = text(0, top - (/^Wind/.test(name) ? 42 : 10), name, "start"), low = top + tall_; title.setAttribute("class", "title"); frames.push([top, low]);
    box.append(title, svg("rect", { x: left, y: top, width: wide - left - right, height: tall_, class: "frame" }), ...plan.stops.filter(s => s.leave > s.arrive).map(s => svg("rect", { x: x(s.arrive), y: top, width: Math.max(1, x(s.leave) - x(s.arrive)), height: tall_, class: "rest" })), ...ticks.flatMap(([px, words]) => [svg("line", { x1: px, x2: px, y1: top, y2: low, class: "grid" }), ...(words ? [text(px, low + 13, words, "middle")] : [])]));
    make(top); top += tall_ + gap }, scaled = (values, least, zero, tall_ = tall) => { const v = values.filter(q => q !== null); let lo = zero ? 0 : Math.min(...v), hi = Math.max(...v); if (hi - lo < least) hi = lo + least; const y0 = top; between(lo, hi, y0, tall_); box.append(text(left - 4, y0 + 7, Math.round(hi).toLocaleString()), text(left - 4, y0 + tall_, Math.round(lo).toLocaleString())); return v => y0 + tall_ - (v - lo) / (hi - lo) * tall_ };
  const airy = r => ["heat", "cold", "air"].includes(r.kind), earthy = (risks ?? []).filter(r => !airy(r)), tops = list.some(s => s.h !== null); if (earthy.length && !tops) { const kinds = Object.keys(H.KINDS).filter(k => earthy.some(r => r.kind === k)), deep = 12; strip("Hazards", y0 => { for (const r of earthy) { const a = x(r.from), k = kinds.indexOf(r.kind); box.append(svg("rect", { x: a, y: y0 + k * deep + 1, width: Math.max(2, x(Math.min(to, r.to)) - a), height: Math.min(9, deep - 2), rx: 2, fill: H.KINDS[r.kind][1], opacity: gray(r.kind) ? .6 : 1 })) } }, deep * kinds.length) }
  // Hazards on the heights, and those of heat and cold on the temperature: the ground below in the color of the first kind, and a line along the profile for each kind, one above the other
  const tops_ = Math.round(tall * 1.4), overlay = (yAt, floor, risks = earthy, deep = tops_) => { const kinds = Object.keys(H.KINDS).filter(k => risks.some(r => r.kind === k)), marks = [], laid = []; for (const r of risks.slice().sort((p, q) => kinds.indexOf(p.kind) - kinds.indexOf(q.kind))) { const a = Math.max(from, r.from), b = Math.min(to, r.to), near = laid.filter(o => o.a < b && o.b > a).map(o => o.k); let k = 0; while (near.includes(k)) k++; laid.push({ a, b, k }); const pts = [a, ...steps.map(q => q.t).filter(t => t > a && t < b), b].map(t => [x(t), yAt(t)]).filter(p => p[1] !== null); if (!pts.length) continue; const spot = pts.at(-1)[0] - pts[0][0] < 3; if (spot) pts.push([pts[0][0] + 3, pts[0][1]]);
    const line = up => pts.map(([px, py]) => `${px.toFixed(1)} ${(py - up).toFixed(1)}`).join("L"), color = H.KINDS[r.kind][1]; if (!k) box.append(svg("path", { d: `M${pts[0][0].toFixed(1)} ${floor}L${line(0)}L${pts.at(-1)[0].toFixed(1)} ${floor}Z`, class: "risk", style: `fill:${color}` })); box.append(svg("path", { d: `M${line(k * 5)}`, class: "along", style: `stroke:${color}${gray(r.kind) ? ";stroke-dasharray:5 7" : ""}` })); const mid = pts[pts.length >> 1]; if (r.kind === "avalanche" && risks.some(o => o.kind === r.kind && o !== r && o.to === r.from && o.level !== r.level)) box.append(svg("path", { d: `M${pts[0][0].toFixed(1)} ${(pts[0][1] - 2).toFixed(1)}V${floor}`, style: "stroke:#04130c;stroke-width:1.5" }));   // where the danger level changes
      const by = marks.find(m => m.kind === r.kind && Math.abs(m.x - mid[0]) < (r.kind === "avalanche" && m.level !== r.level ? 29 : 60)), mark = { k, kind: r.kind, level: r.level, x: mid[0], y: mid[1] - k * 5 }; if (!by) marks.push(mark); else if (r.level > by.level) Object.assign(by, mark) }
    const placed = []; for (const m of marks.sort((a, b) => a.k - b.k)) { let px = m.x; for (const d of [0, 29, -29, 58, -58, 87, -87]) { px = Math.min(wide - right - 14, Math.max(left + 10, m.x + d)); if (placed.every(q => Math.abs(q - px) >= 28)) break } placed.push(px); const at = yAt(from + (px - left) / (wide - left - right) * (to - from)) ?? m.y; signs.push(sign(m.kind, px, Math.max(floor - deep + 4, at - m.k * 5 - 16), m.level)) } }, signs = [];
  if (tops) strip(`Height, ${set.meters ? "m" : "ft"}`, y0 => { const c = v => v === null ? null : set.meters ? v : v * 3.28084, y = scaled(steps.map(s => c(s.p.h)), set.meters ? 100 : 300, false, tops_), line = steps.filter(s => s.p.h !== null).map(s => `${x(s.t).toFixed(1)} ${y(c(s.p.h)).toFixed(1)}`); box.append(svg("path", { d: `M${x(from)} ${y0 + tops_}L${line.join("L")}L${x(to)} ${y0 + tops_}Z`, class: "rise" })); overlay(t => { const h = P.where(list, plan, t).h; return h === null ? null : y(c(h)) }, y0 + tops_) }, tops_);
  // A band of night, twilight, shade and sun: dimmer where clouds are forecast to cover the sun
  const lights = [], fine = 480; for (let i = 0; i < fine; i++) { const a = from + (to - from) * i / fine, b = from + (to - from) * (i + 1) / fine, t = (a + b) / 2, k = lightAt(t, P.where(list, plan, t)), sky = ["sun", "day"].includes(k) ? Math.round((steps[i >> 1].w?.sky ?? 0) / 20) : 0, l = lights.at(-1); if (l?.k === k && l.sky === sky) l.b = b; else lights.push({ k, sky, a, b }) }
  strip("Sun exposure", y0 => {
    for (const { k, sky, a, b } of lights) box.append(svg("rect", { x: x(a).toFixed(1), y: y0, width: (x(b) - x(a) + .3).toFixed(1), height: 16, fill: sun.KINDS[k][1], opacity: 1 - sky * .13 }));
    let back = wide - right; for (const k of Object.keys(sun.KINDS).filter(k => lights.some(l => l.k === k)).reverse()) { const words = sun.KINDS[k][0]; back -= words.length * 6 + 2; box.append(text(back, y0 - 10, words, "start"), svg("rect", { x: back - 12, y: y0 - 19, width: 9, height: 9, rx: 2, fill: sun.KINDS[k][1] })); back -= 20 }
  }, 16);
  // The order: what most often changes a plan first, and what belongs together side by side. It is the same in all seasons
  const group = [1, 2, 3, 6].find(k => (wide - left - right) * k / long >= 4) ?? 12, bars = []; for (let i = 0; i < hrs.length; i += group) { const some = hrs.slice(i, i + group).filter(Boolean); if (some.length) bars.push({ t: some[0].t, end: some.at(-1).end, hours: some }) }
  const falls = downfall(bars, group);
  const packed = steps.map(s => [s.t, snowAt(s.t, s.p)]), snowy = packed.some(q => q[1] >= .5), deepness = v => v === null ? null : set.cm ? v * 2.54 : v;
  const pick = (k, c) => steps.map(s => [s.t, s.w?.[k] == null ? null : c(s.w[k])]), speed = k => k * (set.metric ? 1.852 : 1.15078);
  strip(`Temperature, ${u.degree}`, () => { const p = pick("temp", f => set.metric ? (f - 32) / 1.8 : f); const y = scaled(p.map(q => q[1]), 5); overlay(t => { const w = P.weather(weatherAt.all, P.where(list, plan, t).d, t); return !w || w.temp === null ? null : y(set.metric ? (w.temp - 32) / 1.8 : w.temp) }, top + tall, (risks ?? []).filter(r => airy(r) && r.kind !== "air"), tall); box.append(path(p, y, "warm")) });
  strip(falls.name, y0 => {
    between(0, falls.most, y0, tall); box.append(text(left - 4, y0 + 7, falls.top), text(left - 4, y0 + tall, "0")); bars.forEach((b, i) => box.append(...falls.rects(i, x(b.t) + .4, Math.max(1, x(b.end) - x(b.t) - .8), y0 + tall, tall)));
    if (falls.wet && falls.snowy) box.append(...[["Rain", "rain", 2, 74], ["Snow", "snow", 5, 32]].flatMap(([words, k, n, back]) => [svg("rect", { x: wide - right - back - 12, y: y0 - 19, width: 9, height: 9, rx: 2, fill: `rgb(${W.SHADES[k][n]})` }), text(wide - right - back, y0 - 10, words, "start")]));
  });
  strip("Chance of lightning, %", () => { const p = pick("storm", v => v); if (p.every(q => q[1] === null)) return box.append(text(left + 4, top + 22, "Not covered at this time", "start")); box.append(path(p, scaled(p.map(q => q[1]), 20, true), "bolt")) });
  top += 34; strip(`Wind and gusts, ${u.speed}`, () => { const g = pick("gust", speed), v = pick("wind", speed), y = scaled([...g, ...v].map(q => q[1]), 10, true); windRow(box, left, wide - right, 28, top - 28, px => P.weather(weatherAt.all, P.where(list, plan, from + (px - left) / (wide - left - right) * (to - from)).d, from + (px - left) / (wide - left - right) * (to - from))); box.append(bandOf(g.map(([t, q], i) => [x(t), q ?? v[i][1], v[i][1]]).filter(q => q[2] !== null).map(([a, b, c]) => [a, y(b), y(c)])), path(g, y, "gust"), path(v, y, "wind")) });
  strip("Sky cover, %", () => { const p = pick("sky", v => v); if (p.every(q => q[1] === null)) return box.append(text(left + 4, top + 22, "Not covered at this time", "start")); box.append(path(p, scaled([0, 100], 100, true), "sky")) });
  if (snowy) strip(`Snow depth, ${set.cm ? "cm" : "in"}`, y0 => { const p = packed.map(([t, v]) => [t, deepness(v)]), y = scaled(p.map(q => q[1]), set.cm ? 10 : 4, true); const under = bandOf(p.filter(q => q[1] !== null).map(([t, v]) => [x(t), y(v), y0 + tall])); under.setAttribute("class", "lying"); box.append(under, path(p, y, "pack")) });
  if (steps.some(s => s.w?.aqi != null)) strip("Air quality index", () => { const p = pick("aqi", v => v), y = scaled([...p.map(q => q[1]), 100], 100, true); overlay(t => { const w = P.weather(weatherAt.all, P.where(list, plan, t).d, t); return w?.aqi == null ? null : y(w.aqi) }, top + tall, (risks ?? []).filter(r => r.kind === "air"), tall); box.append(path(p, y, "aqi")) });
  // What is behind is grayed out, up to now
  const now = Date.now(), on = now > from && now < to; if (on) { const px = x(now); frames.forEach(([a, b], i) => box.append(svg("rect", { x: left, y: a, width: Math.max(0, px - left), height: b - a, class: "behind" }), svg("line", { x1: px, x2: px, y1: a, y2: b, class: "nowline" }), ...(i ? [] : [text(Math.min(wide - right - 12, Math.max(left + 12, px)), a - 4, "Now", "middle")]))) }
  box.append(...signs);
  const mark = svg("path", { class: "mark" }); box.append(mark); box.setAttribute("viewBox", `0 0 ${wide} ${top - gap + 18}`);
  // Where the traveler is then and the weather there: every value in its own place, so that nothing jumps while the finger moves
  const tell = t => {
    const p = P.where(list, plan, t), w = P.weather(weatherAt.all, p.d, t), tile = (name, value) => el("div", {}, el("span", { textContent: name }), el("b", { textContent: value ?? "–" })), whole = (v, sign = "") => v == null ? null : Math.round(v) + sign, wet = w && w.water >= .05, then = (risks ?? []).filter(r => t >= r.from - 1 && t <= r.to + 1);
    read.replaceChildren(el("div", { className: "at" }, el("b", { textContent: clockOf(t) }), el("span", { textContent: [w ? FC.WORDS[w.code] : "Past the forecast", p.still && "at a stop"].filter(Boolean).join(", ") }), el("span", { textContent: `${far(p.d)}, ${lasts(Math.max(0, t - plan.start) / 60e3)}` })),
      el("div", { className: "tiles" }, tile("Height", p.h === null ? null : high(p.h)), tile("Sun/shade", sun.KINDS[lightAt(t, p)][0]), tile("Temp", w && u.temp(w.temp)), tile(wet ? `${["Rain", "Mix", "Snow", "Ice"][w.kind]} per h` : "Precip", w && (wet ? w.kind === 2 ? amount(w.snow, true) : amount(w.water, false) : "0")), tile("Lightning", whole(w?.storm, "%")),   // in the order of the plots
        tile(`Wind, ${u.speed}`, w && `${w.from === null ? "" : W.compass(w.from) + " "}${u.wind(w.wind ?? 0)}`), tile(`Gusts, ${u.speed}`, w?.gust ? String(u.wind(w.gust)) : null), tile("Sky cover", whole(w?.sky, "%")), ...(snowy ? [tile("Depth", snowAt(t, p) === null ? null : `${Math.round(deepness(snowAt(t, p)))} ${set.cm ? "cm" : "in"}`)] : []), tile("AQI", whole(w?.aqi))),
      ...(risks?.length ? [el("div", { className: "then" }, ...then.map(r => el("span", {}, badge(r.kind, r.level), r.kind === "avalanche" ? `Avalanche danger ${r.level}` : r.kind === "blizzard" && r.level < 2 ? "Whiteout" : H.KINDS[r.kind][0])))] : [])); return p;
  };
  box.onpointermove = box.onpointerdown = e => {
    const r = box.getBoundingClientRect(), t = Math.min(to, Math.max(from, from + ((e.clientX - r.left) / r.width * wide - left) / (wide - left - right) * (to - from))), p = tell(t); mark.setAttribute("d", frames.map(([a, b]) => `M${x(t).toFixed(1)} ${a}V${b}`).join(""));
    here ??= L.marker([0, 0], { interactive: false, keyboard: false, zIndexOffset: 900, icon: L.divIcon({ className: "pin", html: '<div class="here"></div>' }) }); here.setLatLng([p.lat, p.lon]).addTo(map);
  };
  tell(on ? now : from); return el("div", { className: "plot" }, read, box);
}

// ---- The disclaimer, once on each device before the route planner is used. TERMS goes up when its text changes in substance, and it is shown again
const TERMS = 1, caution = $("caution"), warn = () => { if (planning() && set.terms !== TERMS && !caution.open) { caution.returnValue = ""; caution.showModal(); caution.scrollTop = 0 } };
$("cautiontext").append(...[...$("disclaimer").children].map(p => p.cloneNode(true))); $("cautionok").onclick = () => { set.terms = TERMS; keep(); caution.close() };
caution.addEventListener("close", () => { if (set.terms !== TERMS && planning()) $("mode").querySelector("button").click() });   // closed with Escape or Back: to the conditions
document.addEventListener("mode", warn); warn();
// ---- Importing, and the list of routes
const cap = 20e6;
async function open(file) {
  try {
    if (file.size > cap) throw Error("This file is larger than 20 MB."); const text = (await file.text()).replace(/^\uFEFF/, "").trim(); let got;
    if (text.startsWith("{")) { try { got = P.readJSON(JSON.parse(text)) } catch { throw Error("This GeoJSON file could not be read.") } }
    else if (text.startsWith("<")) { const doc = new DOMParser().parseFromString(text, "application/xml"); if (doc.querySelector("parsererror")) throw Error("This file is damaged."); got = P.readXML(doc) } else throw Error("Only GPX, KML and GeoJSON files can be imported.");
    if (!got.lines.length) throw Error("There is no line in this file."); choose(got, file.name.replace(/\.[^.]+$/, ""));
  } catch (e) { trouble("import", /^(This|Only|There)/.test(e.message) ? e.message + " It has not been imported." : "This file could not be read."); setTimeout(() => trouble("import"), 9000) }
}
const nearLine = (line, marks) => marks.map(m => ({ ...m, ...P.onLine(line, [m.lat, m.lon]) })).filter(m => m.far <= 150).sort((a, b) => a.d - b.d);
function take(file, marks, name, recorded = false) {
  const line = P.simplify(file.points), whole = P.long(line), times = file.times && P.clock(file, line), clockTo = (a, b) => times ? { clock: P.part(times, a, b, 60e3, a && recorded ? P.left(times, a) : undefined) } : {}, points = [{ id: newId(), lat: line[0][0], lon: line[0][1] }]; let i = 0, from = line[0], last = 0;
  for (const m of nearLine(line, marks)) { if (m.d < 30) { points[0].name ||= m.name; continue } if (whole - m.d < 30 || m.d - last < 30) continue; points.push({ id: newId(), lat: m.at[0], lon: m.at[1], line: [from, ...line.slice(i + 1, m.i + 1), m.at], how: "file", split: true, stop: true, stay: recorded ? (P.left(times, m.d) - P.reached(times, m.d)) / 60e3 : 15, name: m.name.slice(0, 60), ...clockTo(last, m.d) }); i = m.i; from = m.at; last = m.d }
  const end = line.at(-1); points.push({ id: newId(), lat: end[0], lon: end[1], line: [from, ...line.slice(i + 1)], how: "file", name: nearLine(line, marks).findLast(m => whole - m.d < 30)?.name.slice(0, 60) ?? "", ...clockTo(last, whole) });
  switchTo({ ...blank(), name: name.slice(0, 80), points, ...(recorded ? { recorded, start: P.again(times[0][1]) } : {}) });
}
// Shows another version of the open route, or another route, without moving the map
function adopt(next) { here?.remove(); route = next; past = []; drawing = false; list = plan = weatherAt = land = risks = null; trouble("snap"); if (route.points.length < 2 && pane.open) pane.close(); paint(); if (planning()) work(); paintOthers() }
addEventListener("storage", e => { if (e.key === LEFT) { fresh(); if (listing()) catalog() } });
// For sync (syncing.js)
shared.routes = { plain, count: () => book.routes.length, read: () => { fresh(); return book.routes }, apply({ put, drop }) {
  const by = new Map(put.map(r => [r.id, r])), gone = new Set(drop), open = route.id, had = new Set(book.routes.map(r => r.id)); book.routes = [...put.filter(r => !had.has(r.id)), ...book.routes.filter(r => !gone.has(r.id)).map(r => by.get(r.id) ?? r)];
  if (by.has(open)) adopt(by.get(open)); else if (gone.has(open)) adopt(blank()); else paintOthers(); book.open = route.id; save(); if (listing()) catalog();
} };
const listing = () => $("book").open && $("booktitle")?.textContent === "Routes";
function switchTo(next) { here?.remove(); route = next; past = []; drawing = false; list = plan = weatherAt = land = risks = null; trouble("snap"); store(); paint(); work(); fit(); $("book").close(); resume() }
const room = () => innerWidth < 761 ? { paddingTopLeft: [26, 126 + (globalThis.above ?? 0)], paddingBottomRight: pane.open ? [26, pane.offsetHeight + 40] : [62, $("low").offsetHeight + 34] } : { paddingTopLeft: [(pane.open ? pane : $("low")).offsetWidth + (side.open ? side.offsetWidth + 12 : 0) + 40, 90], paddingBottomRight: [80, 40] };
function fit() { if (route.points.length > 1) map.fitBounds(L.latLngBounds(route.points.flatMap(p => p.line ?? [at(p)])), { ...room(), maxZoom: 15 }) }
function choose(got, title) {
  if (got.lines.length === 1 && !got.lines[0].times && !nearLine(got.lines[0].points, got.marks).length) return take(got.lines[0], [], got.lines[0].name || title);
  const which = el("select", { ariaLabel: "Line to import" }, ...got.lines.map((l, i) => el("option", { value: i, textContent: `${l.name || `Line ${i + 1}`}, ${far(P.long(l.points))}` }))), check = el("input", { type: "checkbox", checked: true }), words = el("span"), marks = el("label", {}, check, " ", words), timed = el("input", { type: "checkbox", checked: true }), long = el("span"), clocks = el("label", {}, timed, " ", long), count = () => { const w = got.lines[which.value].times?.filter(t => t[0] === t[0]); clocks.hidden = !w; if (w) long.textContent = `Use the recorded times (${lasts((w.at(-1)[1] - w[0][0]) / 60e3)}) instead of a pace`; const n = nearLine(got.lines[which.value].points, got.marks).length; marks.hidden = !n; words.textContent = `Make the ${n === 1 ? "marker" : `${n} markers`} along it ${n === 1 ? "a stop" : "stops"}` }; which.onchange = count; count(); timed.style.cssText = check.style.cssText = "width:18px;height:18px;vertical-align:-4px";
  $("book").replaceChildren(el("h2", { id: "booktitle", textContent: "Import a route" }), ...(got.lines.length > 1 ? [el("label", {}, `This file has ${got.lines.length} lines. Route: `, which)] : []), clocks, marks, el("button", { textContent: "Import", onclick: () => take(got.lines[which.value], check.checked ? got.marks : [], got.lines[which.value].name || title, !clocks.hidden && timed.checked) }), " ", el("button", { textContent: "Cancel", onclick: () => $("book").close() })); if (!$("book").open) $("book").showModal();
}
// A route as a GPX file: saved by the browser, or handed to another app by the Android app
function exporting(id) {
  const find = () => book.routes.find(r => r.id === id), r = find(); if (!r) return; const app = offline.app, say = el("p", { className: "note", role: "status" }), name = r.name || "Route";
  const make = async timed => {
    for (const b of [withTimes, bare]) b.disabled = true; say.textContent = "Preparing the file…";
    try {
      await chain; const r = find(), points = rough(r), list = sampled(points), got = await heights(list); list.forEach((s, i) => { s.h = got.h[i] }); if (!withTimes.isConnected) return;
      const plan = timed ? plans(r, list)[1] : null, stops = stopsOf(r), clockAt = t => new Date(t).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: zoneOf(r) });
      const marks = stops.map((p, n) => { const s = plan?.stops[n], stay = s && Math.round((s.leave - s.arrive) / 60e3); return { name: p.name || label(n, stops.length), desc: !s ? "" : n ? `Arrive ${clockAt(s.arrive)}${stay ? `, stay ${lasts(stay)}` : ""}` : `Leave ${clockAt(s.arrive)}` } });
      const text = P.gpx(name, points, list, plan, marks, timed ? "Planned times, not a recording." : ""), file = `${name.replace(/[\\/:*?"<>|\x00-\x1f\s]+/g, " ").trim().replace(/^\.+/, "") || "Route"}.gpx`;
      if (app) { if (!app.share(file, text)) throw Error("not taken") } else { const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "application/gpx+xml" })), download: file }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3) }
      say.textContent = got.failed ? `Some heights could not be loaded${timed ? ", so the times may be too short" : ""}.` : app ? "" : "Saved to your downloads.";
    } catch { say.textContent = "The file could not be made." } for (const b of [withTimes, bare]) b.disabled = false;
  };
  const old = app && !app.share, withTimes = el("button", { className: "main", textContent: "With times", onclick: () => make(true) }), bare = el("button", { textContent: "Route only", onclick: () => make(false) }); if (old) say.textContent = "Update the app to export routes.";
  $("book").replaceChildren(el("h2", { id: "booktitle", textContent: "Export as GPX" }), el("p", {}, el("b", { textContent: r.name || "Route without a name" })), ...(old ? [] : [el("div", { className: "acts" }, withTimes, bare), el("p", { className: "soft", textContent: "Some apps show a route with times as a trip you already took." })]), say, el("button", { textContent: "Back", onclick: catalog }));
}
function catalog() {
  fresh();
  $("book").replaceChildren(el("h2", { id: "booktitle", textContent: "Routes" }), ...(book.routes.length ? book.routes.map(r => { const gone = deleter(() => r.id, catalog); return el("div", { className: distant(r) ? "kept trek later" : "kept trek" }, el("span", {}, r.name || "Route without a name", el("small", { textContent: `${far(r.points.reduce((s, p) => s + (p.line ? P.long(p.line) : 0), 0))}, ${new Date(r.start).toLocaleString([], { weekday: "short", month: "numeric", day: "numeric", hour: "numeric", timeZone: zoneOf(r) })}${zoned(r.start, r) && ` ${zoned(r.start, r)}`}${distant(r) ? `, forecast from ${begins(r)}` : ""}${r.id === route.id ? ", open now" : ""}` })), el("button", { textContent: "Open", onclick: () => switchTo(r) }), el("button", { textContent: "Export", onclick: () => exporting(r.id) }), gone) }) : [el("p", { className: "soft", textContent: "No routes yet." })]),
    shared.syncRow(), el("div", { className: "foot" }, el("button", { textContent: "New route", onclick() { switchTo(blank()); drawing = true; paint(); show() } }), el("button", { textContent: "Close", onclick: () => $("book").close() }))); if (!$("book").open) $("book").showModal();
}
$("rdraw").onclick = () => { drawing = !drawing; if (drawing && pane.open) pane.close(); map.closePopup(); paint(); show() }; $("rsnap").onclick = () => { set.snap = !set.snap; keep(); trouble("snap"); paint() }; $("rback").onclick = goBack; $("rundo").onclick = () => { if (!past.length) return; if (returned === route.points) drawing = wasDrawing; route = { ...route, points: past.pop() }; trouble("snap"); store(); map.closePopup(); paint(); work(); resume() };
$("rimport").onclick = () => $("rfile").click(); $("rfile").onchange = () => { const f = $("rfile").files[0]; $("rfile").value = ""; if (f) open(f) }; $("rlist").onclick = catalog;
document.addEventListener("units", show);
// For use without a connection (kept.js): what the app downloads for the open route, and the routes there are. A change of the connection asks for everything again
shared.trips = { ids: () => book.routes.map(r => r.id), name: id => book.routes.find(r => r.id === id)?.name || "Route without a name", open: id => { const r = book.routes.find(q => q.id === id); if (r && r.id !== route.id) switchTo(r) }, show, get current() { return list?.whole && route.points.length > 1 && !route.points.some(p => p.how === "wait") ? route.id : null }, get kept() { return weatherAt?.kept ?? null }, get line() { return offline.thin(list) }, get list() { return list },
  async parts() {
    const from = list, id = route.id, short = from.at(-1).d <= LONGEST, zones = short ? await shared.zones() : [], in_ = [...new Set(from.map(s => H.zoneAt(zones, s.lat, s.lon)).filter(Boolean))];
    return { id, live: [FC.along(P.places(from)), ...(short ? [H.depthsAt(P.places(from, 8))] : []), ...(offline.app?.full ? [air.along(P.places(from, 6))] : []), ...(short ? [H.ZONES, ...new Set(in_.flatMap(q => [H.product(q), H.centerOf(q.center)])), ...P.places(from, 8).flatMap(({ lat, lon }) => { const u = W.atPoint(lat, lon); return [u.us, ...(lat > 41.5 ? [u.canada] : [])] })] : [])].map(u => new URL(u).href), still: [...new Set(groundsNear(from).flatMap(([z, need]) => [...need].map(k => `${offline.TERRAIN}${z}/${k.replace(",", "/")}.png`))), ...(short ? [new URL(coverOf(from).url).href] : [])], line: offline.thin(from).map(p => p.map(v => +v.toFixed(4))) };
  } };
document.addEventListener("connection", () => { source = null; if (weatherAt) weatherAt.asked = 0; if (land) land.at = 0; if (list && !list.whole) work(); else { sky(); study() } });
const CREDIT = '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';   // the same words as in base.js: shown once
function enter() { const on = planning(); $("routes").hidden = !on; map.attributionControl[on ? "addAttribution" : "removeAttribution"](CREDIT); if (!on) { if (pane.open) pane.close(); here?.remove(); drawing = false; trouble("snap"); trouble("times"); trouble("import") } paint(); if (on && !list && route.points.length > 1) work(); else { show(); sky(); study() } }
document.addEventListener("mode", enter); enter(); resume();
})();
