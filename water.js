// Where a route crosses streams without a bridge, whether NOAA's National Water Model has high water there at that time, and how much water a stream usually has. Drawn in planner.js
"use strict";
(root => {
  const HOUR = 36e5, CELL = 256, trailish = /^(path|footway|bridleway|cycleway|steps|track|pedestrian)$/, called = s => s && !/^unnamed/i.test(s) ? s : "";
  const onto = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + t * dx - x, ay + t * dy - y) };
  const along = (ax, ay, bx, by, way, most = .5) => Math.abs(Math.sin(Math.atan2(by - ay, bx - ax) - way)) < most;   // whether a line runs that way, or back
  // The pieces of lines by squares of the grid: near(x, y, r) gives those around a place, [ax, ay, bx, by, the line's own]
  function sorted(lines) {   // [[points, own], …]
    const cells = new Map(); for (const [q, own] of lines) for (let i = 0; i + 3 < q.length; i += 2) { const s = [q[i], q[i + 1], q[i + 2], q[i + 3], own]; for (let a = Math.floor(Math.min(s[0], s[2]) / CELL); a <= Math.floor(Math.max(s[0], s[2]) / CELL); a++) for (let b = Math.floor(Math.min(s[1], s[3]) / CELL); b <= Math.floor(Math.max(s[1], s[3]) / CELL); b++) { const c = a + "," + b; cells.has(c) ? cells.get(c).push(s) : cells.set(c, [s]) } }
    return (x0, y0, x1, y1) => { const got = new Set(); for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(y0 / CELL); b <= Math.floor(y1 / CELL); b++) for (const s of cells.get(a + "," + b) ?? []) got.add(s); return got };
  }
  /** line: the route, [[x, y, meters from the start], …] in trails.unit; ways: roads and trails (trails.read, all); streams: [x, y, …] with their name; one: meters in a unit.
      Gives the crossings that may have to be waded: [{ x, y, d, name, ford, off: no trail or road there, river: a river on the map, way: direction of the stream }]. Not bridges, nor roads, which have a bridge or a pipe unless the map says ford */
  function crossings(line, ways, streams, one) {
    const wet = sorted(streams.map(q => [q, q])), dry = sorted(ways.map(w => [w.points, w])), near = 15 / one, wide = 40 / one, out = [];   // a recorded track lies beside the trail it followed: up to 40 m away, a way in the same direction counts
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, da] = line[i - 1], [bx, by, db] = line[i];
      for (const [px, py, qx, qy, own] of wet(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))) {
        const v = (bx - ax) * (qy - py) - (by - ay) * (qx - px); if (!v) continue; const t = ((px - ax) * (qy - py) - (py - ay) * (qx - px)) / v, s = ((px - ax) * (by - ay) - (py - ay) * (bx - ax)) / v; if (t < 0 || t >= 1 || s < 0 || s >= 1) continue;
        const x = ax + t * (bx - ax), y = ay + t * (by - ay); let ford = false, bridge = false, best = Infinity, on = null; const way = Math.atan2(by - ay, bx - ax);
        for (const [a, b, c, d, w] of dry(x - wide, y - wide, x + wide, y + wide)) { const far = onto(x, y, a, b, c, d); if (far > wide || far > near && !along(a, b, c, d, way)) continue; if (w.ford) ford = true; if (w.level === 1) bridge = true; if (far < best) { best = far; on = w } }
        if (!ford && (bridge || on && !trailish.test(on.kind))) continue;
        out.push({ x, y, d: da + t * (db - da), name: called(own.name), ford, off: !on, river: !!own.river, way: Math.atan2(qy - py, qx - px) });
      }
    }
    out.sort((a, b) => a.d - b.d); return out.filter((c, i) => { const before = out[i - 1]; if (!before || c.d - before.d > 60 || c.name !== before.name) return true; if (c.ford) before.ford = true; if (!c.off) before.off = false; return false });   // arms of one stream
  }

  /** Where the line goes over a lake or a wide river away from roads and trails, whose bridges and dams carry it: [{ start, end: meters along the line, x, y: its middle, kind, name }], from 30 m of water. Banks and islands of up to 60 m in between do not end it.
      areas, names: trails.read's "water" and "water_name" by tile, "x,y"; side: a tile in units */
  function waters(line, ways, areas, names, side, one) {
    if (!Object.values(areas).some(a => a.length)) return []; const dry = sorted(ways.map(w => [w.points, w])), near = 15 / one, wide = 40 / one, out = []; let open = null;
    const within = (rings, x, y) => { let is = false; for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) is = !is; return is };
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, da] = line[i - 1], [bx, by, db] = line[i], n = Math.max(1, Math.ceil((db - da) / 10)), way = Math.atan2(by - ay, bx - ax);
      for (let k = 0; k < n; k++) {
        const t = (k + .5) / n, x = ax + t * (bx - ax), y = ay + t * (by - ay), tile = `${Math.floor(x / side)},${Math.floor(y / side)}`, on = areas[tile]?.find(a => within(a.rings, x, y)); if (!on) continue;
        let way1 = false; for (const [a, b, c, d] of dry(x - wide, y - wide, x + wide, y + wide)) { const far = onto(x, y, a, b, c, d); if (far <= near || far <= wide && along(a, b, c, d, way)) { way1 = true; break } } if (way1) continue;
        const from = da + k / n * (db - da), to = da + (k + 1) / n * (db - da); if (!open || from - open.end > 60) out.push(open = { start: from, wet: 0, kind: on.kind, name: "", all: [] });
        open.end = to; open.wet += to - from; open.all.push([x, y]); if (on.kind === "river") open.kind = "river"; if (!open.name) open.name = names[tile]?.find(q => q.name && (q.kind === "lake" || on.kind === "ocean") && q.rings.some(r => r.some((v, m) => m % 2 === 0 && within(on.rings, v, r[m + 1]))))?.name ?? "";
      }
    }
    return out.filter(o => o.wet >= 30).map(({ all, ...o }) => { const [x, y] = all[all.length >> 1]; return { ...o, x, y } });
  }
  /** Crossings and stretches of water in one list: a stretch takes in the streams that end in it, and has the river's line, by which its flow is found */
  function joined(found, stretches) {
    const of = o => found.filter(c => c.off && c.d >= o.start - 30 && c.d <= o.end + 30), taken = new Set(stretches.flatMap(of));
    return [...found.filter(c => !taken.has(c)), ...stretches.map(o => { const c = of(o).sort((a, b) => b.river - a.river || !!b.name - !!a.name)[0], d = (o.start + o.end) / 2; return { ...(c?.river ? c : { x: o.x, y: o.y, d, name: "", ford: false, off: true, river: o.kind === "river", way: NaN }), start: o.start, end: o.end, wide: o.wet, lake: o.kind !== "river", /* a river held back by a dam can be one too */ label: o.name } })].sort((a, b) => a.d - b.d);
  }

  // ---- The National Water Model's high water: near and above where a stream fills its bed, worked out for each stream. Lower 48 states
  const NWM = "https://maps.water.noaa.gov/server/rest/services/nwm/", LAYERS = ["ana_high_flow_magnitude/MapServer/0", "srf_18hr_high_water_arrival_time/MapServer/0", "mrf_nbm_10day_high_water_arrival_time/MapServer/1"], REACH = [1, 18, 240];
  const LEAST = 10;   // cubic feet a second. The model's high water of a rivulet can be a trickle
  const covered = (lat, lon) => lat > 24.4 && lat < 49.4 && lon > -124.9 && lon < -66.9;
  const urls = places => { const out = []; for (let i = 0; i < places.length; i += 60) for (const [k, l] of LAYERS.entries()) out.push([k, NWM + l + "/query?" + new URLSearchParams({ geometry: JSON.stringify({ points: places.slice(i, i + 60).map(p => p.map(v => +v.toFixed(5))) }), geometryType: "esriGeometryMultipoint", inSR: 4326, outSR: 4326, distance: 150, units: "esriSRUnit_Meter", where: "max_flow>=" + LEAST, outFields: "feature_id,name,reference_time,max_flow,high_water_threshold" + (k ? ",high_water_arrival_time,below_bank_return_time" : ""), geometryPrecision: 6, f: "json" })]); return out };   // places: [lon, lat]
  const time = s => s ? Date.parse(s.replace(" UTC", "").replace(" ", "T") + "Z") : NaN;
  function read(k, answer) {   // the streams of one answer: { name, paths, from, to, flow, high }
    if (!Array.isArray(answer?.features)) throw Error("unreadable");
    return answer.features.filter(f => f.geometry?.paths).map(({ attributes: a, geometry }) => { const made = time(a.reference_time), end = made + REACH[k] * HOUR; return { id: String(a.feature_id), name: called(a.name), paths: geometry.paths, from: k ? time(a.high_water_arrival_time) : made, to: k ? time(a.below_bank_return_time) || end : end, flow: a.max_flow, high: a.high_water_threshold } }).filter(r => r.from <= r.to && r.flow >= LEAST);
  }
  // ---- What a stream usually carries in each month: the EPA's estimates (NHDPlus) for every stream of the lower 48 states, from the land it drains and the gauges there are
  const EPA = "https://watersgeo.epa.gov/arcgis/rest/services/NHDPlus/NHDPlus/MapServer/2/query?", MONTHS = Array.from({ length: 12 }, (_, i) => `qe_${String(i + 1).padStart(2, "0")}`);
  const LARGE = 50;   // cubic feet a second: about where a mountain stream comes to the knee and pushes hard
  const HUGE = 500, WIDE = 50;   // not to be waded, whatever it carries today; and meters of water on the way
  const usualUrls = places => { const out = []; for (let i = 0; i < places.length; i += 60) out.push(EPA + new URLSearchParams({ geometry: JSON.stringify({ points: places.slice(i, i + 60).map(p => p.map(v => +v.toFixed(5))) }), geometryType: "esriGeometryMultipoint", inSR: 4326, outSR: 4326, distance: 150, units: "esriSRUnit_Meter", outFields: "comid,gnis_name," + MONTHS.join(), geometryPrecision: 6, f: "json" })); return out };
  function readUsual(answer) { if (!Array.isArray(answer?.features)) throw Error("unreadable"); return answer.features.filter(f => f.geometry?.paths).map(({ attributes: a, geometry }) => ({ id: String(a.comid), name: called(a.gnis_name), paths: geometry.paths, usual: MONTHS.map(m => a[m] >= 0 && a[m] !== null ? a[m] : null) })) }
  /** Which of the streams a crossing is on, the closest first: the same name within 150 m, or close by, in the same direction and without another name. The model's lines are not quite the map's */
  function matched(c, reaches, unit, one) {
    return reaches.map(r => {
      const same = c.name && c.name.toLowerCase() === r.name.toLowerCase(); if (c.name && r.name && !same) return null; let far = (same ? 150 : 40) / one, found = false;
      for (const path of r.paths) path.forEach((p, i) => { if (!i) return; const [ax, ay] = unit(path[i - 1][1], path[i - 1][0]), [bx, by] = unit(p[1], p[0]), v = onto(c.x, c.y, ax, ay, bx, by); if (v <= far && (same || along(ax, ay, bx, by, c.way, .8))) { far = v; found = true } }); return found ? { r, far: far - (same ? 1e6 : 0) } : null;
    }).filter(Boolean).sort((a, b) => a.far - b.far).map(f => f.r);
  }
  // The flow at present by the model. Its layer has the streams that are far from their usual flow of the season, and many others
  const nowUrls = places => { const out = []; for (let i = 0; i < places.length; i += 60) out.push(NWM + "ana_anomaly/MapServer/0/query?" + new URLSearchParams({ geometry: JSON.stringify({ points: places.slice(i, i + 60).map(p => p.map(v => +v.toFixed(5))) }), geometryType: "esriGeometryMultipoint", inSR: 4326, outSR: 4326, distance: 150, units: "esriSRUnit_Meter", outFields: "feature_id,name,latest_flow,valid_time", geometryPrecision: 6, f: "json" })); return out };
  function readNow(answer) { if (!Array.isArray(answer?.features)) throw Error("unreadable"); return answer.features.filter(f => f.geometry?.paths && f.attributes.latest_flow !== null).map(({ attributes: a, geometry }) => ({ id: String(a.feature_id), name: called(a.name), paths: geometry.paths, flow: a.latest_flow, time: time(a.valid_time) })) }
  /** The closest gauge with a flow on the river of that name, within 5 km. gauges: gauges.readStreams */
  function gauged(c, at, gauges) {
    if (!c.name) return null; const name = c.name.toLowerCase(), far = g => Math.hypot((g.lon - at.lon) * Math.cos(at.lat * Math.PI / 180), g.lat - at.lat) * 111.2;
    const g = gauges.filter(g => g.flow !== null && g.name.toLowerCase().startsWith(name) && !/[a-z]/.test(g.name.toLowerCase()[name.length] ?? "") && far(g) < 5).sort((a, b) => far(a) - far(b))[0]; return g ? { flow: g.flow, time: g.time, gauge: true } : null;
  }
  /** What is known of a crossing's stream: its high water and present flow (of the same stream where the sources have it), and its usual flow by month, or null */
  function known(c, reaches, streams, flows, unit, one) { const s = matched(c, streams, unit, one)[0], own = list => { const m = matched(c, list, unit, one); return s ? m.filter(r => r.id === s.id) : m }, f = own(flows)[0]; return { high: own(reaches), usual: s?.usual ?? null, now: f ? { flow: f.flow, time: f.time } : null, name: c.name || s?.name || "" } }
  /** found: [{ i: the sample there, name, ford, off, river, high, usual, now }]. "crossing": high water at any crossing, and off trails and roads a stream that carries much water at present, for a day.
      Also off them, a lake or river from 50 m of water, or a river that usually carries 500 cubic feet a second in that month (big), unless a gauge shows little now. "perhaps": off them, a stream that usually is large in that month. As hazard.periods. The model's hours and the traveler's are both rough: 3 hours around count too */
  function periods(found, plan, slack = 3 * HOUR) {
    return found.flatMap(c => {
      const a = c.a ?? c.i, b = c.b ?? c.i, from = plan.arrive[a], to = plan.leave[b], on = c.high.filter(r => r.from - slack <= to && r.to + slack >= from), one = { level: 1, from, to, a, b, why: new Set(), meters: 0, name: c.label || c.name, ford: c.ford, off: c.off };
      if (on.length) { const most = on.reduce((a, b) => b.flow > a.flow ? b : a); return [{ ...one, kind: "crossing", name: c.label || c.name || most.name, flow: most.flow, high: most.high }] } if (!c.off) return [];
      const usual = c.usual?.[new Date(from).getMonth()] ?? null, now = c.now && Math.abs(from - c.now.time) <= 24 * HOUR ? c.now : null;
      if (c.wide >= WIDE && (c.lake || usual === null || usual >= LARGE) && !(now?.flow < LARGE && !c.lake) || usual >= HUGE && !(now?.flow < LARGE)) return [{ ...one, kind: "crossing", big: true, wide: c.wide, lake: !!c.lake && !(usual >= HUGE), name: usual >= HUGE && c.name || one.name, usual, now }]; if (now?.flow >= LARGE) return [{ ...one, kind: "crossing", now }];
      return (usual === null ? c.river : usual >= LARGE) ? [{ ...one, kind: "perhaps", level: 0, usual, now }] : [];
    });
  }
  root.water = { crossings, waters, joined, covered, urls, read, usualUrls, readUsual, nowUrls, readNow, gauged, known, periods, LARGE, AHEAD: 240 * HOUR };
})(globalThis);
