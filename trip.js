// A route as a trip: reading files, distances and heights, pace and times, and the forecast where the traveler is. Nothing here touches the page
globalThis.trip = (() => {
  const HOUR = 36e5, RAD = Math.PI / 180;
  const meters = (a, b) => { const x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * RAD), y = b[0] - a[0]; return Math.hypot(x, y) * RAD * 6371008.8 };
  const long = line => line.reduce((s, p, i) => i ? s + meters(line[i - 1], p) : 0, 0);

  // ---- Files. Each gives { lines: [{ name, points: [[lat, lon], …], times: [[first, last there], …] if they were recorded }], marks: [{ name, lat, lon }] }
  const good = ([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
  const moment = v => { const t = typeof v === "number" ? v < 1e11 ? v * 1000 : v : v ? Date.parse(v) : NaN; return t > 3e11 ? t : NaN };   // no clock was set before 1979
  function clean({ name, points, times }) {   // the same place again and again is one point; times that run backwards are left out
    const out = [], when = []; let last = -Infinity;
    points.forEach((p, i) => { if (!good(p)) return; let t = moment(times?.[i]); if (t >= last) last = t; else t = NaN; const q = out.at(-1); if (q && p[0] === q[0] && p[1] === q[1]) { if (t >= last) { const w = when.at(-1); if (Number.isNaN(w[0])) w[0] = t; w[1] = t } } else { out.push(p); when.push([t, t]) } });
    const known = when.filter(w => w[0] === w[0]); return { name, points: out, ...(known.length > 1 && known.at(-1)[1] - known[0][0] >= 60e3 ? { times: when } : {}) };
  }
  const tidy = ({ lines, marks }) => ({ lines: lines.map(clean).filter(l => l.points.length > 1).sort((a, b) => long(b.points) - long(a.points)), marks: marks.filter(m => good([m.lat, m.lon])) });
  function readJSON(a) {
    const lines = [], marks = [], flip = c => c.map(p => [+p[1], +p[0]]), stamps = (c, o) => { const t = [o?.coordTimes ?? o?.coordinateProperties?.times ?? []].flat(3); return t.length === c.length ? t : c.map(p => +p[3]) };
    const take = (g, name, o) => { if (!g) return; if (g.type === "GeometryCollection") g.geometries.forEach(q => take(q, name, o)); else if (g.type === "LineString") lines.push({ name, points: flip(g.coordinates), times: stamps(g.coordinates, o) }); else if (g.type === "MultiLineString") lines.push({ name, points: flip(g.coordinates.flat()), times: stamps(g.coordinates.flat(), o) }); else if (g.type === "Point") marks.push({ name, lat: +g.coordinates[1], lon: +g.coordinates[0] }) };
    for (const f of a.type === "FeatureCollection" ? a.features : [a]) f.type === "Feature" ? take(f.geometry, String(f.properties?.title ?? f.properties?.name ?? "").trim(), f.properties) : take(f, "");
    return tidy({ lines, marks });
  }
  function readXML(doc) {   // GPX and KML
    const lines = [], marks = [], all = (e, tag) => [...e.getElementsByTagNameNS("*", tag)], name = e => [...e.children].find(c => c.localName === "name")?.textContent.trim() ?? "", num = v => v === null || v === "" ? NaN : +v, spot = e => [num(e.getAttribute("lat")), num(e.getAttribute("lon"))];
    for (const [group, tag] of [["trk", "trkpt"], ["rte", "rtept"]]) for (const e of all(doc, group)) lines.push({ name: name(e), points: all(e, tag).map(spot), times: all(e, tag).map(p => [...p.children].find(c => c.localName === "time")?.textContent.trim()) });
    for (const e of all(doc, "wpt")) { const [lat, lon] = spot(e); marks.push({ name: name(e), lat, lon }) }
    const pairs = text => text.trim().split(/\s+/).map(c => c.split(",").slice(0, 2).map(num)).map(([lon, lat]) => [lat, lon]);
    for (const e of all(doc, "Placemark")) {
      for (const l of all(e, "LineString")) lines.push({ name: name(e), points: pairs(all(l, "coordinates")[0]?.textContent ?? "") });
      for (const l of all(e, "Track")) lines.push({ name: name(e), points: all(l, "coord").map(c => { const [lon, lat] = c.textContent.trim().split(/\s+/).map(num); return [lat, lon] }), times: all(l, "when").map(w => w.textContent.trim()) });
      for (const p of all(e, "Point")) { const [lat, lon] = pairs(all(p, "coordinates")[0]?.textContent ?? "")[0]; marks.push({ name: name(e), lat, lon }) }
    }
    return tidy({ lines, marks });
  }
  // ---- Recorded times. A clock is [[how far, when], …], both only rising; several times at one place are a rest there
  /** The clock of a file's line { points, times } along the line simplify() made of its points: meters and milliseconds */
  function clock({ points, times }, line) {
    const out = [], kept = new Set(line); let base = 0, d = 0, part = [];
    points.forEach((p, i) => { if (i) d += meters(points[i - 1], p); part.push([d, times[i]]); if (!kept.has(p)) return; const first = part[0][0], raw = d - first, l = i ? meters(points[i - part.length + 1] ?? p, p) : 0; for (const [q, [a, b]] of i ? part.slice(1) : part) if (a === a) { const x = base + (raw ? (q - first) / raw * l : 0); out.push([x, a]); if (b > a) out.push([x, b]) } base += l; part = [part.at(-1)] });
    if (out[0][0] > 0) out.unshift([0, out[0][1]]); if (out.at(-1)[0] < base) out.push([base, out.at(-1)[1]]);
    const keep = new Uint8Array(out.length), todo = [[0, out.length - 1]], off = Math.max(20, base / 4000); keep[0] = keep[out.length - 1] = 1;   // nowhere farther than this from where the traveler was then
    while (todo.length) { const [a, b] = todo.pop(), [x, t] = out[a], span = out[b][1] - t; let far = off, at = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs(out[i][0] - x - (span ? (out[i][1] - t) / span : 0) * (out[b][0] - x)); if (e > far) { far = e; at = i } } if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) } }
    return out.filter((_, i) => keep[i]);
  }
  /** When a place is first reached; at the end, when the clock stops */
  function reached(c, x) { if (x >= c.at(-1)[0]) return c.at(-1)[1]; let lo = 0, hi = c.length - 1; while (lo < hi) { const m = lo + hi >> 1; if (c[m][0] >= x) hi = m; else lo = m + 1 } if (!lo) return c[0][1]; const [a, b] = [c[lo - 1], c[lo]]; return a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]) }
  /** The part of a clock between two places, as [[part of the way 0..1, minutes since its beginning], …]; unit: how long a minute is in the given clock; from: when the traveler left, if not at once */
  function part(c, a, b, unit = 1, from = reached(c, a)) { const to = reached(c, b); return [[0, 0], ...c.filter(([x, t]) => t > from && t < to && x >= a && x <= b).map(([x, t]) => [(x - a) / (b - a), (t - from) / unit]), [1, (to - from) / unit]] }
  /** When the traveler went on from a place: later than reached() after a rest of 5 minutes or more within 30 m */
  function left(c, x) { const t = reached(c, x), on = c.reduce((m, [d, at]) => at > m && Math.abs(d - x) <= 30 ? at : m, t); return on - t >= 5 * 60e3 ? on : t }
  const join = (a, la, b, lb) => { const all = la + lb, end = a.at(-1)[1]; return [...a.map(([x, t]) => [x * la / all, t]), ...b.slice(1).map(([x, t]) => [(la + x * lb) / all, end + t])] };
  /** The next time from now on with the same time of day. A time still to come, as in an exported plan, stays */
  function again(t, now = Date.now()) { if (t >= now) return t; const o = new Date(t), d = new Date(now); d.setHours(o.getHours(), o.getMinutes(), 0, 0); if (d < now) { d.setDate(d.getDate() + 1); d.setHours(o.getHours(), o.getMinutes(), 0, 0) } return +d }
  /** A route as a GPX file: its line with heights, and its stops as waypoints. points: the route's, in the same places as list, from samples(). plan: from schedule(), or null for no times.
   *  marks: for each stop { name, desc }. A stop where the traveler stays is in the line twice, with the arrival and the departure */
  function gpx(name, points, list, plan, marks, desc) {
    const esc = s => String(s ?? "").replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), tag = (k, v) => v ? `<${k}>${esc(v)}</${k}>` : "", iso = t => new Date(Math.round(t / 1000) * 1000).toISOString().replace(".000", "");
    const spot = (k, [lat, lon], h, t, more = "") => `<${k} lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${h == null ? "" : `<ele>${h.toFixed(1)}</ele>`}${plan ? `<time>${iso(t)}</time>` : ""}${more}</${k}>`;
    const out = [], sample = (i, t) => spot("trkpt", [list[i].lat, list[i].lon], list[i].h, t); let i = 0, last = 0; out.push(sample(0, plan?.start));
    for (let k = 1; k < points.length; k++) {   // the corners of the line, and the samples between them
      const line = points[k].line, end = list.findLastIndex(s => s.leg === k); let x = list[i].d;
      for (let j = 1; j < line.length - 1; j++) {
        x += meters(line[j - 1], line[j]); while (i + 1 < end && list[i + 1].d < x - 1) if (list[++i].d > last + 1) out.push(sample(i, plan?.arrive[i])); if (x <= last) continue;
        const a = list[i], b = list[i + 1], f = Math.min(1, Math.max(0, (x - a.d) / (b.d - a.d || 1))); out.push(spot("trkpt", line[j], a.h === null || b.h === null ? null : a.h + f * (b.h - a.h), plan && plan.leave[i] + f * (plan.arrive[i + 1] - plan.leave[i]))); last = x;
      }
      while (++i < end) if (list[i].d > last + 1) out.push(sample(i, plan?.arrive[i])); i = end; last = list[i].d; out.push(sample(i, plan?.arrive[i])); if (plan && plan.leave[i] > plan.arrive[i]) out.push(sample(i, plan.leave[i]));
    }
    const stops = list.flatMap((s, i) => s.stop === undefined ? [] : [spot("wpt", [s.lat, s.lon], s.h, plan?.arrive[i], tag("name", marks[s.stop]?.name) + tag("desc", marks[s.stop]?.desc))]);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="High Route" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata>${tag("name", name)}</metadata>\n${stops.join("\n")}\n<trk>${tag("name", name)}${tag("desc", desc)}<trkseg>\n${out.join("\n")}\n</trkseg></trk>\n</gpx>\n`;
  }
  // Fewer points, none of the left out farther than so many meters from the line
  function simplify(line, off = 3) {
    const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]], w = Math.cos(line[0][0] * RAD), xy = line.map(p => [p[1] * w * RAD * 6371008.8, p[0] * RAD * 6371008.8]); keep[0] = keep[line.length - 1] = 1;
    while (todo.length) { const [a, b] = todo.pop(); let far = off, at = -1; const [ax, ay] = xy[a], dx = xy[b][0] - ax, dy = xy[b][1] - ay, n = dx * dx + dy * dy; for (let i = a + 1; i < b; i++) { const t = n ? Math.min(1, Math.max(0, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / n)) : 0, d = Math.hypot(xy[i][0] - ax - t * dx, xy[i][1] - ay - t * dy); if (d > far) { far = d; at = i } } if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) } }
    return line.filter((_, i) => keep[i]);
  }
  /** The place on a line closest to a point: { at: [lat, lon], i: after which point of the line, d: meters along, far: meters off } */
  // The part of a line between two distances along it, with its ends
  function piece(line, from, to) {
    const out = []; let d = 0; for (let i = 1; i < line.length; i++) { const [p, q] = [line[i - 1], line[i]], m = meters(p, q), at = x => { const f = m ? Math.min(1, Math.max(0, (x - d) / m)) : 0; return [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])] }; if (d + m >= from && !out.length) out.push(at(from)); if (out.length) { if (d + m >= to || i === line.length - 1) { out.push(at(to)); break } if (d + m > from) out.push(q) } d += m }
    return out;
  }
  function onLine(line, p, from = 0) {
    const w = Math.cos(p[0] * RAD); let best = null, d = 0;
    for (let i = 0; i + 1 < line.length; i++) { const [a, b] = [line[i], line[i + 1]], dx = (b[1] - a[1]) * w, dy = b[0] - a[0], n = dx * dx + dy * dy, t = n ? Math.min(1, Math.max(0, ((p[1] - a[1]) * w * dx + (p[0] - a[0]) * dy) / n)) : 0, at = [a[0] + t * dy, a[1] + t * (b[1] - a[1])], far = meters(p, at), l = meters(a, b); if (d + t * l >= from && (!best || far < best.far)) best = { at, i, d: d + t * l, far }; d += l }
    return best;
  }

  // ---- The whole route as evenly spaced samples: { lat, lon, d: meters from the start, stop: number of the stop there, leg: number of the point it leads to, part: of the way there }
  /** points: [{ lat, lon, line: the way there from the point before, stop }]; the first and last always are stops */
  function samples(points, gap) {
    const out = [{ lat: points[0].lat, lon: points[0].lon, d: 0, stop: 0 }]; let d = 0, stop = 0;
    points.slice(1).forEach((p, k) => {
      const line = p.line, whole = long(line), n = Math.max(1, Math.round(whole / gap)); let i = 0, done = 0, l = meters(line[0], line[1] ?? line[0]);
      for (let j = 1; j <= n; j++) { const want = whole * j / n; while (i + 2 < line.length && done + l < want) { done += l; i++; l = meters(line[i], line[i + 1]) } const t = l ? Math.min(1, (want - done) / l) : 1, a = line[i], b = line[i + 1] ?? a; out.push({ lat: a[0] + t * (b[0] - a[0]), lon: a[1] + t * (b[1] - a[1]), d: d + want, leg: k + 1, part: j / n }) }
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
  /** When the traveler is where. stops: [{ stay: minutes, fixed: minutes from the last departure or null }] in order, the first and last included. clocks: per point, the recorded times of the way there, which go before pace and fixed.
   *  Gives { arrive: per sample, leave: per sample, stops: [{ arrive, leave, pace: minutes by the pace alone, recorded: null, "part" or "all", i }], start, end } */
  function schedule(list, stops, type, pace, start, clocks) {
    const arrive = [start], leave = [start], out = [{ arrive: start, leave: start, pace: 0, i: 0 }]; let from = 0;
    for (let i = 1; i < list.length; i++) {
      if (list[i].stop === undefined) continue; const each = []; let sum = 0, timed = 0; for (let j = from + 1; j <= i; j++) { const c = clocks?.[list[j].leg]; if (c) timed++; sum += c ? reached(c, list[j].part) - (list[j - 1].leg === list[j].leg ? reached(c, list[j - 1].part) : 0) : minutes(list[j - 1], list[j], type, pace); each.push(sum) }
      const s = stops[list[i].stop] ?? {}, last = i === list.length - 1, took = timed ? sum : s.fixed ?? sum, t0 = leave[from]; each.forEach((m, k) => { arrive[from + 1 + k] = leave[from + 1 + k] = t0 + (sum ? m / sum : (k + 1) / each.length) * took * 60e3 });
      leave[i] = arrive[i] + (last ? 0 : (s.stay ?? 0) * 60e3); out.push({ arrive: arrive[i], leave: leave[i], pace: sum, recorded: !timed ? null : timed === each.length ? "all" : "part", i }); from = i;
    }
    return { arrive, leave, stops: out, start, end: arrive.at(-1) };
  }
  /** Where the plan has the traveler at a distance: the time there. At a stop: the arrival, until the departure is past */
  function timeAt(list, plan, d, now = -Infinity) {
    let i = list.findIndex(s => s.d >= d - .01); if (i < 0) i = list.length - 1; if (!i) return plan.start; const a = list[i - 1], b = list[i];
    if (plan.leave[i] > plan.arrive[i] && b.d - d < 60) return Math.min(Math.max(now, plan.arrive[i]), plan.leave[i]); if (plan.leave[i - 1] > plan.arrive[i - 1] && d - a.d < 60) return Math.min(Math.max(now, plan.arrive[i - 1]), plan.leave[i - 1]);
    return plan.leave[i - 1] + (d - a.d) / (b.d - a.d || 1) * (plan.arrive[i] - plan.leave[i - 1]);
  }
  /** The same trip for a traveler who is at a distance at a time: what is behind is stretched to end then, what is ahead moves along.
   *  A stay of 4 hours or more, such as a night, takes up the difference, so that the next day starts as planned. late: milliseconds behind the plan */
  const NIGHT = 4;
  function moved(list, plan, d, at) {
    const due = timeAt(list, plan, d, at), late = at - due, begun = plan.start, k = due > begun ? Math.max(0, at - begun) / (due - begun) : 0, was = t => due > begun ? begun + (t - begun) * k : begun; let ahead = late;
    const arrive = [], leave = [], put = (a, l) => { const arrives = a <= due && !(a === due && due === begun) ? was(a) : a + ahead; let leaves; if (l <= due && due > begun) leaves = was(l); else { leaves = l + ahead; if (l - a >= NIGHT * HOUR && a >= due) { leaves = Math.max(arrives, l); ahead = leaves - l } else if (l - a >= NIGHT * HOUR) { leaves = Math.max(at, l); ahead = leaves - l } } arrive.push(arrives); leave.push(Math.max(arrives, leaves)) };
    list.forEach((s, i) => put(plan.arrive[i], plan.leave[i])); arrive[0] = begun;
    return { ...plan, arrive, leave, stops: plan.stops.map(s => ({ ...s, arrive: arrive[s.i], leave: leave[s.i] })), end: arrive.at(-1), late, d, at };
  }
  /** Every place where a route passes near a spot, at most so many meters farther than the nearest: [{ d, far }], and the least distance */
  function passes(list, p, slack = 60) {
    const w = Math.cos(p[0] * RAD), near = []; for (let i = 0; i + 1 < list.length; i++) { const a = list[i], b = list[i + 1], dx = (b.lon - a.lon) * w, dy = b.lat - a.lat, n = dx * dx + dy * dy, t = n ? Math.min(1, Math.max(0, ((p[1] - a.lon) * w * dx + (p[0] - a.lat) * dy) / n)) : 0; near.push({ d: a.d + t * (b.d - a.d), far: meters(p, [a.lat + t * dy, a.lon + t * (b.lon - a.lon)]) }) }
    const least = Math.min(...near.map(q => q.far)), out = []; let open = null; for (const q of near) { if (q.far > least + slack) { open = null; continue } if (!open) out.push(open = { ...q }); else if (q.far < open.far) Object.assign(open, q) }
    return { least, all: out };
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
    return { t, temp: over("temp"), wind: over("wind"), gust: over("gust"), from: now.from, code: now.code, water: fell("water") ?? 0, snow: fell("snow") ?? 0, kind: n.kind, storm: fell("storm"), sky: over("sky"), humid: over("humid"), aqi: over("aqi") };
  }
  // Hour by hour through the trip; the first and last hour count for the part that the trip has of them
  function hours(list, plan, all) {
    const out = []; for (let t = Math.floor(plan.start / HOUR) * HOUR; t < Math.max(plan.end, plan.start + 1); t += HOUR) { const a = Math.max(t, plan.start), b = Math.min(t + HOUR, plan.end), at = where(list, plan, (a + b) / 2), w = weather(all, at.d, Math.min(t + HOUR - 1, Math.max(t + 1, (a + b) / 2))); if (!w) { out.push(null); continue } const part = (b - a) / HOUR; out.push({ ...w, t: a, end: b, water: w.water * part, snow: w.snow * part, at }) } return out;
  }
  return { gpx, clock, part, reached, left, join, again, HOUR, TYPES, PACES, meters, long, readJSON, readXML, simplify, piece, onLine, samples, spacing, smooth, climb, minutes, schedule, timeAt, moved, passes, where, places, weather, hours };
})();
