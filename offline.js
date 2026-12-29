// What the Android app keeps for use without a connection (android/src/Keep.java downloads and serves it): the saved routes and parts of
// the base map. Much of it is the same as in Snow Stake. The window for it is in kept.js. Works in the page and in Node
globalThis.offline = (() => {
  const HOME = "https://highroutewx.github.io/", CDN = "https://cdn.jsdelivr.net/npm/";
  const SHELL = ["index.html", "load.js", "offline.js", "weather.js", "gauges.js", "air.js", "forecast.js", "backup.js", "unpack.js", "fronts.js", "drift.js", "hazard.js", "runout.js", "reaches.js", "water.js", "sun.js", "zone.js", "slope.js", "page.js", "base.js", "ahead.js", "avalanche.js", "detail.js", "find.js", "trails.js", "trip.js", "planner.js", "sync.js", "syncing.js", "kept.js", "features.js", "leaflet/leaflet.js", "leaflet/leaflet.css", "borders.json", "rivers.json", "icon.svg"];
  const FONT = CDN + "@fontsource-variable/figtree@5.2.10/files/figtree-latin-wght-normal.woff2";

  const PHOTOS = Array.from({ length: 8 }, (_, i) => `load-${i + 1}.webp`);   // of the loading screen (load.js), downloaded once: a photo that changes needs another name

  // ---- The app, and whether it has a connection. Asked again at most every 2 seconds
  const app = globalThis.HighRouteApp?.kept ? globalThis.HighRouteApp : null; let read = 0, last = null;
  const state = again => { if (app && (again || Date.now() - read > 2000)) { read = Date.now(); try { last = JSON.parse(app.kept()) } catch { last = null } } return last };
  const off = () => state()?.online === false;
  const from = new Map();   // when a kept answer was downloaded, by its address
  const heard = r => { const t = +r.headers.get("x-kept"); if (t) from.set(r.url, t); else from.delete(r.url); return r };

  // Points in a region, so many degrees apart, and along its border. rings: as in regions.json, steps of 0.0001 degrees
  function points(rings, step = .15) {
    const out = [], lines = rings.map(r => { let x = 0, y = 0; const l = []; for (let i = 0; i < r.length; i += 2) l.push([(x += r[i]) / 1e4, (y += r[i + 1]) / 1e4]); return l });
    for (const l of lines) l.forEach(([x, y], i) => {
      const [p, q] = l[(i + 1) % l.length], n = Math.ceil(Math.max(Math.abs(p - x), Math.abs(q - y)) / step) || 1;
      for (let k = 0; k < n; k++) out.push([y + (q - y) * k / n, x + (p - x) * k / n]);
    });
    const ys = lines.flat().map(p => p[1]), low = Math.min(...ys), high = Math.max(...ys);
    for (let y = Math.ceil(low / step) * step; y <= high; y += step) {
      const cuts = [];
      for (const l of lines) l.forEach(([x, a], i) => { const [p, b] = l[(i + 1) % l.length]; if (a > y !== b > y) cuts.push(x + (y - a) / (b - a) * (p - x)) });
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.ceil(cuts[i] / step) * step; x <= cuts[i + 1]; x += step) out.push([y, x]);
    }
    return out;
  }
  // The map squares of a zoom that points are in
  function sheets(list, z) {
    const n = 2 ** z, out = new Set();
    for (const [lat, lon] of list) out.add(`${Math.floor((lon + 180) / 360 * n)}/${Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)}`);
    return out;
  }

  // Points all over the part of the world the maps cover, for the far view
  const grid = () => { const out = []; for (let y = 24; y <= 72; y += 2) for (let x = -179; x <= -52; x += 3) out.push([y, x]); return out };


  // ---- The base map, from OpenFreeMap and the Terrain Tiles on AWS. Each set is one download that the reader starts, within
  // OpenFreeMap's limits for apps: at most 3,000 tiles and 50 MB (https://openfreemap.org/tos/)
  const ROADS = "https://tiles.openfreemap.org/", TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/", MOST = 3000;
  const roads = (version, list) => list.map(s => `${ROADS}planet/${version}/${s}.pbf`), heights = list => list.map(s => `${TERRAIN}${s}.png`);
  const deep = (list, from, to) => { const out = []; for (let z = from; z <= to; z++) out.push(...[...sheets(list, z)].map(s => z + "/" + s)); return out };
  // The deepest zoom at which all the tiles of an area stay within a number
  function fit(list, from, to, most) { let got = []; for (let z = from; z <= to; z++) { const next = got.concat(deep(list, z, z)); if (next.length > most) break; got = next } return got }
  // Everything around a spot, so many km each way
  const around = (list, km) => list.flatMap(([lat, lon]) => { const out = [], y = km / 111, x = y / Math.cos(lat * Math.PI / 180); for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) out.push([lat + y * j / 4, lon + x * i / 4]); return out });
  // The far view, which all the others need. version: of OpenFreeMap's tiles, from its /planet; library: what draws the map
  const far = (version, library) => [{ name: "map-base", version, most: 50e6, files: [ROADS + "planet", ...library, ...["Regular", "Bold", "Italic"].flatMap(f => ["0-255", "256-511", "8192-8447"].map(r => `${ROADS}fonts/Noto%20Sans%20${f}/${r}.pbf`)),
    ...roads(version, deep(grid(), 0, 4)), ...heights(deep(grid(), 0, 4))] }];
  function region(id, version, rings) {
    const area = points(rings, .06); id = id.toLowerCase();
    return [{ name: "map-roads-" + id, version, most: 50e6, files: roads(version, fit(area, 5, 11, MOST)) }, { name: "map-terrain-" + id, version: "1", most: 100e6, files: heights(fit(area, 5, 10, 1000)) }];
  }
  // With the eight squares around each: contour lines are worked out from them too
  const wider = list => [...new Set(list.flatMap(s => { const [z, x, y] = s.split("/").map(Number), n = 2 ** z; return [-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => [z, x + a, y + b])).filter(([, a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(t => t.join("/")) }))];
  // Around a route, with trails: closer to it in more detail. list: its places [lat, lon], close together
  function strip(id, version, list) {
    const first = (most, tries) => { let l; for (const t of tries) if ((l = [...new Set(t.flatMap(([a, b, km]) => deep(around(list, km), a, b)))]).length <= most) return l; return l.slice(0, most) };
    const near = first(MOST, [2.5, 1.5, .8].map(km => [[5, 10, 20], [11, 12, 6], [13, 14, km]])), high = [[12, 3], [12, 1], [11, 4], [10, 4]].map(([z, km]) => wider(deep(around(list, km), 5, z))).find((l, i) => l.length <= 1000 || i === 3).slice(0, 1000);
    return [{ name: "map-roads-r-" + id, version, most: 50e6, files: roads(version, near) }, { name: "map-terrain-r-" + id, version: "1", most: 200e6, files: heights(high) }];
  }
  // One place for every so many km of a route
  function thin(list, km = 1) { const out = []; let d = -Infinity; for (const s of list) if (s.d - d >= km * 1000) { out.push([s.lat, s.lon]); d = s.d } const e = list.at(-1); out.push([e.lat, e.lon]); return out }
  // Megabytes, roughly: from samples in Colorado and Vermont, December 2026
  const weigh = sets => sets.reduce((t, s) => t + Math.min(s.files.length * (s.name === "map-base" ? 150e3 : s.name.includes("terrain") ? s.name.includes("-r-") ? 130e3 : 65e3 : s.name.includes("-r-") ? 12e3 : 35e3), s.most), 0) / 1e6;

  // ---- Forecasts for spots that are not on a route
  const RAD = Math.PI / 180, apart = (a, b) => Math.hypot((b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * RAD), b[0] - a[0]) * RAD * 6371;   // km
  // Places all around a route's line, up to 20 km from it: as close together as 36 places allow, for the service's sake. Always the same ones for the same line
  function area(line, most = 36) {
    const some = line.filter((_, i) => i % Math.ceil(line.length / 300) === 0 || i === line.length - 1), ys = some.map(p => p[0]), xs = some.map(p => p[1]);
    for (let far = 20, step = 6; ; step < 12 ? step *= 1.1 : far > 6 ? far *= .8 : step *= 1.1) {
      const dy = step / 111.2, dx = dy / Math.cos((Math.min(...ys) + Math.max(...ys)) / 2 * RAD), my = far / 111.2, mx = my * dx / dy, out = [];
      for (let j = Math.ceil((Math.min(...ys) - my) / dy); j * dy <= Math.max(...ys) + my && out.length <= most; j++) for (let i = Math.ceil((Math.min(...xs) - mx) / dx); i * dx <= Math.max(...xs) + mx; i++) { const p = [j * dy, i * dx]; if (some.some(q => apart(p, q) <= far)) out.push(p) }
      if (out.length <= most) return out.map(([lat, lon]) => ({ lat, lon, h: null }));
    }
  }
  const areaOf = line => forecast.along(area(line), 3, 10);
  const keyOf = (lat, lon) => [lat, lon].map(v => String(Math.round(v * 1e4)).replace("-", "m")).join("-");   // names a saved spot's set
  // The places of kept forecasts nearest to a spot: { url, i: which of its places, km }. None past 12 km, where the weather is another
  function nearest(urls, lat, lon, most = 3) {
    const all = urls.flatMap(url => { const q = new URL(url).searchParams, [a, b] = ["latitude", "longitude"].map(k => (q.get(k) ?? "").split(",").map(Number)); return a.map((v, i) => ({ url, i, km: apart([lat, lon], [v, b[i]]) })) }).filter(p => p.km <= 12).sort((a, b) => a.km - b.km);
    return all.filter(p => p.km <= all[0].km * 2.5 + 1).slice(0, most);
  }
  // One forecast from some near ones, the nearest counting most, in the form of the service's answer. near: [{ km, a: its answer }]. height: of the spot in meters, or null
  const COLD = { 51: 71, 53: 71, 55: 73, 61: 71, 63: 73, 65: 75, 80: 85, 81: 85, 82: 86 }, WARM = { 71: 61, 73: 63, 75: 65, 77: 61, 85: 80, 86: 82 };
  function blend(near, height) {
    const all = near.map(({ km, a }) => ({ a, w: 1 / (km + .3) ** 2, at: new Map(a.hourly.time.map((t, i) => [t, i])) })), pick = ({ a: { hourly: H }, at }, k, t) => { const i = at.get(t); return H[k + "_ncep_nbm_conus"]?.[i] ?? H[k + "_best_match"]?.[i] ?? H[k]?.[i] ?? null };
    const first = all[0], keys = [...new Set(Object.keys(first.a.hourly).map(k => k.replace(/_(ncep_nbm_conus|best_match)$/, "")))].filter(k => k !== "time"), time = first.a.hourly.time, hourly = { time };
    for (const k of keys) hourly[k] = time.map(t => {
      if (k === "weather_code" || k === "wind_direction_10m") return pick(first, k, t); let sum = 0, w = 0;
      for (const s of all) { const v = pick(s, k, t); if (v === null) continue; sum += s.w * (v + (k === "temperature_2m" && height !== null && Number.isFinite(s.a.elevation) ? (s.a.elevation - height) * .0117 : 0)); w += s.w }   // 6.5 °C for each km of height
      return w ? sum / w : null;
    });
    hourly.temperature_2m?.forEach((f, i) => { const c = hourly.weather_code?.[i]; if (f === null) return; if (f >= 38) { if (hourly.snowfall) hourly.snowfall[i] = 0; if (WARM[c]) hourly.weather_code[i] = WARM[c] } else if (f <= 30 && COLD[c]) hourly.weather_code[i] = COLD[c] });
    return { elevation: height ?? first.a.elevation ?? null, hourly };
  }

  // What the app downloads by itself: the page, and for each route its forecast, avalanche forecasts and warnings, every few hours, and so for each spot. The forecasts around the routes come last and
  // less often. routes: { id: { live: [addresses], still: [addresses that never change], line: [[lat, lon]] } }, spots: { key: { live } }
  const plan = (routes, wifi, spots = {}) => ({ sets: [{ name: "page", wifi: false, hours: 12, whole: true, files: [...SHELL.map(f => HOME + f), FONT], still: PHOTOS.map(f => HOME + f) }, ...Object.entries(routes).map(([id, r]) => ({ name: "trip-" + id, wifi, hours: 5, files: r.live, still: r.still })), ...Object.entries(spots).map(([k, s]) => ({ name: "spot-" + k, wifi, hours: 5, files: s.live })), ...Object.entries(routes).filter(([, r]) => r.line?.length).map(([id, r]) => ({ name: "near-" + id, wifi, hours: 11, files: [areaOf(r.line)] }))] });
  return { app, state, off, from, heard, plan, area, areaOf, keyOf, nearest, blend, far, region, strip, thin, weigh, points, sheets, SHELL, PHOTOS, HOME, TERRAIN };
})();
