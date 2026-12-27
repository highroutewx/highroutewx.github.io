// Hazards on a route: avalanche forecasts, what the terrain is like along the way, and when the weather makes it dangerous. Nothing here touches the page
globalThis.hazard = (() => {
  "use strict";
  const HOUR = 36e5, RAD = Math.PI / 180, ASPECTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"], BANDS = ["lower", "middle", "upper"];
  const DANGER = [["No rating", "#888888"], ["Low", "#50b848"], ["Moderate", "#fff200"], ["Considerable", "#f7941e"], ["High", "#ed1c24"], ["Extreme", "#231f20"]];   // the North American scale and its colors

  // ---- Avalanche forecasts of avalanche.org: the zones with today's highest danger, and one zone's forecast in detail
  const API = "https://api.avalanche.org/v2/public/", ZONES = API + "products/map-layer", product = z => `${API}product?type=forecast&center_id=${encodeURIComponent(z.center)}&zone_id=${encodeURIComponent(z.id)}`, centerOf = id => `${API}avalanche-center/${encodeURIComponent(id)}`;
  const time = s => { if (!s) return null; const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z"); return Number.isFinite(t) ? t : null };   // UTC, also where the service does not say so
  const link = u => /^https?:\/\//.test(u ?? "") ? u : "https://avalanche.org/";
  function zones(geo) {
    return (geo.features ?? []).filter(f => f.geometry && f.properties).map(f => {
      const p = f.properties, polygons = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates, all = polygons.flatMap(q => q[0]), box = [0, 1].flatMap(k => all.reduce(([a, b], c) => [Math.min(a, c[k]), Math.max(b, c[k])], [Infinity, -Infinity])), level = +p.danger_level;
      return { id: f.id, name: p.name, center: p.center_id, by: p.center, off: !!p.off_season, level: level >= 1 && level <= 5 ? level : 0, from: time(p.start_date), until: time(p.end_date), link: link(p.link || p.center_link), advice: p.travel_advice ?? "", warned: !!p.warning?.product, polygons, box };
    });
  }
  const inRing = (ring, x, y) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, ay] = ring[i], [bx, by] = ring[j]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) on = !on } return on };
  const zoneAt = (list, lat, lon) => list.find(({ box: [a, b, c, d], polygons }) => lon >= a && lon <= b && lat >= c && lat <= d && polygons.some(([outer, ...holes]) => inRing(outer, lon, lat) && !holes.some(h => inRing(h, lon, lat)))) ?? null;
  const levelAt = (z, t) => z.level && (z.from === null || t >= z.from - HOUR) && (z.until === null || t < z.until) ? z.level : 0;
  /** Whether a time is in the day after a zone's forecast ends. The map of the zones has only today's level: tomorrow's is in the zone's own forecast (bulletin) */
  const isLater = (z, t) => !!z.level && z.until !== null && t >= z.until && t < z.until + 24 * HOUR, laterAt = (z, b, t) => b?.days[1] && isLater(z, t) && dayOf(b, t) === 1 ? Math.max(...b.days[1]) : 0;
  const plain = s => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&rsquo;|&#0?39;/g, "'").replace(/\s+/g, " ").trim();
  function edges(names) {   // "7500-9500'" for the middle: where the bands meet, in feet. Bands by tree line have no heights
    const n = (plain(names?.middle).match(/\d[\d,]{3,}/g) ?? []).map(v => +v.replace(/,/g, "")).filter(v => v >= 1000 && v < 20000); return n.length === 2 && n[0] !== n[1] ? n.sort((a, b) => a - b) : null;
  }
  /** A zone's forecast: { from, until, days: [today's danger, tomorrow's or null], each [lower, middle, upper]; problems; names of the bands; edges; detail: whether the center gives more than one level }, or null if there is none now */
  function bulletin(z, p, center, now) {
    const own = center?.zones?.find(q => q.id === z.id)?.config?.elevation_band_names, names = BANDS.map(b => plain(own?.[b]).replace(/ ?elevations?/i, "").replace(/[⇣⇡]/g, m => m === "⇡" ? "above " : "below ").replace(/(\d)['’]/g, "$1 ft").replace(/(\d)ft/g, "$1 ft") || { lower: "Below treeline", middle: "Near treeline", upper: "Above treeline" }[b]), three = d => { const v = d && BANDS.map(b => +d[b] >= 1 && +d[b] <= 5 ? +d[b] : 0); return v && v.some(Boolean) ? v : null };
    const day = k => three(p?.danger?.find(d => d.valid_day === k)), from = time(p?.published_time) ?? z.from, until = time(p?.expires_time) ?? z.until ?? (from === null ? null : from + 24 * HOUR), today = day("current");
    const base = { from, until, names, edges: edges(own), link: z.link, by: z.by, zone: z.name, problems: [] }; if (until === null || now >= until) return null;
    if (!today) return levelAt(z, now) ? { ...base, days: [[z.level, z.level, z.level], null], detail: false } : null;
    const problems = (p.forecast_avalanche_problems ?? []).slice().sort((a, b) => a.rank - b.rank).map(q => ({ name: q.name, likelihood: q.likelihood ?? "", size: (q.size ?? []).map(Number).filter(Number.isFinite), where: new Set((q.location ?? []).map(s => s.toLowerCase().trim())) }));
    return { ...base, days: [today, day("tomorrow")], problems, detail: true };
  }
  const dayOf = (b, t) => t < b.until ? (t >= b.from - 12 * HOUR ? 0 : null) : t < b.until + 24 * HOUR && b.days[1] ? 1 : null;
  /** The largest avalanche a forecast expects, for slopes that no problem names: the largest of its problems, or without any size 3, and the danger level where that is more */
  const largest = (b, level) => { const all = b.problems.flatMap(p => p.size); return all.length ? Math.max(...all) : Math.max(3, level) };
  /** Whether steep slopes ([{ aspect: 0 to 7, h: meters, wooded: all of it in the trees, size: the smallest avalanche from there that gets here }]) are ones the forecast warns of at a time, with avalanches as large as it expects: { level, names of the problems, day }, level 0 if not, or null without a forecast for then */
  function meets(b, steep, t) {
    const day = b && dayOf(b, t); if (day === null || day === undefined || !b) return null; const danger = b.days[day], found = new Set(); let level = 0;
    for (const s of steep) {
      const feet = s.h * 3.28084, bands = b.edges ? [0, 1, 2].filter(k => (k === 0 || feet >= b.edges[k - 1] - 100) && (k === 2 || feet < b.edges[k] + 100)) : s.wooded && b.names.every(n => /tree/i.test(n)) ? [0, 1] : [0, 1, 2];   // within 100 feet of where two bands meet both count. Bands by tree line: a slope in the trees is not above it, an open one may be anywhere
      for (const k of bands) { if (danger[k] < 2) continue; const named = day === 0 ? b.problems.filter(p => p.where.has(`${ASPECTS[s.aspect]} ${BANDS[k]}`)) : []; if (day === 0 && b.problems.some(p => p.where.size) && !named.length) continue; const sizes = named.flatMap(p => p.size); if (s.size > (sizes.length ? Math.max(...sizes) : largest(b, danger[k]))) continue; level = Math.max(level, danger[k]); named.forEach(p => found.add(p.name)) }
    }
    return { level, names: [...found], day };
  }

  // ---- Snow on the ground, in inches. Snow Stake's numbers from NOAA's daily analysis (SNODAS), about 1 km, for the lower 48 and southern Canada: files for the squares of zoom 7, 258 x 258 with an edge of one
  const NEED = 8, VALUES = "https://snowstake.github.io/values/", SIDE = 258, charted = (lat, lon) => lat >= 24.1 && lat <= 53.96 && lon >= -126.2 && lon <= -62.3;
  async function readDepth(zipped) {
    const b = new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()), n = SIDE * SIDE; if (b.length !== 2 * n) throw Error("unreadable"); const v = new Uint16Array(n);
    for (let i = 0; i < n; i++) v[i] = b[i] | b[n + i] << 8; for (let i = 0; i < n; i++) if (i % SIDE) v[i] += v[i - 1]; for (let i = SIDE; i < n; i++) v[i] += v[i - SIDE]; return v;
  }
  const depthIn = (v, x, y) => v[((Math.floor(y) & 255) + 1) * SIDE + (Math.floor(x) & 255) + 1] / 100;   // x, y: pixels of the whole world at zoom 7
  // Elsewhere: the snow depth of the weather model at some places
  const depthsAt = list => "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: list.map(p => p.lat.toFixed(4)).join(), longitude: list.map(p => p.lon.toFixed(4)).join(), hourly: "snow_depth", forecast_days: 16, timeformat: "unixtime" });
  const modelDepth = (a, now) => { const i = a.hourly.time.findLastIndex(t => t * 1000 <= now), v = a.hourly.snow_depth[Math.max(0, i)]; return v === null || v === undefined ? null : v * 39.37 };
  /** New snow of each hour of a place's forecast, in inches. stake: Snow Stake's totals there, [[time, inches since the first time], …] in order of time: they say how much falls between two times, the place's own forecast when. before: what fell ahead of its first hour */
  function matched(hours, stake) {
    const each = hours.map(h => h.snow / 2.54); let before = 0; if (!stake || stake.length < 2) return { each, before };
    for (let k = 1; k < stake.length; k++) {
      const [a, low] = stake[k - 1], [b, high] = stake[k], fall = Math.max(0, high - low), first = hours[0].t - HOUR, early = Math.min(1, Math.max(0, (first - a) / (b - a))), at = hours.flatMap((h, i) => h.t > a && h.t <= b ? [i] : []); before += fall * early;
      const own = at.reduce((s, i) => s + each[i], 0); for (const i of at) each[i] = fall * (1 - early) * (own > .05 ? each[i] / own : 1 / at.length);
    }
    return { each, before };
  }
  /** New snow on the ground at each hour, in inches: it melts by about 0.3 in a day for each degree above 34 °F. The snow that is there now is left as it is */
  function piles(hours, stake) { const { each, before } = matched(hours, stake); let on = before; return hours.map((h, i) => on = Math.max(0, on + each[i] - Math.max(0, h.temp - 34) * .3 / 24)) }
  /** The snow on the ground at each hour of a place's forecast, in inches: an estimate. deep: what lies there now; stake: see matched; warmer: °F that the place is warmer than its forecast.
   *  Old and new snow each settle toward 300 kg/m³, or 500 while they thaw, as in the snow model FSM (Essery, 2015). Melt: 2.4 mm of water a day for each °C above freezing in December, 6 in June, and more with rain; new snow goes first */
  function pack(hours, stake, deep, warmer = 0) {
    const { each, before } = matched(hours, stake), M = .0254, year = t => (t / 864e5 + 10.5) % 365.25 / 365.25, fall = c => 67.9 + 51.3 * Math.exp(Math.min(c, 1) / 2.6), cold = h => (h.temp + warmer - 32) / 1.8;   // year: from the shortest day on; fall: how dense snow falls
    const since = (year(hours[0].t) + .14) % 1, spring = since > .84 ? 0 : Math.min(1, since / .5), old = { w: 0, p: 250 + 200 * spring }, fresh = { w: 0, p: fall(cold(hours[0])) }, add = (inches, c) => { if (!(inches > 0)) return; const v = fresh.w / fresh.p + inches * M; fresh.w += inches * M * fall(c); fresh.p = fresh.w / v };
    old.w = deep * M * old.p; add(before, cold(hours[0]));
    return hours.map((h, i) => {
      const c = cold(h); add(each[i], c); let melt = Math.max(0, c) * ((4.2 - 1.8 * Math.cos(2 * Math.PI * year(h.t))) / 24 + .0125 * rainOf(h));
      for (const s of [fresh, old]) { const gone = Math.min(s.w, melt); s.w -= gone; melt -= gone; const most = c > 0 ? 500 : 300; if (s.p < most) s.p = most - (most - s.p) * Math.exp(-1 / 200) }
      return (fresh.w / fresh.p + old.w / old.p) / M;
    });
  }
  /** The steep slopes that can matter: with 8 in or more on them, or on the route here. An unknown depth counts */
  const loaded = (f, more = 0) => { const here = f.snow ?? null, enough = v => v + more >= NEED; return here !== null && enough(here) ? f.steep : f.steep.filter(s => s.snow === undefined || s.snow === null || enough(s.snow)) };

  // ---- The terrain at each sample. get(x, y): height at a whole cell of the terrain data, or null; spots: the samples in cells; cell: meters in one there
  const DIRS = Array.from({ length: 16 }, (_, i) => [Math.sin(i * 22.5 * RAD), -Math.cos(i * 22.5 * RAD)]);
  const STEEP = Math.tan(30 * RAD), CLIFF = Math.tan(62 * RAD), FAR = 250;
  function slope(get, x, y, cell) { const a = get(x - 1, y), b = get(x + 1, y), c = get(x, y - 1), d = get(x, y + 1); if (a === null || b === null || c === null || d === null) return null; const ex = (b - a) / 2 / cell, ey = (d - c) / 2 / cell; return { tan: Math.hypot(ex, ey), faces: (Math.atan2(-ex, ey) / RAD + 360) % 360 } }
  function ground(get, sx, sy, cell, wooded = () => false, snow = () => null) {   // snow(x, y): its depth there in inches, or null
    const x = Math.round(sx), y = Math.round(sy), h = get(x, y); if (h === null) return null; const steep = new Map(), note = (faces, z, px, py, on = false) => { const deep = snow(px, py); const aspect = Math.round(faces / 45) % 8, k = aspect + "/" + Math.round(z / 60); const had = steep.get(k); if (!had) steep.set(k, { aspect, h: z, wooded: wooded(px, py), snow: deep, on }); else { if (had.wooded && !wooded(px, py)) had.wooded = false; if (on) had.on = true; had.snow = had.snow === null || deep === null ? null : Math.max(had.snow, deep) } };
    let on = false; for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const s = slope(get, x + i, y + j, cell); if (s && s.tan >= STEEP && s.tan < CLIFF) { on = true; note(s.faces, get(x + i, y + j), x + i, y + j, true) } }
    const pace = Math.max(cell, 18), around = DIRS.map(() => ({})), near = (v, m) => Math.abs(v - m) <= pace / 2;
    DIRS.forEach(([dx, dy], n) => {   // how the ground lies around it. Slopes that could run down to here from farther up: see runout.js
      for (let d = pace; d <= FAR + pace / 2; d += pace) {
        const cx = Math.round(x + dx * d / cell), cy = Math.round(y + dy * d / cell), z = get(cx, cy); if (z === null) break; if (near(d, 250)) around[n].wide ??= z - h; if (near(d, 130)) around[n].close ??= z - h;
      }
    });
    let ridge = false, canyon = false; for (let n = 0; n < 8; n++) { const a = around[n], b = around[n + 8]; if (a.wide <= -45 && b.wide <= -45) ridge = true; if (a.close >= 45 && b.close >= 45) canyon = true }
    return { steep: [...steep.values()], on, ridge, canyon, snow: snow(x, y) };
  }

  // ---- Periods of hazard. facts per sample: { steep, on, ridge, canyon, open: share without trees or null, water: at a stream, zone: number of the avalanche zone or -1 }
// Each kind: its name, color, and sign in a box of 16 (drawn as a line where it says so), with a white part
  const KINDS = {
    avalanche: ["Avalanche", "#ff5d52", "M6 1 13.6 14.6H-.4z", "", "M6.8 2.4 8.6 5.6 14 11.6H9L7.2 7.2zM7.3 11.5a2.3 2.3 0 1 1 4.6 0 2.3 2.3 0 1 1-4.6 0zM10.3 10.4a2.1 2.1 0 1 1 4.2 0 2.1 2.1 0 1 1-4.2 0zM12.0 12.5a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0zM9.7 13a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0z"],
    possible: ["Avalanches could reach", "#ffc414", "M6 1 13.6 14.6H-.4z", "", "M6.8 2.4 8.6 5.6 14 11.6H9L7.2 7.2zM7.3 11.5a2.3 2.3 0 1 1 4.6 0 2.3 2.3 0 1 1-4.6 0zM10.3 10.4a2.1 2.1 0 1 1 4.2 0 2.1 2.1 0 1 1-4.2 0zM12.0 12.5a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0zM9.7 13a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0z"],   // in yellow: in reach, but not of what the forecast warns of
    storm: ["Lightning", "#ff4fd8", "M9.8 1 3 9h4l-1.4 6L13 6.6H8.6z"],
    blizzard: ["Blizzard", "#cfe8ff", "M8 1.5v13M2.4 4.75l11.2 6.5M13.6 4.75 2.4 11.25", "line"],
    blow: ["Blowing snow", "#7fc4ff", "M1 5.5h8.2a2.2 2.2 0 1 0-2.1-2.9M1 9h11.6a2.2 2.2 0 1 1-2.1 2.9M1 12.5h5.5", "line"],
    flood: ["Flood", "#4a90ff", "M1.5 6q1.6-2.4 3.25 0t3.25 0 3.25 0 3.25 0M1.5 11q1.6-2.4 3.25 0t3.25 0 3.25 0 3.25 0", "line"],
    crossing: ["Stream crossing", "#35d6d0", "M8 .8v3.4M8 11.8v3.4M1.5 6.6q1.6-2.2 3.25 0t3.25 0 3.25 0 3.25 0M1.5 10.2q1.6-2.2 3.25 0t3.25 0 3.25 0 3.25 0", "line"],
    perhaps: ["Large stream off trail, flow not confirmed", "#a9b8b1", "M8 .8v3.4M8 11.8v3.4M1.5 6.6q1.6-2.2 3.25 0t3.25 0 3.25 0 3.25 0M1.5 10.2q1.6-2.2 3.25 0t3.25 0 3.25 0 3.25 0", "line"],   // the stream crossing sign in gray
    heat: ["Excessive heat", "#ff9d3b", "M5 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3.05 3.05l1.1 1.1M11.85 11.85l1.1 1.1M3.05 12.95l1.1-1.1M11.85 4.15l1.1-1.1", "line"],
    cold: ["Excessive cold", "#a996ff", "M6.4 9.4V3.2a1.6 1.6 0 0 1 3.2 0v6.2a3 3 0 1 1-3.2 0zM8 8.5v3.4", "line"],
    air: ["Unhealthy air", "#d99a62", "M4.6 8.6a2.7 2.7 0 0 1 .2-5.3 3.5 3.5 0 0 1 6.6.8 2.3 2.3 0 0 1 0 4.5zM2.5 11.6h8.5M5.5 14.4H14", "line"],
    unknown: ["Avalanche terrain, no forecast", "#a9b8b1", "M6 1 13.6 14.6H-.4z", "", "M6.8 2.4 8.6 5.6 14 11.6H9L7.2 7.2zM7.3 11.5a2.3 2.3 0 1 1 4.6 0 2.3 2.3 0 1 1-4.6 0zM10.3 10.4a2.1 2.1 0 1 1 4.2 0 2.1 2.1 0 1 1-4.2 0zM12.0 12.5a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0zM9.7 13a1.9 1.9 0 1 1 3.8 0 1.9 1.9 0 1 1-3.8 0z"],   // the avalanche sign in gray
  };
  // What the air feels like in °F, by the National Weather Service's wind chill and heat index (in the shade). wind in knots, humid in %
  function feels(temp, wind, humid) {
    const T = temp, mph = (wind ?? 0) * 1.15078, R = humid; if (T <= 50) return mph < 3 ? T : Math.min(T, 35.74 + .6215 * T - 35.75 * mph ** .16 + .4275 * T * mph ** .16); if (T < 80 || R === null || R === undefined) return T;
    const plain = (T + 61 + (T - 68) * 1.2 + R * .094) / 2; if ((plain + T) / 2 < 80) return plain; let h = -42.379 + 2.04901523 * T + 10.14333127 * R - .22475541 * T * R - .00683783 * T * T - .05481717 * R * R + .00122874 * T * T * R + .00085282 * T * R * R - .00000199 * T * T * R * R;
    if (R < 13 && T <= 112) h -= (13 - R) / 4 * Math.sqrt((17 - Math.abs(T - 95)) / 17); else if (R > 85 && T <= 87) h += (R - 85) / 10 * (87 - T) / 5; return h;
  }
  const HEAT = [95, 105], COLD = [-18, -35];   // cold: about where frostbite takes 30 and 10 minutes. Heat: under the advisories' usual 100 and 110, as the sun and the effort add to it
  const exposed = f => f && (f.ridge || f.open !== null && f.open >= .85);
  const rainOf = h => h.kind === 2 ? 0 : Math.max(0, h.water - Math.min(h.water, h.snow / .7));
  // snowy(t): whether it is the season, for places where the snow depth is not known
  /** all: the forecast's places along the route (trip.weather); bulletins: one per zone. Gives [{ kind, level, from, to, a, b: first and last sample, why: Set, day }] in order of time */
  function periods(list, plan, all, facts, bulletins, snowy, weather, stake = () => null, winds = null) {   // stake(d): see matched. winds: drift.place of each of the forecast's places, or null
    const moments = []; list.forEach((s, i) => { moments.push([i, plan.arrive[i]]); for (let t = plan.arrive[i] + 15 * 60e3; t < plan.leave[i]; t += 15 * 60e3) moments.push([i, t]); if (plan.leave[i] > plan.arrive[i]) moments.push([i, plan.leave[i]]) });
    const heaps = new Map(), fresh = (d, t) => { const p = place(d); if (!heaps.has(p)) heaps.set(p, piles(p.hours, stake(p.d))); const h = heaps.get(p); return h[Math.max(0, Math.min(h.length - 1, Math.floor((t - p.hours[0].t) / HOUR)))] }, place = d => { let best = all[0]; for (const p of all) if (Math.abs(p.d - d) < Math.abs(best.d - d)) best = p; return best }, kept = new Map();
    const rain = (d, t) => { const p = place(d), n = Math.round((Math.ceil(t / HOUR) * HOUR - p.hours[0].t) / HOUR), k = p.d + "/" + n; if (!kept.has(k)) { let most = 0, sum = 0; for (let j = 0; j < 6; j++) { const h = p.hours[n - j]; if (!h) continue; const r = rainOf(h); sum += r; if (j < 3) most = Math.max(most, r) } kept.set(k, { most, sum }) } return kept.get(k) };
    const open = new Map(), out = [], put = (kind, level, i, t, whys, more) => {
      const other = open.get({ avalanche: "possible", possible: "avalanche" }[kind]); let p = open.get(kind), before = 0; if (other && (!p || other.to > p.to)) { if (list[i].d - list[other.b].d <= 300) before = list[i].d - list[other.b].d; p = null }   // red and yellow take turns, without a gap
      if (p && (t - p.to > 12 * 60e3 && list[i].d - list[p.b].d > 300 || p.day !== more?.day || p.sure !== more?.sure)) p = null; let meters = before; if (p && kind === "avalanche" && p.level !== level) { p.to = t; meters = list[i].d - list[p.b].d; p = null }   // another danger level: a stretch of its own, from where the last one ends
      if (!p) { p = { kind, level, from: t, to: t, a: i, b: i, why: new Set(), meters, ...more }; open.set(kind, p); out.push(p) }
      p.level = Math.max(p.level, level); p.to = t; p.meters += i === p.b ? 0 : list[i].d - list[p.b].d; p.b = i; whys.forEach(w => p.why.add(w));
    };
    const windy = new Map(), blown = (d, t) => { if (!winds) return false; const p = place(d), k = p.d + "/" + Math.floor(t / HOUR); if (!windy.has(k)) windy.set(k, drift.loaded(winds[all.indexOf(p)], t)); return windy.get(k) };
    for (const [i, t] of moments) {
      const f = facts[i]; if (!f) continue;
      const steep = f.steep.length ? loaded(f, fresh(list[i].d, t)) : [];
      if (steep.length) { const where = steep.some(s => s.on ?? f.on) ? "on a steep slope" : "below steep slopes", sure = steep.some(s => (s.snow ?? f.snow ?? null) !== null), b = f.zone < 0 ? null : bulletins[f.zone], m = meets(b, steep, t); if (m === null) { if (sure || snowy(t)) put("unknown", 0, i, t, [where]) } else if (m.level) put("avalanche", m.level, i, t, [where], { day: m.day, whole: !b.detail, names: m.names, by: b.by, link: b.link }); else if (sure || snowy(t)) { put("possible", 0, i, t, [where]); const p = open.get("possible"), s = Math.min(...steep.map(q => q.size ?? 1)); p.size = Math.min(p.size ?? 5, s) }
        const p = ["avalanche", "possible", "unknown"].map(k => open.get(k)).find(p => p && p.to === t && p.b === i); if (p) { p.moments = (p.moments ?? 0) + 1; p.blown = (p.blown ?? 0) + (steep.some(s => !s.wooded) && blown(list[i].d, t)) } }   // blown: the wind may have carried snow there. No part of the danger level
      const w = weather(all, list[i].d, t); if (!w) continue; const like = w.temp === null ? 60 : feels(w.temp, w.wind, w.humid), hot = like >= HEAT[1] ? 2 : like >= HEAT[0] ? 1 : 0, icy = like <= COLD[1] ? 2 : like <= COLD[0] ? 1 : 0;
      if (hot || icy) { put(hot ? "heat" : "cold", hot || icy, i, t, []); const p = open.get(hot ? "heat" : "cold"); p.peak = hot ? Math.max(p.peak ?? like, like) : Math.min(p.peak ?? like, like) }
      if (Math.round(w.aqi) >= air.BAD[0]) { put("air", w.aqi >= air.BAD[1] - .5 ? 2 : 1, i, t, []); const p = open.get("air"); p.aqi = Math.max(p.aqi ?? 0, Math.round(w.aqi)) }
      const bare = exposed(f), where = f.ridge ? "on a ridge or summit" : "in open terrain";
      if (bare && (w.storm >= 15 || w.code >= 95)) put("storm", w.storm >= 40 ? 2 : 1, i, t, [where]);
      if (bare && w.gust >= 25 && w.snow >= .5) put("blizzard", w.gust >= 35 && w.snow >= 1 ? 2 : 1, i, t, [where]);
      else if (winds && (f.ridge || f.open === null || f.open >= .5)) { const b = drift.at(winds[all.indexOf(place(list[i].d))], t, f.ridge); if (b && (b.sure || bare)) { put("blow", drift.low(b) ? 2 : 1, i, t, bare ? [where] : [], { sure: b.sure }) } }   // not among trees; an estimate only where it is open
      if (f.water || f.canyon) { const r = rain(list[i].d, t), level = r.most >= 20 || r.sum >= 50 ? 2 : r.most >= 7.5 || r.sum >= 25 || f.canyon && (r.most >= 4 || r.sum >= 12 || w.storm >= 30) ? 1 : 0; if (level) put("flood", level, i, t, [f.canyon ? "in a narrow valley" : "at a stream"]) }
    }
    return out.sort((a, b) => a.from - b.from);
  }
  return { ASPECTS, BANDS, DANGER, KINDS, ZONES, product, centerOf, zones, zoneAt, levelAt, isLater, laterAt, plain, edges, bulletin, dayOf, meets, VALUES, matched, charted, readDepth, depthIn, depthsAt, modelDepth, piles, pack, loaded, slope, ground, periods, exposed, feels };
})();
