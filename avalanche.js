// Avalanche danger on the map and at a spot (hazard.js reads the forecasts), and the names of spots
"use strict";
(() => {
const H = hazard, C = shared; map.createPane("avalanche").style.cssText = "z-index:295;pointer-events:none";
let list = null, retry = 0, asked = 0, shapes = null, looks = ""; const texts = new Map();
const keepFor = async (key, ms, make) => { const had = texts.get(key); if (had && Date.now() - had.at < ms) return had.got; const got = make(); texts.set(key, { at: Date.now(), got }); got.catch(() => texts.delete(key)); return got };
const zones = () => keepFor("zones", 15 * MINUTE, async () => list = H.zones(await fetched(H.ZONES)));
const bulletin = z => Promise.all([keepFor(`${z.center}/${z.id}`, 15 * MINUTE, () => fetched(H.product(z))).then(p => { z.missed = false; return p }, () => { z.missed = true; return null }), keepFor(z.center, 24 * 60 * MINUTE, () => fetched(H.centerOf(z.center))).catch(() => null)]).then(([p, c]) => H.bulletin(z, p, c, Date.now()));

// Tomorrow's levels: each zone's own forecast, some at a time. They show as they come: one slow center does not hold up the others
const ahead1 = new Map(); let filling = false, soon = 0;
const lacks = (got, t) => got.filter(z => H.isLater(z, t) && ahead1.get(z.center + z.id)?.until !== z.until);
async function fill(got, t) {
  if (filling || Date.now() < retry) return; const todo = lacks(got, t); if (!todo.length) return; filling = true; let bad = false;
  await Promise.all(Array.from({ length: 8 }, async () => { for (let z; z = todo.shift();) { const b = await bulletin(z).catch(() => null); if (z.missed) bad = true; else { ahead1.set(z.center + z.id, { until: z.until, b }); soon ||= setTimeout(() => { soon = 0; draw() }, 300) } } }));
  filling = false; if (bad) retry = Date.now() + 30000; draw();
}
const levelOn = (z, t) => H.levelAt(z, t) || H.laterAt(z, ahead1.get(z.center + z.id)?.b, t);

// ---- The layer. Danger of a time without a forecast is never shown as low, but gray
async function draw() {
  const on = live("avalanche"); $("avykey").hidden = !on; if (!on) { shapes?.remove(); shapes = null; looks = ""; trouble("avalanche"); return low() }
  const mine = ++asked, wait = setTimeout(() => { if (mine === asked) trouble("avalanche", "Loading avalanche danger…") }, 1200); let got; try { got = await zones() } catch { if (mine === asked) trouble("avalanche", "Avalanche danger could not be loaded."); return } finally { clearTimeout(wait) }
  if (mine !== asked || !live("avalanche")) return; trouble("avalanche"); const t = frontTime ?? Date.now(), next = got.map(z => levelOn(z, t)), look = next.join("") + got[0]?.until + got.map(z => +!!H.levelAt(z, t)).join("");
  if (ahead() && lacks(got, t).length) { fill(got, t); trouble("avalanche", filling ? "Loading tomorrow’s avalanche danger…" : "Some of tomorrow’s avalanche danger could not be loaded.") }
  key(next.some(Boolean)); if (look === looks && shapes) return; looks = look; shapes?.remove();
  shapes = L.layerGroup(got.map((z, i) => L.polygon(z.polygons.map(p => p.map(r => r.map(([x, y]) => [y, x]))), { pane: "avalanche", interactive: false, smoothFactor: 1.2, ...(next[i] ? { color: z.warned && H.levelAt(z, t) ? "#ff2d2d" : "#04130c", weight: z.warned && H.levelAt(z, t) ? 3 : 1.2, fillColor: H.DANGER[next[i]][1], fillOpacity: .5 } : { color: "#5b84ff", weight: 1.2, fillColor: "#888", fillOpacity: .3 }) }))).addTo(map); low();
}
function key(any) {
  const gray = swatch("#888"); $("avykey").replaceChildren(el("div", { className: "key types" }, el("span", { textContent: any || !ahead() ? "Avalanche danger" : "Avalanche danger: no forecast for this time" }), ...(any ? H.DANGER.slice(1).map(([name, c], i) => { const s = swatch(c); s.style.cssText += ";width:15px"; return el("span", {}, el("u", {}, s), `${i + 1} ${name}`) }) : []), el("span", {}, el("u", {}, gray), "No rating")));
}
const ahead = () => set.mode === "forecast";

// ---- A spot's avalanche forecast
const chip = n => { const [name, c] = H.DANGER[n], e = el("b", { className: "chip", textContent: n ? `${n} ${name}` : "No rating" }); e.style.cssText = `background:${c};color:${n > 3 || !n ? "#fff" : "#04130c"}`; return e };
function rose(where, names) {   // the slopes and heights of a problem, as the centers draw them: the highest in the middle, north on top
  const at = (r, d) => [r * Math.sin(d * Math.PI / 180), -r * Math.cos(d * Math.PI / 180)].map(v => v.toFixed(2)).join(" "), words = H.ASPECTS.filter(a => H.BANDS.some(b => where.has(`${a} ${b}`))), s = C.svg("svg", { viewBox: "-34 -41 68 78", class: "rose", role: "img", "aria-label": `Slopes facing ${words.length === 8 ? "all directions" : words.join(", ")}: ${names.filter((_, k) => H.ASPECTS.some(a => where.has(`${a} ${H.BANDS[k]}`))).join(", ").toLowerCase()}` });
  H.ASPECTS.forEach((a, i) => H.BANDS.forEach((b, k) => { const [r0, r1] = [[21, 31], [11, 21], [0, 11]][k], d = i * 45 - 22.5, e = d + 45; s.append(C.svg("path", { d: `M${at(r0, d)}L${at(r1, d)}A${r1} ${r1} 0 0 1 ${at(r1, e)}L${at(r0, e)}${r0 ? `A${r0} ${r0} 0 0 0 ${at(r0, d)}` : ""}Z`, class: where.has(`${a} ${b}`) ? "yes" : "no" })) })); s.append(C.svg("text", { x: 0, y: -33.5, "text-anchor": "middle" }, "N")); return s;
}
const CANADA = "https://avalanche.ca/", away = (href, textContent) => el("a", { href, textContent, target: "_blank", rel: "noopener" });
// Western Canada and Yukon, where Avalanche Canada forecasts. Its forecasts are only linked: reading them needs a key and terms of their own
const canadian = (lat, lon) => lat > 49 && lat < 70 && lon < -113 && lon > -141 && !(lat < 60 && lon < -130 && lat - 56 > (-130 - lon) * .55);
/** An element with the avalanche forecast there, or null where there is none. then: called when it has filled */
function block(lat, lon, then = () => { }) {
  const z = list && H.zoneAt(list, lat, lon); if (!z) return canadian(lat, lon) ? el("div", { className: "avy" }, el("h2", { textContent: "Avalanche forecast" }), el("p", {}, "See ", away(CANADA, "Avalanche Canada"), ".")) : null;
  const box = el("div", { className: "avy" }, el("h2", { textContent: / zone$/i.test(z.name) ? "Avalanche danger" : `Avalanche danger: ${z.name}` }), el("p", { textContent: "Loading…" }));
  bulletin(z).then(b => {
    const more = el("p", {}, away(z.link, `Full forecast of the ${z.by}`)); if (!b) return box.lastChild.replaceWith(el("p", { textContent: z.off ? "The avalanche center is closed for the season: no forecast." : "No danger rating is in effect here now. The center may have more information." }), more);
    const stamp = t => new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }), days = b.days[1] && b.detail ? 2 : 1;
    const rows = b.detail ? [2, 1, 0].map(k => el("tr", {}, el("th", { scope: "row", textContent: b.names[k] }), ...b.days.slice(0, days).map(d => el("td", {}, chip(d[k]))))) : [el("tr", {}, el("th", { scope: "row", textContent: "Highest danger" }), el("td", {}, chip(b.days[0][0])))];
    box.lastChild.replaceWith(el("div", { className: "soft", textContent: `${b.from ? `Issued ${stamp(b.from)}, valid` : "Valid"} to ${stamp(b.until)}` }), el("table", {}, ...(days > 1 ? [el("thead", {}, el("tr", {}, el("th"), el("th", { scope: "col", textContent: "This forecast" }), el("th", { scope: "col", textContent: "Next day" })))] : []), el("tbody", {}, ...rows)), ...(z.advice ? [el("p", { textContent: H.plain(z.advice) })] : []),
      ...b.problems.slice(0, 3).map(p => el("div", { className: "problem" }, p.where.size ? rose(p.where, b.names) : el("span"), el("div", {}, el("b", { textContent: p.name }), ...(p.likelihood ? [el("div", { textContent: p.likelihood[0].toUpperCase() + p.likelihood.slice(1) })] : []), ...(p.size.length ? [el("div", { textContent: `Size ${[...new Set(p.size)].join(" to ")} of 5` })] : [])))), more);
  }).catch(() => box.lastChild.replaceWith(el("p", {}, "This avalanche forecast could not be loaded. ", away(z.link, "Open it at the center.")))).finally(then); return box;
}

// ---- Where a spot is, from the nearest landmark, as in Snow Stake and from its files: "3 mi SW of Truckee". Larger towns count from farther away
const file = name => keepFor("mark " + name, 1e12, () => fetched(`https://snowstake.github.io/ski/landmarks/${name}.json`));
async function whereIs(lat, lon) {
  const rad = Math.PI / 180, wide = Math.cos(lat * rad), cells = new Set(), index = await file("index"), reach = [1, 1.3, 2, 3]; for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) cells.add(`${Math.floor((lat + dy) / 4) * 4}_${Math.floor((lon + dx / wide) / 4) * 4}`); let best = null;
  for (const f of await Promise.all([...cells].filter(c => index.includes(c)).map(file))) for (let i = 0; i < f.names.length; i++) { const la = f.at[i * 3] / 1000, lo = f.at[i * 3 + 1] / 1000, miles = 3959 * Math.hypot((lo - lon) * rad * wide, (la - lat) * rad), score = miles / reach[f.at[i * 3 + 2]]; if (miles < 60 && (!best || score < best.score)) best = { name: f.names[i], la, lo, miles, score } }
  if (!best) return null; if (best.miles < .5) return "Near " + best.name; const far = best.miles * (set.metric ? 1.609344 : 1), way = (Math.atan2((lon - best.lo) * wide, lat - best.la) / rad + 360) % 360;
  return `${Math.max(1, Math.round(far))} ${set.metric ? "km" : "mi"} ${H.ASPECTS[Math.round(way / 45) % 8].replace(/north|south|east|west/g, w => w[0].toUpperCase())} of ${best.name}`;
}
const coordinates = (lat, lon) => `${Math.abs(lat).toFixed(3)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(3)}° ${lon < 0 ? "W" : "E"}`, called = new Map(), calls = (lat, lon, name) => called.set(lat.toFixed(4) + "," + lon.toFixed(4), name), spotName = async (lat, lon) => called.get((+lat).toFixed(4) + "," + (+lon).toFixed(4)) ?? whereIs(lat, lon).catch(() => null).then(n => n ?? coordinates(lat, lon));
Object.assign(shared, { zones, bulletin, avalanche: block, avalancheHere: (lat, lon) => canadian(lat, lon) || !!(list && H.zoneAt(list, lat, lon)), chip, spotName, calls, drawAvalanche: draw }); draw();
$("ahavy").onclick = () => $("layers").querySelector("[data-k=avalanche]").click();
})();
