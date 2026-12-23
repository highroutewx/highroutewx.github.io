// Snow sites and stream gauges: what the services are asked and how their answers are read. Drawn in page.js
(root => {
  "use strict";
  const HOUR = 36e5, FT = 3.28084, CFS = 35.3147, real = v => (v = v === null || v === "" ? NaN : +v, Number.isFinite(v) && v > -900 ? v : null);
  const tidy = s => { const t = (s ?? "").replace(/\s+/g, " ").trim(); return /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s/(-])[a-z]/g, c => c.toUpperCase()) };

  // ---- Snow: Snow Stake's hourly file has every site; the last week of one comes from the USDA itself
  const SNOW = ["https://raw.githubusercontent.com/snowstake/snowstake.github.io/status/gauges.json", "https://snowstake.github.io/ski/data/gauges.json"];
  const MORE = "https://raw.githubusercontent.com/snowstake/snowstake.github.io/status/stations.json";   // the stations of other networks, by Snow Stake's stations.py
  const readMore = (list, now = Date.now()) => (Array.isArray(list) ? list : []).filter(s => now - s[5] * 1000 < 48 * HOUR && real(s[4]) !== null).map(([name, lat, lon, ft, inches, at, from, net]) => ({ name, lat, lon, ft, inches, time: at * 1000, from, ...(net ? { net } : {}) }));
  // Whose station it is: by its network where the file or the USDA tells, else by the list it comes from
  const NETWORKS = { SNTL: "SNOTEL (USDA)", SNTLT: "SNOLITE (USDA)", MSNT: "Canadian station, through the USDA", usda: "USDA (SNOTEL or similar)", bc: "British Columbia's snow stations", cdec: "California's snow sensors", cocorahs: "CoCoRaHS volunteer", madis: "Automatic station, through NOAA (MADIS)", airport: "Airport or Weather Service station", nws: "National Weather Service list" }, sourceOf = (s, id = "") => NETWORKS[id.split(":")[2]] ?? NETWORKS[s.net] ?? NETWORKS[s.from ?? "usda"] ?? "";
  const USDA = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/", NETS = "*:*:SNTL,*:*:SNTLT,*:*:MSNT";
  const BANDS = [.1, 1, 2, 4, 6, 8, 12, 18, 24, 36, 48, 72, 100, 150], COLORS = ["#bee1fa", "#87c3f0", "#509be1", "#236ec8", "#0f41a0", "#5f2da0", "#912daf", "#c32da0", "#e13c6e", "#fa8246", "#ffbe3c", "#fff28c", "#cde878", "#78cd82"];   // as on the snow depth map
  const depthColor = inches => { const i = BANDS.findLastIndex(b => inches >= b); return i < 0 ? "#c9d1cd" : COLORS[i] };
  const readSnow = (list, now = Date.now()) => (list ?? []).filter(s => now - Date.parse(s.time) < 48 * HOUR && real(s.inches) !== null).map(s => ({ name: s.name, lat: s.lat, lon: s.lon, ft: s.ft, inches: s.inches, time: Date.parse(s.time), ...(s.net ? { net: s.net } : {}) }));
  const siteUrl = name => `${USDA}stations?stationTriplets=${NETS}&activeOnly=true&stationNames=${encodeURIComponent(name)}`;
  const readSite = (list, at) => { const off = s => Math.hypot(s.latitude - at.lat, s.longitude - at.lon), s = [...list].sort((a, b) => off(a) - off(b))[0]; return s && off(s) < .05 ? { id: s.stationTriplet, zone: s.dataTimeZone ?? -8 } : null };
  const weekUrl = id => `${USDA}data?stationTriplets=${id}&elements=SNWD,WTEQ,TOBS&duration=HOURLY&beginDate=-168&endDate=0`;
  // Hourly depth, water in the snow and temperature. Depths far from the ones around them are faults of the sensor
  function readWeek(answer, zone) {
    const of = code => (answer[0]?.data.find(d => d.stationElement.elementCode === code)?.values ?? []).map(v => [Date.parse(v.date.replace(" ", "T") + "Z") - zone * HOUR, real(v.value)]).filter(([, v]) => v !== null);
    const raw = of("SNWD").filter(([, v]) => v >= 0 && v <= 400), depth = raw.filter(([, v], i) => { const near = raw.slice(Math.max(0, i - 3), i + 4).map(p => p[1]).sort((a, b) => a - b); return Math.abs(v - near[near.length >> 1]) <= 6 });
    return { depth, water: of("WTEQ").at(-1)?.[1] ?? null, temp: of("TOBS").at(-1)?.[1] ?? null };
  }

  // ---- Streams: NOAA's gauges in the US, Water Survey of Canada's beyond, asked for in squares of 4 and 2 degrees. The US list is
  // NOAA's map service, as the list beside the graphs (api.water.noaa.gov) takes only 10 requests in 5 minutes
  const LIST = "https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query?where=1%3D1&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=gaugelid,status,location,waterbody,obstime,action,flood,moderate,major,units,observed,secvalue,secunit&f=geojson", NOAA = "https://api.water.noaa.gov/nwps/v1/gauges", ECCC = "https://api.weather.gc.ca/collections/hydrometric-realtime/items?f=json", iso = t => new Date(t).toISOString().slice(0, 19) + "Z";
  const FLOOD = [["action", "Near flood", "#f2d94e"], ["minor", "Minor flood", "#ff9d2e"], ["moderate", "Moderate flood", "#ff4d5e"], ["major", "Major flood", "#c77dff"]];
  function squares([west, south, east, north]) {
    const out = [], each = (land, size, fits) => { for (let x = Math.floor(west / size) * size; x < east; x += size) for (let y = Math.floor(south / size) * size; y < north; y += size) if (x >= -180 && x < -52 && y >= 16 && y < 84 && fits(x, y)) out.push(`${land} ${x} ${y}`) };
    each("US", 4, (x, y) => y < 50 || x < -129); each("CA", 2, (x, y) => y >= 40 && x >= -142); return out;
  }
  // rivers.json: the gauges by the size of their river, the largest first (tests/rivers.py). Each size appears from a zoom on, and the rest, on small streams or of unknown size, last
  const FROM = [0, 6, 7, 8, 9], REST = 10, SQUARES = 7;
  const readSizes = a => { const of = new Map(); for (const land of ["US", "CA"]) a[land].forEach((ids, k) => { for (const id of ids.split(" ")) if (id) of.set(id, k) }); return of };
  const fromZoom = (sizes, id) => FROM[sizes.get(id)] ?? REST;
  // What to ask for: everything in some squares, or zoomed out only the large rivers' gauges, by name
  function asked(box, zoom, sizes) {
    if (zoom >= SQUARES || !sizes) return squares(box); const out = [];
    for (const [land, fits, most] of [["US", id => id.length === 5, 150], ["CA", id => id.length !== 5, 100]]) FROM.forEach((z, k) => { if (z > zoom) return; const ids = [...sizes].filter(([id, n]) => n === k && fits(id)).map(([id]) => id); for (let i = 0; i < ids.length; i += most) out.push(`${land}: ${ids.slice(i, i + most).join()}`) });
    return out;
  }
  function squareUrl(id, now = Date.now()) {
    const named = /^(US|CA): (.+)$/.exec(id); if (named) return named[1] === "US" ? LIST.replace("where=1%3D1&geometryType=esriGeometryEnvelope&inSR=4326", `where=gaugelid%20IN%20(${named[2].split(",").map(i => `%27${i}%27`).join()})`) : `${ECCC}&STATION_NUMBER=${named[2].replaceAll(",", "%7C")}&datetime=${iso(now - 3 * HOUR)}/..&properties=STATION_NUMBER,STATION_NAME,DATETIME,LEVEL,DISCHARGE&limit=10000`;
    const [land, x, y] = id.split(" "), size = land === "US" ? 4 : 2, box = `${x},${y},${+x + size},${+y + size}`;
    return land === "US" ? `${LIST}&geometry=${box}` : `${ECCC}&bbox=${box}&datetime=${iso(now - 3 * HOUR)}/..&properties=STATION_NUMBER,STATION_NAME,DATETIME,LEVEL,DISCHARGE&limit=10000`;
  }
  // Heights in feet, flow in cubic feet a second
  const both = (q, a, b) => { const o = { level: null, flow: null }; for (const [v, unit] of [[q.primary, a], [q.secondary, b]]) { const n = real(v); if (n === null) continue; if (unit === "ft") o.level = n; else if (unit === "kcfs") o.flow = n * 1000; else if (unit === "cfs") o.flow = n } return o };
  function readStreams(answer, now = Date.now()) {
    const out = new Map();
    for (const { properties: p, geometry } of answer.features ?? []) {
      if (p.gaugelid) {
        if (!geometry || /INACTIVE|\btide ga/i.test(p.location + p.waterbody) || /out_of_service|obs_not_current/.test(p.status)) continue;
        const time = Date.parse(p.obstime.replace(" ", "T") + "Z"), v = both({ primary: p.observed, secondary: p.secvalue }, p.units, p.secunit); if (!(now - time < 24 * HOUR) || v.level === null && v.flow === null) continue;
        out.set(p.gaugelid, { id: p.gaugelid, land: "US", name: tidy([p.waterbody, p.location].filter((s, i, l) => s && !(i === 0 && l[1]?.startsWith(s))).join(", ").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&")), lat: geometry.coordinates[1], lon: geometry.coordinates[0], time, ...v, flood: FLOOD.some(([k]) => k === p.status) ? p.status : null, stages: p.units === "ft" ? [p.action, p.flood, p.moderate, p.major].map(real) : null });
        continue;
      }
      const time = Date.parse(p.DATETIME), level = real(p.LEVEL), flow = real(p.DISCHARGE); if (!geometry || level === null && flow === null || out.get(p.STATION_NUMBER)?.time >= time) continue;
      out.set(p.STATION_NUMBER, { id: p.STATION_NUMBER, land: "CA", name: tidy(p.STATION_NAME), lat: geometry.coordinates[1], lon: geometry.coordinates[0], time, level: level === null ? null : level * FT, flow: flow === null ? null : flow * CFS, flood: null, stages: [] });
    }
    return [...out.values()];
  }
  const flowUrls = (g, now = Date.now()) => g.land === "US" ? [`${NOAA}/${g.id}/stageflow`, ...(g.stages ? [] : [`${NOAA}/${g.id}`])] : [`${ECCC}&STATION_NUMBER=${g.id}&datetime=${iso(now - 120 * HOUR)}/..&properties=DATETIME,LEVEL,DISCHARGE&skipGeometry=true&limit=5000`];
  const flowPage = g => g.land === "US" ? `https://water.noaa.gov/gauges/${g.id}` : `https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=${g.id}`;
  // The last 5 days and the forecast, as heights where there are any and otherwise as flow, with the flood stages in the same measure
  function readFlow([main, about], stages, now = Date.now()) {
    const series = main.features ? { was: main.features.map(({ properties: p }) => { const level = real(p.LEVEL), flow = real(p.DISCHARGE); return { t: Date.parse(p.DATETIME), level: level === null ? null : level * FT, flow: flow === null ? null : flow * CFS } }), next: [] }
      : Object.fromEntries([["was", main.observed], ["next", main.forecast]].map(([k, q]) => [k, (q?.data ?? []).map(d => ({ t: Date.parse(d.validTime), ...both(d, q.primaryUnits, q.secondaryUnits) }))]));
    const was = series.was.filter(p => p.t > now - 120 * HOUR).sort((a, b) => a.t - b.t), next = series.next.filter(p => p.t > (was.at(-1)?.t ?? now - HOUR)).sort((a, b) => a.t - b.t);
    const has = (l, k) => l.some(p => p[k] !== null), what = has(was, "level") && (has(next, "level") || !has(next, "flow") || !has(was, "flow")) || !has(was, "flow") && has(next, "level") ? "level" : "flow";
    const line = l => l.filter(p => p[what] !== null).map(p => [p.t, p[what]]), lines = FLOOD.map(([k, name, color], i) => ({ name, color, at: what === "level" && stages ? stages[i] ?? null : real(about?.flood?.categories?.[k]?.[what === "level" ? "stage" : "flow"]) })).filter(s => s.at !== null);
    return { what, was: line(was), next: line(next), stages: lines };
  }
  // How much a line rose or fell in its last hours, or null when it does not go back that far
  const change = (line, hours) => { const end = line.at(-1), from = end && line.findLast(([t]) => t <= end[0] - hours * HOUR); return from && end[0] - from[0] < (hours + 6) * HOUR ? end[1] - from[1] : null };
  // rivers.json also has the zero of gauges that count from there (tests/zeros.py): heights and flood stages are given from it. Not where it does not fit the reading, as when a gauge changed how it counts
  function fromZero(s, zero) {
    if (zero === undefined || s.level === null || s.level < zero - 5 || s.level > zero + 150) return s;
    return { ...s, zero, level: s.level - zero, stages: s.stages && s.stages.map(v => v > zero ? v - zero : null) };
  }
  // Lakes behind dams, and some rivers, give the height of the water above the sea and have no zero of their own. high: the lowest flood stage there, to count from
  const above = s => s.zero === undefined && s.level > 100, high = s => above(s) ? s.stages?.find(v => v !== null) ?? null : null, shown = s => s.level === null || above(s) && s.flow !== null ? "flow" : "level";
  const lower = (r, zero) => { const l = line => line.map(([t, v]) => [t, v - zero]); return { ...r, was: l(r.was), next: l(r.next), stages: r.stages.map(q => ({ ...q, at: q.at - zero })).filter(q => q.at > 0) } };
  // Where a graph of the water begins: at 0, so that the flood stages show how high it is. Some gauges give their height above the sea or another far point: from 0, nothing would be seen to change
  const bottom = (what, low, high) => what === "level" && (low > 100 && high - low < high * .25) ? null : Math.min(0, low);
  root.gauges = { fromZero, above, high, shown, lower, readSizes, fromZoom, asked, bottom, SNOW, readSnow, MORE, readMore, sourceOf, depthColor, siteUrl, readSite, weekUrl, readWeek, FLOOD, squares, squareUrl, readStreams, flowUrls, flowPage, readFlow, change };
})(globalThis);
