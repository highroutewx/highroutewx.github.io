// The full forecast of a spot: 15 days in a table and in large graphs. It has an address of its own (#spot=39.4,-106.3), so it can be kept as a bookmark or sent
"use strict";
(() => {
const FC = forecast, HOUR = FC.HOUR, DAY = 24 * HOUR, { amount: rough, svg, when, windRow, bandOf, spotData, outlookLines } = shared, box = $("detail"); let mine = 0, pushed = false, again = null;
const amount = (v, snow) => { const inch = v / 2.54; return !snow ? rough(v, snow) : set.metric ? (v < .1 ? "0" : `${v < 3 ? v.toFixed(1) : Math.round(v)} cm`) : inch < .05 ? "0" : `${inch < 3 ? inch.toFixed(1) : Math.round(inch)}"` };
const TIP = "Drag across a graph to look closer; double-tap for all 15 days.", mph = k => k * (set.metric ? 1.852 : 1.15078), degrees = f => set.metric ? (f - 32) / 1.8 : f;
const height = m => m == null ? "" : set.metric ? `${Math.round(m)} m` : `${Math.round(m * 3.28084).toLocaleString()} ft`;
function daysOf(hours) {   // calendar days; an amount belongs to the hour before its time
  const all = new Map(); for (const h of hours) { const key = new Date(h.t - 1).toDateString(); if (!all.has(key)) all.set(key, []); all.get(key).push(h) } return [...all.values()].filter(d => d.length > 2 || all.size === 1);
}
function sky(day) {   // what the day is like: the weather that lasts, or the usual cloud cover by day with what falls at times
  const wet = day.filter(h => h.code >= 45), light = day.filter(h => { const o = new Date(h.t).getHours(); return o >= 7 && o <= 19 }), codes = (light.length ? light : day).map(h => h.code).filter(c => c !== null && c < 4).sort((a, b) => a - b);
  const usual = list => { const n = new Map(); for (const h of list) n.set(h.code, (n.get(h.code) ?? 0) + 1); return FC.WORDS[[...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0]] ?? "" }, calm = FC.WORDS[codes[codes.length >> 1]] ?? "";
  if (!calm || wet.length >= day.length * .4) return usual(wet); return wet.length > 1 && innerWidth > 600 ? `${calm}, ${usual(wet).toLowerCase()} at times` : calm;
}
function table(hours, u, show, all) {
  const cell = (v, name) => el("td", { textContent: v === "0" ? "–" : v, className: v === "0" ? "zero" : name }), head = ["Day", "", "Low, high", "Snow", "Rain", "Gusts", "Lightning"];
  return el("table", { className: "days" }, el("thead", {}, el("tr", {}, ...head.map(t => el("th", { textContent: t === "Lightning" && innerWidth < 500 ? "Bolts" : t, scope: "col" })))), el("tbody", {}, ...daysOf(hours).slice(0, all ? 99 : 7).map(day => {
    const s = FC.total(day, day.length), t = day.map(h => h.temp), storm = day.map(h => h.storm).filter(v => v !== null), chance = storm.length ? Math.round(Math.max(...storm)) : null, from = new Date(day[0].t - 1), gust = Math.max(...day.map(h => h.gust ?? h.wind ?? 0));
    return el("tr", { onclick: () => show(day[0].t - HOUR, day.at(-1).t) }, el("th", { scope: "row", textContent: `${from.toLocaleDateString([], { weekday: "short" })} ${from.getMonth() + 1}/${from.getDate()}` }), el("td", { textContent: sky(day) }), el("td", { textContent: `${u.temp(Math.min(...t))}, ${u.temp(Math.max(...t))}` }), cell(amount(s.snow, true), "some"), cell(amount(s.rain, false), "wet"), el("td", { textContent: u.wind(gust) }), el("td", { textContent: chance === null ? "" : chance ? chance + "%" : "–", className: chance >= 15 ? "hot" : chance ? "" : "zero" }));
  })));
}
function graphs(hours, u) {
  const full = [hours[0].t, Math.min(hours.at(-1).t, hours[0].t + 15 * DAY)], holder = el("div"), sizes = el("div", { className: "switch", role: "group", ariaLabel: "Time shown" }), M = { l: 40, r: 12, t: 10, b: 34 }; let view = [full[0], full[0] + 7 * DAY], hover = null, drag = null, tapped = 0, W = 800;
  const X = t => M.l + (t - view[0]) / (view[1] - view[0]) * (W - M.l - M.r), T = x => view[0] + (x - M.l) / (W - M.l - M.r) * (view[1] - view[0]), at = t => hours[Math.min(hours.length - 1, Math.max(0, Math.round((t - hours[0].t) / HOUR)))];
  const go = (a, b) => { const w = Math.min(Math.max(b - a, 12 * HOUR), full[1] - full[0]); a = Math.max(full[0], Math.min(a, full[1] - w)); view = [a, a + w]; hover = null; draw() };
  for (const [n, name] of [[2, "48 h"], [3, "72 h"], [7, "7 days"], [15, "15 days"]]) sizes.append(el("button", { textContent: name, value: n, onclick: () => go(full[0], full[0] + n * DAY) }));
  const panel = (name, H) => { const p = { H, name: el("h3", { textContent: name }), say: el("span", { className: "say" }), s: svg("svg", { role: "img" }) }; p.box = el("div", { className: "plot" }, p.name, p.say, p.s); holder.append(p.box); listen(p.s); return p }, tell = (p, bold, rest = "") => p.say.replaceChildren(el("b", { textContent: bold }), rest);
  const snow = panel("Snow", 140), rain = panel("Rain and mix", 140), warm = panel("Temperature", 170), blow = panel("Wind", 205), bolt = panel("Chance of lightning", 120);
  function frame(p, low, high, lines, unit, top = M.t) {
    const { s, H } = p; s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.replaceChildren(); const raw = (high - low || 1) / lines, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find(m => m * ten >= raw * .999) * ten, y0 = Math.floor(low / step + 1e-6) * step, y1 = Math.max(Math.ceil(high / step - 1e-6) * step, y0 + step), Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - top - M.b);
    for (let v = y0; v <= y1 + step * 1e-6; v += step) s.append(svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }), svg("text", { x: M.l - 6, y: Y(v) + 4, "text-anchor": "end" }, String(+v.toFixed(2)) + unit));
    const days = (view[1] - view[0]) / DAY, every = Math.max(1, Math.ceil(days / (W / 62))), d0 = new Date(view[0]);
    for (let i = 0, t = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()); +t <= view[1]; t = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + ++i)) { const x = X(+t); if (+t >= view[0]) { s.append(svg("line", { x1: x, x2: x, y1: top, y2: H - M.b + 4, class: "grid" })); if (i % every === 0 && x < W - 22) s.append(svg("text", { x, y: H - M.b + 16, "text-anchor": "middle" }, t.toLocaleDateString([], { weekday: "short" })), svg("text", { x, y: H - M.b + 29, "text-anchor": "middle" }, `${t.getMonth() + 1}/${t.getDate()}`)) } if (days <= 3.1) for (const o of (W - M.l) / days > 250 ? [6, 12, 18] : [12]) { const q = +new Date(t.getFullYear(), t.getMonth(), t.getDate(), o), qx = X(q); if (q > view[0] && q < view[1] && qx < W - 22 && qx > M.l + 14) s.append(svg("text", { x: qx, y: H - M.b + 16, "text-anchor": "middle" }, new Date(q).toLocaleTimeString([], { hour: "numeric" }))) } }
    return Y;
  }
  const line = (list, Y, cls, more) => svg("path", { d: list.map(([t, v], i) => `${i ? "L" : "M"}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join(""), class: cls, ...more }), cross = (p, dots, top = M.t) => p.s.append(svg("line", { x1: X(hover), x2: X(hover), y1: top, y2: p.H - M.b, class: "mark" }), ...dots.map(y => svg("circle", { cx: X(hover), cy: y, r: 4, fill: "#ecfaf3", stroke: "#0e1f19", "stroke-width": 2 })));
  function fell(p, key, part) {   // bars; key: the snow, or the water that is not snow
    const long = (view[1] - view[0]) / HOUR, by = long <= 50 ? 1 : long <= 100 ? 3 : long <= 200 ? 6 : 12, snowy = key === "snow", size = h => snowy ? h.snow : FC.total([h], 1).rain, bars = new Map();
    for (const h of part) { const start = new Date(h.t - 1); start.setMinutes(0, 0, 0); start.setHours(Math.floor(start.getHours() / by) * by); const k = +start, b = bars.get(k) ?? { t: k, v: 0, top: 0, kind: 0 }, v = size(h); b.v += v; if (v > b.top) { b.top = v; b.kind = h.kind === 2 ? 1 : h.kind } bars.set(k, b) }
    const list = [...bars.values()], sum = list.reduce((a, b) => a + b.v, 0), least = snowy ? .1 : .1, conv = v => set.metric ? v : snowy ? v / 2.54 : v / 25.4; p.s.style.display = sum < least ? "none" : ""; if (sum < least) return tell(p, "None", " expected in this time");
    const Y = frame(p, 0, Math.max(...list.map(b => conv(b.v)), set.metric ? 1 : snowy ? .5 : .1), 3, ""), on = hover === null ? null : list.find(b => hover > b.t && hover <= b.t + by * HOUR);
    for (const b of list) if (b.v >= .03) { const a = Math.max(M.l, X(b.t)) + .6, z = Math.min(W - M.r, X(b.t + by * HOUR)) - .6, h = Math.max(1.5, p.H - M.b - Y(conv(b.v))); if (z > a) p.s.append(svg("rect", { x: a, y: p.H - M.b - h, width: z - a, height: h, rx: Math.min(3, (z - a) / 3), fill: `rgb(${W_.SHADES[snowy ? "snow" : FC.KINDS[b.kind]][snowy ? 6 : b.kind ? 5 : 2]})`, opacity: on && on !== b ? .45 : 1 })) }
    on ? tell(p, amount(on.v, snowy), ` in ${by} h from ${when(on.t)}`) : tell(p, amount(sum, snowy), ` in this time${snowy ? "" : ", melted"}`); if (hover !== null) cross(p, []);
  }
  function draw() {
    W = Math.max(holder.clientWidth, 280); const part = hours.filter(h => h.t >= view[0] && h.t <= view[1]), h = hover === null ? null : at(hover); if (h) hover = h.t; [...sizes.children].forEach(b => b.setAttribute("aria-pressed", view[0] === full[0] && Math.abs(Math.min(b.value * DAY, full[1] - full[0]) - (view[1] - view[0])) < HOUR));
    fell(snow, "snow", part); fell(rain, "rain", part);
    { const list = part.map(q => [q.t, degrees(q.temp)]), v = list.map(q => q[1]), low = Math.min(...v), high = Math.max(...v), Y = frame(warm, low, Math.max(high, low + 8), 4, "°"), f = Y(degrees(32)), id = "f" + Math.random().toString(36).slice(2);
      for (const [n, y, tall] of [["a", -99, f + 99], ["b", f, 999]]) { const c = svg("clipPath", { id: id + n }); c.append(svg("rect", { x: 0, y, width: W, height: Math.max(0, tall) })); warm.s.append(c) } warm.s.append(line(list, Y, "warm", { "clip-path": `url(#${id}a)` }), line(list, Y, "cool", { "clip-path": `url(#${id}b)` })); if (f > M.t && f < warm.H - M.b) warm.s.append(svg("line", { x1: M.l, x2: W - M.r, y1: f, y2: f, class: "ice" }), svg("text", { x: W - M.r, y: f - 4, "text-anchor": "end" }, "Freezing"));
      if (h) { cross(warm, [Y(degrees(h.temp))]); tell(warm, u.temp(h.temp) + u.degree.slice(1), ` ${when(h.t)}${FC.WORDS[h.code] ? ", " + FC.WORDS[h.code].toLowerCase() : ""}`) } else tell(warm, `${Math.round(low)}° to ${Math.round(high)}${u.degree}`) }
    { const list = part.filter(q => q.wind !== null), gust = q => mph(q.gust ?? q.wind), top = 52; if (list.length) { const Y = frame(blow, 0, Math.max(set.metric ? 30 : 20, ...list.map(gust)), 3, "", top), most = list.reduce((a, q) => gust(q) > gust(a) ? q : a); blow.s.append(bandOf(list.map(q => [X(q.t), Y(gust(q)), Y(mph(q.wind))])), line(list.map(q => [q.t, gust(q)]), Y, "gust"), line(list.map(q => [q.t, mph(q.wind)]), Y, "wind")); windRow(blow.s, M.l, W - M.r, W < 500 ? 30 : 44, 12, px => at(T(px)));
      if (h && h.wind !== null) { cross(blow, [Y(mph(h.wind)), Y(gust(h))], top); tell(blow, `${u.wind(h.wind)} ${u.speed}${h.from === null ? "" : ` from the ${W_.compass(h.from)}`}`, `, gusts ${u.wind(h.gust ?? h.wind)}, ${when(h.t)}`) } else tell(blow, `Strongest gusts: ${u.wind(most.gust ?? most.wind)} ${u.speed}`, ` ${when(most.t)}`) } }
    { const list = part.filter(q => q.storm !== null).map(q => [q.t, q.storm]), top = Math.max(0, ...list.map(q => q[1])); bolt.s.style.display = top >= 1 ? "" : "none"; if (!list.length) tell(bolt, "Not covered", ": the forecast of thunderstorms ends after about 8 days, and is missing outside the US and southern Canada"); else if (top < 1) tell(bolt, "None", " expected in this time"); else { const Y = frame(bolt, 0, Math.max(20, top), 2, "%"); bolt.s.append(line(list, Y, "bolt")); if (h && h.storm !== null) { cross(bolt, [Y(h.storm)]); tell(bolt, Math.round(h.storm) + "%", ` ${when(h.t)}`) } else tell(bolt, `Up to ${Math.round(top)}%`, list.at(-1)[0] < part.at(-1).t ? ` until ${when(list.at(-1)[0])}, where this forecast ends` : "") } }
    if (drag && Math.abs(drag.to - drag.from) > 6) for (const p of [snow, rain, warm, blow, bolt]) p.s.append(svg("rect", { x: Math.min(drag.from, drag.to), y: 0, width: Math.abs(drag.to - drag.from), height: p.H - M.b, class: "drag" }));
  }
  function listen(s) {
    const px = e => { const r = s.getBoundingClientRect(); return Math.max(M.l, Math.min(W - M.r, (e.clientX - r.left) / r.width * W)) };
    s.onpointerdown = e => { if (e.button) return; drag = { from: px(e), to: px(e) }; s.setPointerCapture(e.pointerId) }; s.onpointermove = e => { if (drag) drag.to = px(e); hover = T(px(e)); draw() };
    s.onpointerup = e => { const g = drag; drag = null; if (g && Math.abs(g.to - g.from) > 14) { const a = T(g.from), b = T(g.to); go(Math.min(a, b), Math.max(a, b)) } else if (e.timeStamp - tapped < 400) { tapped = 0; go(...full) } else { tapped = e.timeStamp; hover = T(px(e)); draw() } };
    s.onpointercancel = () => { drag = null; hover = null; draw() }; s.onpointerleave = () => { if (!drag) { hover = null; draw() } };
  }
  return { nodes: [sizes, holder], draw, show(a, b) { go(a, b); sizes.scrollIntoView({ block: "start", behavior: "smooth" }) } };
}
const W_ = weather;
async function fill(lat, lng) {
  const me = ++mine, name = el("h2", { id: "detailtitle", textContent: "Forecast" }), bar = el("div", { className: "bar" }, name, el("button", { textContent: "Close", onclick: () => box.close() })), body = el("div", {}, el("p", { textContent: "Loading…" })); again = null; box.replaceChildren(bar, body); if (!box.open) box.showModal(); box.scrollTop = 0;
  try {
    shared.spotName(lat, lng).then(n => { if (me === mine) name.textContent = n }); const avy = el("div"), danger = () => { const b = shared.avalanche(lat, lng); if (b) avy.replaceChildren(b) }; shared.zones().then(danger, danger);
    const [got, storm, hail] = await spotData(lat, lng); if (me !== mine) return; const now = Date.now(), { height: m, hours } = FC.readSpot(got, now), nws = FC.official(lat, lng), link = el("p", { hidden: true }, el("a", { href: nws.page, target: "_blank", rel: "noopener", textContent: "Official NWS forecast for this spot" }));
    hold("nws " + nws.ask, () => fetched(nws.ask)).then(a => { link.hidden = !a.properties?.forecast }).catch(() => { });
    const where = el("div", { className: "soft", textContent: `${lat.toFixed(4)}, ${lng.toFixed(4)}${m == null ? "" : ", " + height(m)}` });
    let all = false; const paint = () => {
      const u = W_.units(set.metric), h = hours[0], g = graphs(hours, u), lines = outlookLines(storm, hail, lat, lng, now, 8), days = el("div", {}, table(hours, u, g.show, all)), more = el("button", { className: "more", textContent: all ? "Show 7 days" : "Show all 15 days", onclick() { all = !all; days.replaceChildren(table(hours, u, g.show, all)); more.textContent = all ? "Show 7 days" : "Show all 15 days" } });
      body.replaceChildren(where, el("div", {}, el("span", { className: "big", textContent: u.temp(h.temp) + u.degree.slice(1) }), ` ${FC.WORDS[h.code] ?? ""}`), el("div", { textContent: h.wind === null ? "" : `Wind ${h.from === null ? "" : W_.compass(h.from) + " "}${u.wind(h.wind)} ${u.speed}${h.gust ? `, gusts ${u.wind(h.gust)}` : ""}` }), days, more, avy, ...g.nodes, el("p", { className: "soft", textContent: TIP }), ...(lines.length ? [el("div", { className: "outs" }, el("b", { textContent: "Storm outlook" }), ...lines)] : []), link, el("p", { className: "soft", innerHTML: 'Days 8 to 15 are a rough guide. Times are in this device\'s time zone. <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>' })); g.draw(); again = g.draw;
    }; paint();
  } catch { if (me === mine) { held.delete(`spot ${lat.toFixed(3)} ${lng.toFixed(3)}`); body.replaceChildren(el("p", { textContent: "This forecast could not be loaded." }), el("button", { textContent: "Try again", onclick: () => fill(lat, lng) })) } }
}
const asked = () => { const m = /^#spot=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash); return m && Math.abs(m[1]) <= 85 && Math.abs(m[2]) <= 180 ? [+m[1], +m[2]] : null };
shared.detail = (lat, lng) => { history.pushState(null, "", `#spot=${+lat.toFixed(4)},${+lng.toFixed(4)}`); pushed = true; fill(+lat.toFixed(4), +lng.toFixed(4)) };
box.addEventListener("close", () => { mine++; again = null; if (!asked()) return; if (pushed) { pushed = false; history.back() } else history.replaceState(null, "", location.pathname + location.search) });
addEventListener("popstate", () => { const a = asked(); if (a) fill(...a); else if (box.open) { pushed = false; box.close() } });
addEventListener("resize", () => again?.()); const first = asked(); if (first) { map.setView(first, Math.max(9, map.getZoom()), { animate: false }); fill(...first) }
})();
