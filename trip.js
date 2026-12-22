// A route as a trip: reading files, distances and heights, pace and times, and the forecast where the traveler is. Nothing here touches the page
globalThis.trip = (() => {
  const HOUR = 36e5, RAD = Math.PI / 180;
  const meters = (a, b) => { const x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * RAD), y = b[0] - a[0]; return Math.hypot(x, y) * RAD * 6371008.8 };
  const long = line => line.reduce((s, p, i) => i ? s + meters(line[i - 1], p) : 0, 0);

  // ---- Files. Each gives { lines: [{ name, points: [[lat, lon], …] }], marks: [{ name, lat, lon }] }
  const good = ([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
  const tidy = ({ lines, marks }) => ({ lines: lines.map(l => ({ name: l.name, points: l.points.filter(good).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]) })).filter(l => l.points.length > 1).sort((a, b) => long(b.points) - long(a.points)), marks: marks.filter(m => good([m.lat, m.lon])) });
  function readJSON(a) {
    const lines = [], marks = [], flip = c => c.map(p => [+p[1], +p[0]]);
    const take = (g, name) => { if (!g) return; if (g.type === "GeometryCollection") g.geometries.forEach(q => take(q, name)); else if (g.type === "LineString") lines.push({ name, points: flip(g.coordinates) }); else if (g.type === "MultiLineString") lines.push({ name, points: flip(g.coordinates.flat()) }); else if (g.type === "Point") marks.push({ name, lat: +g.coordinates[1], lon: +g.coordinates[0] }) };
    for (const f of a.type === "FeatureCollection" ? a.features : [a]) f.type === "Feature" ? take(f.geometry, String(f.properties?.title ?? f.properties?.name ?? "").trim()) : take(f, "");
    return tidy({ lines, marks });
  }
  function readXML(doc) {   // GPX and KML
    const lines = [], marks = [], all = (e, tag) => [...e.getElementsByTagNameNS("*", tag)], name = e => [...e.children].find(c => c.localName === "name")?.textContent.trim() ?? "", num = v => v === null || v === "" ? NaN : +v, spot = e => [num(e.getAttribute("lat")), num(e.getAttribute("lon"))];
    for (const [group, tag] of [["trk", "trkpt"], ["rte", "rtept"]]) for (const e of all(doc, group)) lines.push({ name: name(e), points: all(e, tag).map(spot) });
    for (const e of all(doc, "wpt")) { const [lat, lon] = spot(e); marks.push({ name: name(e), lat, lon }) }
    const pairs = text => text.trim().split(/\s+/).map(c => c.split(",").slice(0, 2).map(num)).map(([lon, lat]) => [lat, lon]);
    for (const e of all(doc, "Placemark")) {
      for (const l of all(e, "LineString")) lines.push({ name: name(e), points: pairs(all(l, "coordinates")[0]?.textContent ?? "") });
      for (const l of all(e, "Track")) lines.push({ name: name(e), points: all(l, "coord").map(c => { const [lon, lat] = c.textContent.trim().split(/\s+/).map(num); return [lat, lon] }) });
      for (const p of all(e, "Point")) { const [lat, lon] = pairs(all(p, "coordinates")[0]?.textContent ?? "")[0]; marks.push({ name: name(e), lat, lon }) }
    }
    return tidy({ lines, marks });
  }
  // Fewer points, none of the left out farther than so many meters from the line
  function simplify(line, off = 3) {
    const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]], w = Math.cos(line[0][0] * RAD), xy = line.map(p => [p[1] * w * RAD * 6371008.8, p[0] * RAD * 6371008.8]); keep[0] = keep[line.length - 1] = 1;
    while (todo.length) { const [a, b] = todo.pop(); let far = off, at = -1; const [ax, ay] = xy[a], dx = xy[b][0] - ax, dy = xy[b][1] - ay, n = dx * dx + dy * dy; for (let i = a + 1; i < b; i++) { const t = n ? Math.min(1, Math.max(0, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / n)) : 0, d = Math.hypot(xy[i][0] - ax - t * dx, xy[i][1] - ay - t * dy); if (d > far) { far = d; at = i } } if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) } }
    return line.filter((_, i) => keep[i]);
  }
  /** The place on a line closest to a point: { at: [lat, lon], i: after which point of the line, d: meters along, far: meters off } */
  function onLine(line, p, from = 0) {
    const w = Math.cos(p[0] * RAD); let best = null, d = 0;
    for (let i = 0; i + 1 < line.length; i++) { const [a, b] = [line[i], line[i + 1]], dx = (b[1] - a[1]) * w, dy = b[0] - a[0], n = dx * dx + dy * dy, t = n ? Math.min(1, Math.max(0, ((p[1] - a[1]) * w * dx + (p[0] - a[0]) * dy) / n)) : 0, at = [a[0] + t * dy, a[1] + t * (b[1] - a[1])], far = meters(p, at), l = meters(a, b); if (d + t * l >= from && (!best || far < best.far)) best = { at, i, d: d + t * l, far }; d += l }
    return best;
  }

  // ---- The whole route as evenly spaced samples: { lat, lon, d: meters from the start, stop: number of the stop there }
  /** points: [{ lat, lon, line: the way there from the point before, stop }]; the first and last always are stops */
  function samples(points, gap) {
    const out = [{ lat: points[0].lat, lon: points[0].lon, d: 0, stop: 0 }]; let d = 0, stop = 0;
    points.slice(1).forEach((p, k) => {
      const line = p.line, whole = long(line), n = Math.max(1, Math.round(whole / gap)); let i = 0, done = 0, l = meters(line[0], line[1] ?? line[0]);
      for (let j = 1; j <= n; j++) { const want = whole * j / n; while (i + 2 < line.length && done + l < want) { done += l; i++; l = meters(line[i], line[i + 1]) } const t = l ? Math.min(1, (want - done) / l) : 1, a = line[i], b = line[i + 1] ?? a; out.push({ lat: a[0] + t * (b[0] - a[0]), lon: a[1] + t * (b[1] - a[1]), d: d + want }) }
      d += whole; if (p.stop || k === points.length - 2) out.at(-1).stop = ++stop;
    });
    return out;
  }
  const spacing = whole => Math.max(40, whole / 4000);
  function smooth(h) { return h.map((v, i) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = h[i + k]; if (q !== undefined && q !== null) { s += q * (3 - Math.abs(k)); n += 3 - Math.abs(k) } } return n ? s / n : null }) }
  function climb(h, least = 6) {   // small ups and downs are noise of the terrain data
    let up = 0, down = 0, base = null; for (const v of h) { if (v === null) continue; if (base === null) base = v; else if (v - base >= least) { up += v - base; base = v } else if (base - v >= least) { down += base - v; base = v } } return { up, down };
  }

  // ---- Pace, after Werner Munter: a kilometer and 100 m of height count the same, and each way of traveling manages so many an hour: up, level, down
  const TYPES = { hike: ["Hike", 4, 4.5, 6], pack: ["Backpack", 3.2, 3.8, 5], run: ["Trail run", 7, 9, 11], ski: ["Ski tour", 4, 4.5, 10], shoe: ["Snowshoe", 3, 3.4, 4.8] }, PACES = { slow: ["Slow", .75], normal: ["Normal", 1], fast: ["Fast", 1.3] };
  function minutes(a, b, type, pace) { const km = (b.d - a.d) / 1000, dz = a.h === null || b.h === null ? 0 : b.h - a.h, grade = km ? dz / km / 1000 : 0, [, up, level, down] = TYPES[type]; return (km + Math.abs(dz) / 100) / ((grade > .03 ? up : grade < -.03 ? down : level) * PACES[pace][1]) * 60 }
  /** When the traveler is where. stops: [{ stay: minutes, fixed: minutes from the last departure or null }] in order, the first and last included.
   *  Gives { arrive: per sample, leave: per sample, stops: [{ arrive, leave, pace: minutes by the pace alone, d, h }], start, end } */
  function schedule(list, stops, type, pace, start) {
    const arrive = [start], leave = [start], out = [{ arrive: start, leave: start, pace: 0, i: 0 }]; let from = 0;
    for (let i = 1; i < list.length; i++) {
      if (list[i].stop === undefined) continue; const each = []; let sum = 0; for (let j = from + 1; j <= i; j++) { sum += minutes(list[j - 1], list[j], type, pace); each.push(sum) }
      const s = stops[list[i].stop] ?? {}, last = i === list.length - 1, took = s.fixed ?? sum, t0 = leave[from]; each.forEach((m, k) => { arrive[from + 1 + k] = leave[from + 1 + k] = t0 + (sum ? m / sum : (k + 1) / each.length) * took * 60e3 });
      leave[i] = arrive[i] + (last ? 0 : (s.stay ?? 0) * 60e3); out.push({ arrive: arrive[i], leave: leave[i], pace: sum, i }); from = i;
    }
    return { arrive, leave, stops: out, start, end: arrive.at(-1) };
  }
  function where(list, plan, t) {   // at a time: { lat, lon, d, h, still }
    let a = 0, b = list.length - 1; if (t <= plan.start) return { ...list[0], still: false }; if (t >= plan.end) return { ...list[b], still: false };
    while (b - a > 1) { const m = a + b >> 1; plan.arrive[m] <= t ? a = m : b = m } if (t <= plan.leave[a]) return { ...list[a], still: plan.leave[a] > plan.arrive[a] };
    const f = (t - plan.leave[a]) / (plan.arrive[b] - plan.leave[a] || 1), mix = k => list[a][k] === null || list[b][k] === null ? null : list[a][k] + f * (list[b][k] - list[a][k]); return { lat: mix("lat"), lon: mix("lon"), d: mix("d"), h: mix("h"), still: false };
  }

  // ---- The forecast along the way: for some places on the route, then for where the traveler is between them
  function places(list, most = 24) {
    for (let far = 2500, high = 200; ; far *= 1.25, high *= 1.25) { const out = [list[0]]; for (const s of list) { const l = out.at(-1); if (s.d - l.d >= far || s.h !== null && l.h !== null && Math.abs(s.h - l.h) >= high) out.push(s) } const end = list.at(-1); if (end.d > out.at(-1).d + 1) out.push(end); if (out.length <= most) return out.map(({ lat, lon, d, h }) => ({ lat, lon, d, h })) }
  }
  /** all: for each place its d and hours (forecast.readSpot). The weather there at a time, or null past the forecast's end */
  function weather(all, d, t) {
    let b = all.findIndex(p => p.d >= d); if (b < 0) b = all.length - 1; const a = Math.max(0, b - 1), f = all[b].d > all[a].d ? Math.min(1, (d - all[a].d) / (all[b].d - all[a].d)) : 1, near = all[f < .5 ? a : b];
    const hour = (p, when) => p.hours[Math.round((when - p.hours[0].t) / HOUR)], h0 = Math.floor(t / HOUR) * HOUR, g = (t - h0) / HOUR, sum = Math.ceil(t / HOUR) * HOUR;   // amounts are those of the hour before the time they carry
    if (t < all[0].hours[0].t - HOUR || !hour(near, sum)) return null;
    const over = k => { const at = p => { const u = hour(p, h0)?.[k] ?? null, v = hour(p, h0 + HOUR)?.[k] ?? null; return u === null ? v : v === null ? u : u + g * (v - u) }, u = at(all[a]), v = at(all[b]); return u === null ? v : v === null ? u : u + f * (v - u) }, fell = k => { const u = hour(all[a], sum)?.[k] ?? null, v = hour(all[b], sum)?.[k] ?? null; return u === null ? v : v === null ? u : u + f * (v - u) }, n = hour(near, sum), now = hour(near, Math.round(t / HOUR) * HOUR) ?? n;
    return { t, temp: over("temp"), wind: over("wind"), gust: over("gust"), from: now.from, code: now.code, water: fell("water") ?? 0, snow: fell("snow") ?? 0, kind: n.kind, storm: fell("storm") };
  }
  // Hour by hour through the trip; the first and last hour count for the part that the trip has of them
  function hours(list, plan, all) {
    const out = []; for (let t = Math.floor(plan.start / HOUR) * HOUR; t < Math.max(plan.end, plan.start + 1); t += HOUR) { const a = Math.max(t, plan.start), b = Math.min(t + HOUR, plan.end), at = where(list, plan, (a + b) / 2), w = weather(all, at.d, Math.min(t + HOUR - 1, Math.max(t + 1, (a + b) / 2))); if (!w) { out.push(null); continue } const part = (b - a) / HOUR; out.push({ ...w, t: a, end: b, water: w.water * part, snow: w.snow * part, at }) } return out;
  }
  return { HOUR, TYPES, PACES, meters, long, readJSON, readXML, simplify, onLine, samples, spacing, smooth, climb, minutes, schedule, where, places, weather, hours };
})();
