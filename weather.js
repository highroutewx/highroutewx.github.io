// High Route: reading the weather services. No page parts in here, so that the tests can run it without a browser.
(root => {
  const GEOMET = "https://geo.weather.gc.ca/geomet", NOAA = "https://mapservices.weather.noaa.gov/", LIGHTNING = "https://nowcoast.noaa.gov/geoserver/lightning_detection/ows";
  const RADAR = { type: { layer: "Radar_1km_SfcPrecipType", style: "SfcPrecipType_Dis", cover: "Radar-Coverage_SfcPrecipType-Inverted" }, rate: { layer: "RADAR_1KM_RRAI", style: "Radar-Rain_Dis-14colors", cover: "RADAR_COVERAGE_RRAI.INV" } };
  const get = (base, q) => base + "?" + new URLSearchParams(q);
  // view: { box: [west, south, east, north] in web map meters, size: [width, height] }
  const wms = (base, layer, view, more = {}) => get(base, { service: "WMS", version: "1.3.0", request: "GetMap", crs: "EPSG:3857", bbox: view.box.map(Math.round), width: view.size[0], height: view.size[1], format: "image/png", transparent: "true", layers: layer, styles: "", ...more });
  const radar = (kind, view, time) => wms(GEOMET, RADAR[kind].layer, view, { styles: RADAR[kind].style, time });
  // The type picture has only 1 to 3 shades of each type. The snow rate from the same radars has 14 levels, and serves as the strength of every type
  const strength = (view, time) => wms(GEOMET, "RADAR_1KM_RSNO", view, { styles: "Radar-Snow_Dis-14colors", time });
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), LEVELS = 14;
  const SHADES = Object.fromEntries(Object.entries({ mix: ["#ffdcee", "#ffabd3", "#f774b4", "#d64592", "#a02068"], snow: ["#d3f6fa", "#7fd6f4", "#3f9df2", "#1f50ea", "#1c0fa8"], freezing: ["#f6e3cf", "#e2bb93", "#c48d5e", "#985f34", "#65391a"], hail: ["#ffc107"] })
    .map(([k, stops]) => { const s = stops.map(rgb); return [k, Array.from({ length: LEVELS }, (_, i) => { const at = (i / (LEVELS - 1)) ** .7 * (s.length - 1), n = Math.min(Math.floor(at), Math.max(0, s.length - 2)), f = s.length > 1 ? at - n : 0; return s[n].map((v, c) => Math.round(v + ((s[n + 1] ?? s[n])[c] - v) * f)) })] }));
  // The colors of the type picture: [color, type, level where the other picture has none]
  // Rain as on most radar maps: green, yellow, orange, red, purple. One color for each strength, from 0.1 to 200 mm an hour
  SHADES.rain = ["#a5ee9c", "#4fd34f", "#16ac2c", "#0b8420", "#f4ee3c", "#ffd21f", "#ffae19", "#ff8417", "#ff5418", "#ee2020", "#bd0f22", "#c2188f", "#9a28cf", "#6d1fb0"].map(rgb);
  const TYPES = [["#7fe0ec", "snow", 0], ["#47a5f1", "snow", 6], ["#0000e1", "snow", 10], ["#e1bee7", "mix", 0], ["#c46dd3", "mix", 6], ["#9b26ad", "mix", 10], ["#9bfe9b", "rain", 0], ["#00cc00", "rain", 3], ["#008000", "rain", 6], ["#ffc107", "hail", 0], ["#ffccc9", "freezing", 0], ["#ff2010", "freezing", 7]].map(([c, ...t]) => [rgb(c), ...t]);
  const STRENGTHS = ["#99ccff", "#0099ff", "#00ff66", "#00cc00", "#009900", "#006600", "#ffff00", "#ffcc00", "#ff9900", "#ff6600", "#ff0000", "#ff0099", "#9933cc", "#660099"].map((c, i) => [rgb(c), i]);
  function nearest(list) { const known = new Map(); return (r, g, b) => { const key = r << 16 | g << 8 | b; let got = known.get(key); if (!got) { let best = Infinity; for (const x of list) { const [[R, G, B]] = x, d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2; if (d < best) { best = d; got = x } } known.set(key, got) } return got } }
  const typeOf = nearest(TYPES), strengthOf = nearest(STRENGTHS);
  // Recolors the pixels of a type picture (red, green, blue, opacity) with those of the strength picture, or null
  // The radar as an even picture: strength between the radar's squares is worked out on a curve through each square's own value, so
  // small strong cells keep their peak. The kind (rain, snow…) is never mixed: each point takes the one that weighs most around it.
  // type and strong are small pictures (one pixel for each square); without type the colors are those of the rate.
  // strong is the snow rate; pour, the rain rate, counts for rain, for which the snow rate is far too high
  const RATE = STRENGTHS.map(([c]) => c), NAMES = Object.keys(SHADES), ICY = NAMES.indexOf("hail");
  function curve(from, to) {   // for each new pixel: the four old ones around it and their weights
    const at = new Int32Array(to * 4), by = new Float32Array(to * 4);
    for (let i = 0; i < to; i++) { const x = (i + .5) / to * from - .5, n = Math.floor(x), f = x - n; [(-f + 2 * f * f - f ** 3) / 2, (2 - 5 * f * f + 3 * f ** 3) / 2, (f + 4 * f * f - 3 * f ** 3) / 2, (f ** 3 - f * f) / 2].forEach((v, k) => { at[i * 4 + k] = Math.min(from - 1, Math.max(0, n - 1 + k)); by[i * 4 + k] = v }) }
    return { at, by };
  }
  // Small jumps from square to square are noise and are evened out; a square that stands well above its surroundings stays. None disappears
  function soften(force, w, h) {
    const part = new Float32Array(w * h), out = new Float32Array(w * h), by = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16], hold = (v, most) => Math.min(most, Math.max(0, v));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -2; k < 3; k++) v += force[y * w + hold(x + k, w - 1)] * by[k + 2]; part[y * w + x] = v }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, own = force[i]; let v = 0; for (let k = -2; k < 3; k++) v += part[hold(y + k, h - 1) * w + x] * by[k + 2];
      if (own) { const keep = Math.min(1, Math.max(0, (own - v - 1.5) / 2)); v = Math.max(.6, v + (own - v) * keep) } out[i] = v;
    }
    return out;
  }
  function shade(type, strong, w, h, wide, high, even = true, pour = null) {
    let force = new Float32Array(w * h); const kind = new Uint8Array(w * h), out = new Uint8ClampedArray(wide * high * 4);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4, main = type ?? strong; if (!main[p + 3]) continue; const [, name, level] = type ? typeOf(type[p], type[p + 1], type[p + 2]) : [];
      kind[i] = type ? NAMES.indexOf(name) : 0; force[i] = 1 + (type && kind[i] === ICY ? 7 : type && pour && name === "rain" ? (pour[p + 3] ? strengthOf(pour[p], pour[p + 1], pour[p + 2])[1] : 0) : strong?.[p + 3] ? strengthOf(strong[p], strong[p + 1], strong[p + 2])[1] : level ?? 0);
    }
    const wet = force; if (even) force = soften(force, w, h);
    const X = curve(w, wide), Y = curve(h, high), rows = new Float32Array(wide * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < wide; x++) { let v = 0; for (let k = 0; k < 4; k++) v += force[y * w + X.at[x * 4 + k]] * X.by[x * 4 + k]; rows[y * wide + x] = v }
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
      let v = 0; for (let k = 0; k < 4; k++) v += rows[Y.at[y * 4 + k] * wide + x] * Y.by[y * 4 + k]; if (v < .35) continue;
      const a = X.at[x * 4 + 1], b = X.at[x * 4 + 2], c = Y.at[y * 4 + 1] * w, d = Y.at[y * 4 + 2] * w, fx = X.by[x * 4 + 1] >= X.by[x * 4 + 2] ? 1 : 0, fy = Y.by[y * 4 + 1] >= Y.by[y * 4 + 2] ? 1 : 0;
      const near = [[c, a, (1 + 2 * fx) * (1 + 2 * fy)], [c, b, (3 - 2 * fx) * (1 + 2 * fy)], [d, a, (1 + 2 * fx) * (3 - 2 * fy)], [d, b, (3 - 2 * fx) * (3 - 2 * fy)]]; let best = -1, most = 0;
      for (const [r, q, weight] of near) if (wet[r + q]) { let sum = 0; for (const [r2, q2, w2] of near) if (wet[r2 + q2] && kind[r2 + q2] === kind[r + q]) sum += w2; if (sum > most) { most = sum; best = kind[r + q] } }
      if (best < 0) {   // just outside the squares: the kind of the closest one
        const sx = Math.round((x + .5) / wide * w - .5), sy = Math.round((y + .5) / high * h - .5); let close = 99;
        for (let q = -2; q < 3; q++) for (let z = -2; z < 3; z++) { const cx = sx + z, cy = sy + q; if (cx >= 0 && cy >= 0 && cx < w && cy < h && wet[cy * w + cx] && z * z + q * q < close) { close = z * z + q * q; best = kind[cy * w + cx] } }
        if (best < 0) continue;
      }
      const o = (y * wide + x) * 4, color = type ? tint(SHADES[NAMES[best]], v - 1) : RATE[Math.min(13, Math.max(0, Math.round(v - 1)))];
      out[o] = color[0]; out[o + 1] = color[1]; out[o + 2] = color[2]; out[o + 3] = Math.min(1, (v - .35) / .3) * 255;
    }
    return out;
  }
  const tint = (shades, at) => { const v = Math.min(13, Math.max(0, at)), n = Math.min(12, Math.floor(v)), f = v - n; return shades[n].map((c, k) => c + (shades[n + 1][k] - c) * f) };
  // How many radar squares (1 km on the ground) the view holds: no more pixels than that are asked for
  const squares = ({ box: [w, s, e, n], size }) => { const one = 1000 * Math.cosh((s + n) / 2 / 6378137); return [Math.min(size[0], Math.max(4, Math.round((e - w) / one))), Math.min(size[1], Math.max(4, Math.round((n - s) / one)))] };

  // Lightning: how many strikes, from 1 (few) to 16, and where to put the bolts: the strongest point of each patch, not too close together
  const STRIKES = nearest(["#ffffcc", "#ffec78", "#ffff00", "#ffd600", "#ffa400", "#ff7800", "#ff4500", "#ff0000", "#bc0025", "#cc0066", "#ff00ff", "#800080", "#4000c0", "#0000ff", "#00c7ff", "#00a264"].map((c, i) => [rgb(c), i + 1]));
  // How close a view is: 0 up to zoom 7, 1 from zoom 11
  const near = ({ box, size }) => Math.min(1, Math.max(0, (Math.log2(156543.034 * size[0] / (box[2] - box[0])) - 7) / 4));
  // Room for one bolt: more of it close up, and never less than two of the squares of 2.5 km that strikes are counted in
  const apart = v => Math.max(30 + 54 * near(v), 5000 * Math.cosh((v.box[1] + v.box[3]) / 2 / 6378137) * v.size[0] / (v.box[2] - v.box[0]));
  function bolts(data, w, h, apart = 30) {
    const spots = new Map();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4; if (!data[p + 3]) continue; const n = STRIKES(data[p], data[p + 1], data[p + 2])[1], key = Math.floor(y / apart) * 1e4 + Math.floor(x / apart), had = spots.get(key); if (!had || n > had.n) spots.set(key, { n, x, y, many: 1, sx: x, sy: y }); else if (n === had.n) { had.many++; had.sx += x; had.sy += y } }
    const kept = []; for (const s of [...spots.values()].map(({ n, many, sx, sy }) => ({ n, x: sx / many, y: sy / many })).sort((a, b) => b.n - a.n)) if (kept.every(k => Math.hypot(k.x - s.x, k.y - s.y) >= apart * .8)) kept.push(s);
    return kept;
  }
  const uncovered = (kind, view, time) => wms(GEOMET, RADAR[kind].cover, view, { styles: "Radar-Coverage_Inv-LightGray", time });
  const lightning = (view, time) => wms(LIGHTNING, "ldn_lightning_strike_density", view, { time });
  // Areas under a warning, drawn by each country's service. at: changes the address, so that the browser does not show an old picture. sharp: pixels of the screen to one of the page
  const warnings = ({ box, size }, at, sharp = 1) => { const k = Math.max(1, Math.min(sharp, 3, 4000 / Math.max(...size))), view = { box, size: size.map(v => Math.round(v * k)) }; return [
    get(NOAA + "eventdriven/rest/services/WWA/watch_warn_adv/MapServer/export", { bbox: view.box.map(Math.round), bboxSR: 3857, imageSR: 3857, size: view.size, dpi: Math.round(96 * k), format: "png32", transparent: true, layers: "show:0,1", f: "image", at }),
    wms(GEOMET, "Current-Alerts", view, { at })] };
  // How to ask each country whether anything is in effect in the middle 80% of a view (its edges may only touch an area). To check a blank picture
  function anyWarnings({ box: [w, s, e, n] }) {
    const x = (e - w) / 10, y = (n - s) / 10, box = [w + x, s + y, e - x, n - y], lon = v => v / 20037508.34 * 180, lat = v => Math.atan(Math.sinh(v / 6378137)) * 180 / Math.PI;
    return [get(NOAA + "eventdriven/rest/services/WWA/watch_warn_adv/MapServer/1/query", { where: "1=1", geometry: box.map(Math.round), geometryType: "esriGeometryEnvelope", inSR: 3857, spatialRel: "esriSpatialRelIntersects", returnCountOnly: true, f: "json" }),
      get("https://api.weather.gc.ca/collections/weather-alerts/items", { f: "json", lang: "en", limit: 200, skipGeometry: true, bbox: [lon(box[0]), lat(box[1]), lon(box[2]), lat(box[3])].map(v => v.toFixed(3)) })];
  }
  const times = { radar: kind => get(GEOMET, { service: "WMS", version: "1.3.0", request: "GetCapabilities", layer: RADAR[kind].layer }), lightning: get(LIGHTNING, { service: "WMS", version: "1.3.0", request: "GetCapabilities" }) };

  // Satellite: NOAA's GOES West and East as NASA's GeoColor, every 10 minutes; true color by day, infrared and city lights by night. The nearer one for the middle of the view
  const GIBS = "https://gibs.earthdata.nasa.gov/", side = box => (box[0] + box[2]) / 2 / 20037508.34 * 180 < -106 ? "West" : "East", geo = (s, cold) => `GOES-${s}_ABI_${cold ? "Band13_Clean_Infrared" : "GeoColor"}`;
  const satellite = (s, view, time, cold) => wms(GIBS + "wms/epsg3857/best/wms.cgi", geo(s, cold), view, { format: cold ? "image/png" : "image/jpeg", transparent: String(!!cold), time });
  const satelliteTimes = (s, now, cold) => `${GIBS}wmts/epsg3857/best/1.0.0/${geo(s, cold)}/default/GoogleMapsCompatible_Level${cold ? 6 : 7}/all/${iso(now - 25 * 3600e3)}--${iso(now)}.xml`;
  // Infrared: NASA's colors, turned back into the temperature of the cloud tops (from -91.1 °C up, in steps of 1 and later half a degree) and drawn in shades that are not the radar's. Warmer than -22 °C stays clear, as it may be the ground
  const CHILL = "ffffff7f007f8c0d8799198ea52696b2339dbf40a5cc4cadd959b4e566bcf272c3ff7fcbe6e6e6ccccccb1b1b19b9b9b8181816666664c4c4c3636361b1b1b0505051a00003300004d0000660000800000990000b30000cc0000e60000ff0000ff1a00ff3300ff4d00ff6600ff8000ff9900ffb300ffcc00ffe600ffff00e6ff00ccff00b3ff0099ff0080ff0066ff004dff0033ff001aff0000ff0000ea0a00d41300bf1d00aa2600953000803a006a4300554d004056002a6000156900007300007d000d7a001a8100268800338f004096004c9d0059a40066ab0073b20080b9008cc00099c700a6ce00b2d500bfdc00cce300d9ea00e6f100f2f800ffff", COLD = new Map(Array.from({ length: CHILL.length / 6 }, (_, i) => [parseInt(CHILL.slice(i * 6, i * 6 + 6), 16), i < 61 ? -91.1 + i : -30.6 + (i - 61) / 2]));
  const TOPS = [[-22, [214, 222, 236], 0], [-32, [206, 212, 236], 90], [-42, [176, 164, 240], 170], [-52, [150, 98, 232], 215], [-62, [214, 64, 196], 235], [-72, [255, 104, 110], 245], [-85, [255, 214, 90], 255]];
  const top = t => { let i = 0; while (i < TOPS.length - 2 && t < TOPS[i + 1][0]) i++; const [a, c, p] = TOPS[i], [b, d, q] = TOPS[i + 1], f = Math.min(1, Math.max(0, (t - a) / (b - a))); return [...c.map((v, k) => v + (d[k] - v) * f), p + (q - p) * f] };
  // The service mixes neighboring colors of its scale, so the nearest one counts. Gray stands for warm ground and also for tops near -75 °C: it is a cold top only where cold colors surround it
  const HUES = [...COLD].map(([c, t]) => [c >> 16, c >> 8 & 255, c & 255, t]).filter(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 14), known = new Map();
  const chill = (r, g, b) => { const key = r << 16 | g << 8 | b; let t = known.get(key); if (t === undefined) { let best = 1e9; for (const [x, y, z, at] of HUES) { const d = (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2; if (d < best) { best = d; t = at } } if (known.size > 2e5) known.clear(); known.set(key, t) } return t };
  function cloudTops(data, wide) {
    const n = data.length / 4, temps = new Float32Array(n).fill(99), seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]]; if (a > 100) temps[i] = Math.max(r, g, b) - Math.min(r, g, b) > 14 ? Math.abs(g - b) < 22 && g > r + 8 && g > 130 ? -19 : chill(r, g, b) : 98 }
    // An area of one kind as a whole, and the temperatures around it: single mixed pixels, as at the edge of the satellite's view, do not count for much
    const areas = (kind, done) => { seen.fill(0); for (let from = 0; from < n; from++) if (!seen[from] && kind(temps[from])) {
      const part = [from], round = []; seen[from] = 1;
      for (let q = 0; q < part.length; q++) { const i = part[q], x = i % wide; for (const k of [x ? i - 1 : -1, x < wide - 1 ? i + 1 : -1, i - wide, i + wide]) if (k >= 0 && k < n && !seen[k]) { if (kind(temps[k])) { seen[k] = 1; part.push(k) } else round.push(temps[k]) } }
      done(part, round) } }, most = (round, cold) => round.filter(t => t < cold).length * 2 > round.length;
    areas(t => t === 98, (part, round) => { if (most(round.filter(t => t < 90), -58)) for (const i of part) temps[i] = -70.6 - data[i * 4] / 25.6 });
    // The coldest colors are also what others mix to: they count only inside other very cold tops
    areas(t => t < -79.7, (part, round) => { if (round.length && !most(round, -64)) { const t = round.sort((a, b) => a - b)[round.length >> 1]; for (const i of part) temps[i] = t } });
    for (let i = 0; i < n; i++) data.set(top(temps[i]), i * 4); return data;
  }
  // Its times are spans with gaps: "from/to/PT10M,from/to/PT10M"
  function readSpans(xml) {
    const out = new Set(); for (const span of (/<Domain>([^<]*)</.exec(xml)?.[1] ?? "").split(",")) { const [a, b = a, step = ""] = span.trim().split("/"), every = (+/PT(\d+)M/.exec(step)?.[1] || 10) * 60e3, to = Date.parse(b); for (let t = Date.parse(a); t <= to; t += every) out.add(t) } return [...out].sort((a, b) => a - b);
  }

  // The times that a service has, from its description: "from/to/PT6M" or a list. In milliseconds, oldest first
  function readTimes(xml) {
    const text = /<Dimension[^>]*name="time"[^>]*>([^<]+)</.exec(xml)?.[1].trim();
    if (!text) return [];
    if (!text.includes("/")) return text.split(",").map(t => Date.parse(t.trim())).filter(Number.isFinite).sort((a, b) => a - b);
    const [from, to, step] = text.split("/"), [, n, unit] = /PT(\d+)([MH])/.exec(step) ?? [], every = n * (unit === "H" ? 3600e3 : 60e3), out = [];
    if (!every) return [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += every) out.push(t);
    return out;
  }
  // At most so many of them, evenly spaced over the last so many hours and ending with the newest
  function frames(all, hours, most = 11) {
    const last = all.at(-1), recent = all.filter(t => t >= last - hours * 3600e3), skip = Math.max(1, Math.ceil((recent.length - 1) / (most - 1)));
    return recent.filter((t, i) => (recent.length - 1 - i) % skip === 0);
  }
  // The fine model ends along a slanted line in the south: [longitude, latitude]
  const EDGE = [[-140, 52.8], [-135, 41.5], [-130, 38.5], [-125, 39.2], [-110, 39.4], [-100, 38.4], [-90, 35.8], [-80, 31.8], [-70, 25.8]];
  function detailed([w, s, e, n]) { const lon = x => x / 20037508.34 * 180, lat = y => Math.atan(Math.sinh(y / 6378137)) * 180 / Math.PI, a = lon(w), b = lon(e); return a >= -140 && b <= -66 && lat(n) <= 61 && EDGE.every(([x, y], i) => { const near = x >= a && x <= b || EDGE[i + 1]?.[0] >= a && x <= a || EDGE[i - 1]?.[0] <= b && x >= b; return !near || lat(s) >= y }) }
  const layerTimes = layer => get(GEOMET, { service: "WMS", version: "1.3.0", request: "GetCapabilities", layer });
  const CLEAR = 165;   // recent rain and hail, and snow depth, are as see-through as Snow Stake's squares of recent snow
  // Rain without snow: NOAA's totals from radars and gauges (MRMS, up to 55° north), times the share that fell as rain in Canada's model for the same
  // hours; farther north the model's own rain. What the model is asked for: { run, end, layers: rain, all precipitation, temperature halfway, cell }
  const RAINS = [[.01, "#a5ee9c"], [.1, "#4fd34f"], [.25, "#16ac2c"], [.5, "#0b8420"], [1, "#f4ee3c"], [1.5, "#ffae19"], [2, "#ff5418"], [3, "#ee2020"], [4, "#bd0f22"], [6, "#9a28cf"]].map(([inch, c]) => [inch * 25.4, c, rgb(c), inch]);
  function rainModel({ box }, hours, end, now) {
    const fine = detailed(box), H = 3600e3, floor = (t, h) => Math.floor(t / (h * H)) * h * H, last = fine ? end : floor(end, hours > 3 ? 6 : 3);
    const run = floor(Math.min(last - hours * H, now - 5 * H), 6);
    return { run, end: last, middle: floor(last - hours * H / 2, 1), cell: fine ? 2500 : 10000, layers: fine ? [`HRDPS.CONTINENTAL.DIAG_RN_PT${hours}H`, `HRDPS.CONTINENTAL.DIAG_PR_PT${hours}H`, "HRDPS.CONTINENTAL_TT"] : [`RDPS_10km_Rain-Accum${hours}h`, `RDPS_10km_Precip-Accum${hours}h`, "RDPS_10km_AirTemp_2m"] };
  }
  function rainCoverages({ box: [w, s, e, n] }, { run, end, middle, layers, cell }) {
    const one = cell * Math.cosh((s + n) / 2 / 6378137), cells = m => Math.min(280, Math.max(4, Math.ceil(m / one)));
    return layers.map((layer, i) => `${GEOMET}?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&subsettingcrs=EPSG:3857&outputcrs=EPSG:3857&subset=x(${Math.round(w)},${Math.round(e)})&subset=y(${Math.round(s)},${Math.round(n)})&scalesize=x(${cells(e - w)}),y(${cells(n - s)})&coverageid=${layer}&time=${iso(i === 2 ? middle : end)}&dim_reference_time=${iso(run)}`);
  }
  // The share that is rain: from the model's amounts, or where it had next to nothing from its temperature: none at 0 °C, all at 2 °C
  const rainShare = (rain, all, temp) => all >= .5 ? Math.min(1, Math.max(0, rain / all)) : temp >= 2 ? 1 : temp > 0 ? temp / 2 : temp <= 0 ? 0 : 1;
  const PACKED = Float32Array.from({ length: 256 }, (_, i) => (i / 16) ** 2);   // a cell takes one byte: finer steps for small amounts; 255 is unknown
  // Smoothed on a curve through the cells first and colored after that, so that the steps have clean edges. grid: from readTotals; model: { cols, rows, rain, all, temp }
  function rainPicture(grid, model, { box: [w, s, e, n], size: [wide, high] }, out = new Uint8ClampedArray(wide * high * 4)) {
    const sum = rainAmounts(grid, model, { box: [w, s, e, n], size: [wide, high] });
    for (let i = 0; i < sum.length; i++) { let k = -1; while (k < RAINS.length - 1 && sum[i] >= RAINS[k + 1][0]) k++; if (k >= 0) { const c = RAINS[k][2]; out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = CLEAR } }
    return out;
  }
  // Where the pixels of a view are in a grid, in cells. at: west, north and size of a cell, as the service trims a grid to its own area; without it the grid fills the view
  function cellsIn({ cols, rows, at }, { box: [w, s, e, n], size: [wide, high] }) {
    const [west, north, dx, dy] = at ?? [w, n, (e - w) / cols, (n - s) / rows]; return [Array.from({ length: wide }, (_, x) => (w + (x + .5) / wide * (e - w) - west) / dx - .5), Array.from({ length: high }, (_, y) => (north - n + (y + .5) / high * (n - s)) / dy - .5)];
  }
  // A grid at other places, along a smooth curve (cubic B-spline), first across and then down
  function curved(v, cols, rows, X, Y) {
    const W = X.length, mid = new Float32Array(W * rows), out = new Float32Array(W * Y.length), hold = (i, n) => i < 0 ? 0 : i >= n ? n - 1 : i, at = p => { const i = Math.floor(p), f = p - i; return [i, (1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6] };
    X.forEach((p, x) => { const [i, k, l, m, n] = at(p), a = hold(i - 1, cols), b = hold(i, cols), c = hold(i + 1, cols), d = hold(i + 2, cols); for (let r = 0, o = 0; r < rows; r++, o += cols) mid[r * W + x] = k * v[o + a] + l * v[o + b] + m * v[o + c] + n * v[o + d] });
    Y.forEach((p, y) => { const [i, k, l, m, n] = at(p), a = hold(i - 1, rows) * W, b = hold(i, rows) * W, c = hold(i + 1, rows) * W, d = hold(i + 2, rows) * W, o = y * W; for (let x = 0; x < W; x++) out[o + x] = k * mid[a + x] + l * mid[b + x] + m * mid[c + x] + n * mid[d + x] });
    return out;
  }
  function rainAmounts(grid, model, { box: [w, s, e, n], size: [wide, high] }) {
    const X = Float64Array.from({ length: wide }, (_, i) => ((w + (i + .5) / wide * (e - w)) / 20037508.34 * 180 - grid.west) / grid.dx), Y = Float64Array.from({ length: high }, (_, i) => (grid.north - Math.atan(Math.sinh((n - (i + .5) / high * (n - s)) / 6378137)) * 180 / Math.PI) / grid.dy);
    // Far out several cells share a pixel: their mean counts
    const many = Math.max(1, Math.round((X[wide - 1] - X[0]) / (wide - 1) * 1.8)), left = Math.floor(X[0] / many) - 2, top = Math.floor(Y[0] / many) - 2, cols = Math.floor(X[wide - 1] / many) + 4 - left, rows = Math.floor(Y[high - 1] / many) + 4 - top, mean = new Float32Array(cols * rows), known = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { let t = 0, k = 0; for (let b = 0; b < many; b++) { const y = (top + r) * many + b; if (y < 0 || y >= grid.high) continue; for (let a = 0; a < many; a++) { const x = (left + c) * many + a; if (x < 0 || x >= grid.wide) continue; const q = grid.cells[y * grid.wide + x]; if (q < 255) { t += PACKED[q]; k++ } } } if (k) { mean[r * cols + c] = t / k; known[r * cols + c] = 1 } }
    const near = Array.from(X, v => (v - (many - 1) / 2) / many - left), down = Array.from(Y, v => (v - (many - 1) / 2) / many - top), amount = curved(mean, cols, rows, near, down), sure = curved(known, cols, rows, near, down);
    const [mx, my] = cellsIn(model, { box: [w, s, e, n], size: [wide, high] }), within = (x, y) => mx[x] >= -.5 && mx[x] < model.cols - .5 && my[y] >= -.5 && my[y] < model.rows - .5, share = curved(Float32Array.from(model.rain, (v, i) => rainShare(v, model.all[i], model.temp[i])), model.cols, model.rows, mx, my), own = curved(model.rain.map(v => v > 0 && v < 2000 ? v : 0), model.cols, model.rows, mx, my), out = new Float32Array(wide * high);
    // From one source to the other over 1.5 degrees at the edge of the measured grid
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) { const i = y * wide + x, has = sure[i], f = has > .5 ? Math.min(1, Math.max(0, Math.min(X[x], grid.wide - X[x], Y[y], grid.high - Y[y]) * grid.dx / 1.5)) : 0; out[i] = (f && amount[i] / has * share[i] * f) + (within(x, y) ? own[i] : 0) * (1 - f) }
    return out;
  }

  // Snow on the ground beyond Snow Stake's map (24.1 to 53.96° north, 126.2 to 62.3° west): Canada's analysis at 2.5 km, and its global model where that has none (western Alaska)
  const MAPPED = [-126.2, 24.1, -62.3, 53.96], degrees = ([w, s, e, n]) => [w / 20037508.34 * 180, Math.atan(Math.sinh(s / 6378137)) * 180 / Math.PI, e / 20037508.34 * 180, Math.atan(Math.sinh(n / 6378137)) * 180 / Math.PI];
  const beyond = ({ box }) => { const b = degrees(box); return b[0] < MAPPED[0] || b[1] < MAPPED[1] || b[2] > MAPPED[2] || b[3] > MAPPED[3] };
  function depthCoverages({ box: [w, s, e, n] }) {
    return [["CaLDAS-NSRPS_2.5km_SnowDepth", 2500], ["GDPS_15km_SnowDepth", 15000]].map(([layer, cell]) => { const one = cell * Math.cosh((s + n) / 2 / 6378137), cells = m => Math.min(400, Math.max(4, Math.ceil(m / one))); return `${GEOMET}?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&subsettingcrs=EPSG:3857&outputcrs=EPSG:3857&subset=x(${Math.round(w)},${Math.round(e)})&subset=y(${Math.round(s)},${Math.round(n)})&scalesize=x(${cells(e - w)}),y(${cells(n - s)})&coverageid=${layer}` });
  }
  // grids: { cols, rows, v: meters } of those two; bands: inches where the colors start
  function depthPicture([fine, coarse], { box: [w, s, e, n], size: [wide, high] }, bands, colors, out = new Uint8ClampedArray(wide * high * 4)) {
    const tidy = g => g.v.map(v => v > 0 && v < 100 ? v * 39.37 : 0), over = (v, g) => { const [X, Y] = cellsIn(g, { box: [w, s, e, n], size: [wide, high] }), o = curved(v, g.cols, g.rows, X, Y); Y.forEach((q, y) => X.forEach((p, x) => { if (p < -.5 || q < -.5 || p >= g.cols - .5 || q >= g.rows - .5) o[y * wide + x] = 0 })); return o }, a = tidy(fine), depth = over(a, fine), has = over(a.map(v => v > 0 ? 1 : 0), fine), rest = over(tidy(coarse), coarse), shades = colors.map(rgb);
    for (let y = 0, i = 0; y < high; y++) { const lat = Math.atan(Math.sinh((n - (y + .5) / high * (n - s)) / 6378137)) * 180 / Math.PI, inside = lat >= MAPPED[1] && lat <= MAPPED[3]; for (let x = 0; x < wide; x++, i++) {
      const lon = (w + (x + .5) / wide * (e - w)) / 20037508.34 * 180; if (inside && lon >= MAPPED[0] && lon <= MAPPED[2]) continue; const v = has[i] > .5 ? depth[i] / has[i] : rest[i]; let k = -1; while (k < bands.length - 1 && v >= bands[k + 1]) k++; if (k >= 0) { out.set(shades[k], i * 4); out[i * 4 + 3] = CLEAR } } }
    return out;
  }

  // Hail: the largest size that NOAA's radars suggest in the last hour or day (MRMS, lower 48 states), a compressed GRIB2 file with a PNG inside
  const HAIL = "https://noaa-mrms-pds.s3.amazonaws.com/", MIN_HAIL = 6.35;   // mm; smaller sizes are mostly noise
  // Files of NOAA's radars (rain also from gauges: more of them in the second pass, an hour later) that cover so many hours together: [name, minutes of each, how many]
  const FILES = { hail: { 1: ["MESH_Max_60min_00.50", 60, 1], 3: ["MESH_Max_60min_00.50", 60, 3], 6: ["MESH_Max_360min_00.50", 360, 1], 12: ["MESH_Max_360min_00.50", 360, 2], 24: ["MESH_Max_1440min_00.50", 1440, 1] }, rain: Object.fromEntries([3, 6, 12, 24].map(h => [h, [`MultiSensor_QPE_${String(h).padStart(2, 0)}H_Pass${h < 12 ? 1 : 2}_00.00`, h * 60, 1]])) };
  function fileList(what, hours, now) {
    const [name, minutes, many] = FILES[what][hours], [day, clock] = new Date(now - (4 * 60 + minutes * (many - 1)) * 60e3).toISOString().replace(/[-:]/g, "").split("T");
    return get(HAIL, { "list-type": 2, prefix: `CONUS/${name}/`, "start-after": `CONUS/${name}/${day}/MRMS_${name}_${day}-${clock.slice(0, 6)}` });
  }
  // The newest file and, where one does not cover it all, those before it
  function newestFiles(what, hours, xml) {
    const all = [...xml.matchAll(/<Key>([^<]+_(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.grib2\.gz)<\/Key>/g)].map(([, key, y, m, d, h, i, s]) => [Date.UTC(y, m - 1, d, h, i, s), HAIL + key]).sort((a, b) => a[0] - b[0]), [, minutes, many] = FILES[what][hours]; if (!all.length) throw Error("no file");
    return Array.from({ length: many }, (_, k) => { const t = all.at(-1)[0] - k * minutes * 60e3, best = all.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a); if (Math.abs(best[0] - t) > 40 * 60e3) throw Error("a file is missing"); return best[1] });
  }
  // { time, cells: [[mm, west, south, east, north] in degrees, smallest first] }
  async function readHail(file) {
    const cells = [], { time } = await readGrid(file, grid => { const least = Math.ceil((MIN_HAIL * grid.over - grid.from) / grid.by); return (raw, y) => { for (let c = 0; c < grid.wide; c++) if (raw[c] >= least) { const lon = grid.west + (c - .5) * grid.dx, lat = grid.north - (y - .5) * grid.dy; cells.push([(grid.from + raw[c] * grid.by) / grid.over, lon, lat - grid.dy, lon + grid.dx, lat]) } } });
    return { time, cells: cells.sort((a, c) => a[0] - c[0]) };
  }
  // { time, wide, high, west, north, dx, dy, cells }: millimeters in one byte each
  async function readTotals(file) {
    let cells, code; const grid = await readGrid(file, g => { cells = new Uint8Array(g.wide * g.high); code = Uint8Array.from({ length: 65536 }, (_, i) => { const mm = (g.from + i * g.by) / g.over; return mm < 0 ? 255 : Math.min(254, Math.round(16 * Math.sqrt(mm))) }); return (raw, y) => { const at = y * g.wide; for (let c = 0; c < g.wide; c++) cells[at + c] = code[raw[c]] } });
    return { ...grid, cells };
  }
  // A file's grid, row by row
  async function readGrid(file, start) {
    const open = (parts, kind) => new Blob(parts).stream().pipeThrough(new DecompressionStream(kind));
    let b = new Uint8Array(file); if (b[0] === 31 && b[1] === 139) b = new Uint8Array(await new Response(open([b], "gzip")).arrayBuffer());
    const d = new DataView(b.buffer, b.byteOffset, b.length), need = (ok, what) => { if (!ok) throw Error("hail file: " + what) }, signed = at => { const v = d.getUint16(at); return v & 32768 ? -(v & 32767) : v };
    need(d.getUint32(0) === 0x47524942 && b[7] === 2, "format");
    let time, grid, scale, png;
    for (let i = 16; d.getUint32(i) !== 0x37373737;) {
      const size = d.getUint32(i), part = b[i + 4]; need(size > 4 && i + size < b.length, "length");
      if (part === 1) time = Date.UTC(d.getUint16(i + 12), b[i + 14] - 1, b[i + 15], b[i + 16], b[i + 17], b[i + 18]);
      if (part === 3) { need(d.getUint16(i + 12) === 0 && b[i + 71] === 0, "grid"); grid = { wide: d.getUint32(i + 30), high: d.getUint32(i + 34), north: d.getUint32(i + 46) / 1e6, west: d.getUint32(i + 50) / 1e6 - 360, dx: d.getUint32(i + 63) / 1e6, dy: d.getUint32(i + 67) / 1e6 } }
      if (part === 5) { need(d.getUint16(i + 9) === 41, "packing"); scale = { from: d.getFloat32(i + 11), by: 2 ** signed(i + 15), over: 10 ** signed(i + 17) } }
      if (part === 6) need(b[i + 5] === 255, "bitmap");
      if (part === 7) png = i + 5;
      i += size;
    }
    need(time && grid && scale && png, "parts");
    const deep = b[png + 24] / 8, wide = grid.wide * deep, data = []; need(d.getUint32(png + 16) === grid.wide && d.getUint32(png + 20) === grid.high && (deep === 1 || deep === 2) && b[png + 25] === 0 && b[png + 28] === 0, "picture");
    for (let i = png + 8; ;) { const n = d.getUint32(i), kind = d.getUint32(i + 4); if (kind === 0x49454e44) break; if (kind === 0x49444154) data.push(b.subarray(i + 8, i + 8 + n)); i += n + 12; need(i + 8 < b.length, "picture length") }
    // The rows are undone as they arrive: the whole grid would take 50 MB
    Object.assign(grid, scale); const each = start(grid), raw = new Uint16Array(grid.wide); let row = new Uint8Array(wide), above = new Uint8Array(wide), filter = -1, x = 0, y = 0;
    const reader = open(data, "deflate").getReader();
    let busy = performance.now(); for (let got; !(got = await reader.read()).done;) {
      const v = got.value; if (performance.now() - busy > 40) { await new Promise(r => setTimeout(r)); busy = performance.now() }   // the page goes on in between
      for (let i = 0; i < v.length;) {
        if (filter < 0) { filter = v[i++]; continue }
        const n = Math.min(wide - x, v.length - i), end = x + n;
        if (filter === 0) row.set(v.subarray(i, i + n), x);
        else if (filter === 2) for (let c = x, k = i; c < end; c++, k++) row[c] = v[k] + above[c];
        else for (let c = x, k = i; c < end; c++, k++) {
          const a = c < deep ? 0 : row[c - deep], u = above[c];
          if (filter === 1) row[c] = v[k] + a; else if (filter === 3) row[c] = v[k] + (a + u >> 1);
          else { const q = c < deep ? 0 : above[c - deep], p = a + u - q, pa = Math.abs(p - a), pu = Math.abs(p - u), pq = Math.abs(p - q); row[c] = v[k] + (pa <= pu && pa <= pq ? a : pu <= pq ? u : q) }
        }
        x = end; i += n;
        if (x < wide) continue;
        for (let c = 0; c < grid.wide; c++) raw[c] = deep === 1 ? row[c] : row[2 * c] << 8 | row[2 * c + 1];
        each(raw, y);
        [row, above] = [above, row]; x = 0; y++; filter = -1;
      }
    }
    need(y === grid.high && x === 0, "rows");
    return { time, ...grid };
  }
  // Hail with smooth outlines. The largest size counts where cells share a pixel; the color is the mean size of the hail around, without the cells that had none.
  // steps: [mm where a color starts, [r, g, b]]
  function hailPicture(cells, { box: [w, s, e, n], size: [wide, high] }, steps, out = new Uint8ClampedArray(wide * high * 4)) {
    if (!cells.length) return out;
    const [, a0, s0, c0, t0] = cells[0], dx = c0 - a0, dy = t0 - s0, X = Float64Array.from({ length: wide }, (_, i) => ((w + (i + .5) / wide * (e - w)) / 20037508.34 * 180 - a0) / dx - .5), Y = Float64Array.from({ length: high }, (_, i) => (t0 - Math.atan(Math.sinh((n - (i + .5) / high * (n - s)) / 6378137)) * 180 / Math.PI) / dy - .5);
    const many = Math.max(1, Math.round((X[wide - 1] - X[0]) / (wide - 1) * 1.8)), left = Math.floor(X[0] / many) - 2, top = Math.floor(Y[0] / many) - 2, cols = Math.floor(X[wide - 1] / many) + 4 - left, rows = Math.floor(Y[high - 1] / many) + 4 - top, size = new Float32Array(cols * rows);
    for (const [mm, a, , , t] of cells) { const c = Math.floor(Math.round((a - a0) / dx) / many) - left, r = Math.floor(Math.round((t0 - t) / dy) / many) - top; if (c >= 0 && r >= 0 && c < cols && r < rows && mm > size[r * cols + c]) size[r * cols + c] = mm }
    const near = Array.from(X, v => (v - (many - 1) / 2) / many - left), down = Array.from(Y, v => (v - (many - 1) / 2) / many - top), sum = curved(size, cols, rows, near, down), has = curved(size.map(v => v > 0 ? 1 : 0), cols, rows, near, down);
    for (let i = 0; i < has.length; i++) if (has[i] >= .3) { const mm = sum[i] / has[i]; let k = 0; while (k < steps.length - 1 && mm >= steps[k + 1][0] - .01) k++; out.set(steps[k][1], i * 4); out[i * 4 + 3] = CLEAR }
    return out;
  }

  // Snow that has fallen: Snow Stake's layer, squares of 256 pixels up to zoom 7. A square that is not there has no snow, if its layer has an "ok" file
  const fallen = hours => hours === "depth" ? hours : hours < 24 ? `past-${hours}hour` : `past-${hours / 24}day`, SNOW = "https://snowstake.github.io/", snow = { info: SNOW + "info.json", ok: hours => `${SNOW}values/${fallen(hours)}/ok`, tile: (hours, { z, x, y }, v) => `${SNOW}tiles/${fallen(hours)}/${z}/${x}/${y}.png?v=${encodeURIComponent(v)}`, zoom: 7 };
  const iso = t => new Date(t).toISOString().replace(/\.\d+Z/, "Z");

  // Stations, from the Iowa Environmental Mesonet, a file for each network: airports for every state and province, then roads and
  // mountains, rivers and others as the reader zooms in. BOXES: west, south, east, north of each
  const BOXES = { AL: [-88.5, 30.1, -84.9, 35.0], AZ: [-114.8, 31.3, -109.0, 37.0], AR: [-94.6, 33.0, -89.6, 36.5], CA: [-124.5, 32.5, -114.1, 42.0], CO: [-109.1, 37.0, -102.0, 41.0], CT: [-73.7, 41.0, -71.8, 42.1], DE: [-75.8, 38.5, -75.0, 39.8], FL: [-87.6, 24.4, -80.0, 31.0], GA: [-85.6, 30.4, -80.8, 35.0], ID: [-117.2, 42.0, -111.0, 49.0], IL: [-91.5, 37.0, -87.0, 42.5], IN: [-88.1, 37.8, -84.8, 41.8], IA: [-96.6, 40.4, -90.1, 43.5], KS: [-102.1, 37.0, -94.6, 40.0], KY: [-89.6, 36.5, -82.0, 39.1], LA: [-94.0, 28.9, -88.8, 33.0], ME: [-71.1, 42.9, -66.9, 47.5], MD: [-79.5, 37.9, -75.0, 39.7], MA: [-73.5, 41.2, -69.9, 42.9], MI: [-90.4, 41.7, -82.1, 48.3], MN: [-97.2, 43.5, -89.5, 49.4], MS: [-91.7, 30.1, -88.1, 35.0], MO: [-95.8, 36.0, -89.1, 40.6], MT: [-116.0, 44.4, -104.0, 49.0], NE: [-104.1, 40.0, -95.3, 43.0], NV: [-120.0, 35.0, -114.0, 42.0], NH: [-72.6, 42.7, -70.6, 45.3], NJ: [-75.6, 38.8, -73.9, 41.4], NM: [-109.0, 31.3, -103.0, 37.0], NY: [-79.8, 40.5, -71.8, 45.0], NC: [-84.3, 33.8, -75.4, 36.6], ND: [-104.0, 45.9, -96.6, 49.0], OH: [-84.8, 38.4, -80.5, 42.3], OK: [-103.0, 33.6, -94.4, 37.0], OR: [-124.7, 42.0, -116.5, 46.3], PA: [-80.5, 39.7, -74.7, 42.5], RI: [-71.9, 41.1, -71.1, 42.0], SC: [-83.4, 32.0, -78.5, 35.2], SD: [-104.1, 42.5, -96.4, 45.9], TN: [-90.3, 35.0, -81.6, 36.7], TX: [-106.6, 25.8, -93.5, 36.5], UT: [-114.1, 37.0, -109.0, 42.0], VT: [-73.4, 42.7, -71.5, 45.0], VA: [-83.7, 36.5, -75.2, 39.5], WA: [-124.8, 45.5, -116.9, 49.0], WV: [-82.6, 37.2, -77.7, 40.6], WI: [-92.9, 42.5, -86.2, 47.3], WY: [-111.1, 41.0, -104.1, 45.0], NL: [-67.8, 46.6, -52.6, 60.3], PE: [-64.4, 45.9, -62.0, 47.1], NS: [-66.4, 43.3, -59.7, 47.2], NB: [-69.1, 44.6, -63.6, 48.1], QC: [-79.8, 45.0, -57.1, 62.6], ON: [-95.2, 41.7, -74.3, 56.9], MB: [-102.0, 49.0, -89.0, 60.0], SK: [-110.0, 49.0, -101.4, 60.0], AB: [-120.0, 49.0, -110.0, 60.0], BC: [-139.1, 48.2, -114.1, 60.0], AK: [-179.2, 51.2, -129.9, 71.4], YT: [-141.0, 60.0, -123.8, 69.7], NT: [-141.0, 60.0, -102.0, 90.0], NU: [-110, 51.6, -61, 83.2] };
  const NAMED = { QC: ["QC_ASOS", null, "PQ_DCP"], NL: ["NF_ASOS", null, null] }, CANADA_ = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"], RIVERS = ["AB", "BC", "MB", "NB", "ON", "SK", "YT"];
  function networks([west, south, east, north], zoom) {
    if (zoom < 6) return null;
    const out = [];
    for (const [id, [w, s, e, n]] of Object.entries(BOXES)) {
      if (w > east || e < west || s > north || n < south) continue;
      const canada = CANADA_.includes(id), [air, road, rest] = NAMED[id] ?? [id + "_ASOS", canada || ["AL", "LA", "MS", "NC", "OK", "RI", "TX"].includes(id) ? null : id + "_RWIS", canada && !RIVERS.includes(id) ? null : id + "_DCP"], p = canada ? "CA_" : "";
      out.push(p + air); if (zoom >= 7 && road) out.push(p + road); if (zoom >= 8 && rest) out.push(p + rest);
    }
    return out;
  }
  const network = id => "https://mesonet.agron.iastate.edu/api/1/currents.geojson?network=" + id;
  const between = (v, a, b) => typeof v === "number" && v >= a && v <= b ? v : null;
  // The newest reading of each station, without those over 2 hours old or with a temperature that cannot be. Temperatures in °F, wind in knots, miles, millibars
  function readStations(answer, now = Date.now()) {
    const out = [];
    for (const { properties: p, geometry: g } of answer.features ?? []) {
      const time = Date.parse(p.utc_valid), temp = between(p.tmpf, -80, 130), air = /ASOS$/.test(p.network);
      if (!g || temp === null || !(now - time < 2 * 3600e3)) continue;
      const wind = between(p.sknt, 0, 200);
      out.push({ id: p.station, name: tidy(p.name), time, lat: g.coordinates[1], lon: g.coordinates[0], temp, dew: between(p.dwpf, -100, 100), from: between(p.drct, 0, 360), wind, gust: wind !== null && p.gust > wind ? between(p.gust, 0, 250) : null, high: between(p.max_tmpf, temp, 130), low: between(p.min_tmpf, -80, temp),
        pressure: between(p.mslp, 850, 1090), sees: between(p.vsby, 0, 100), sky: air ? skies(p.raw) : "", kind: air ? "Airport" : /RWIS$/.test(p.network) ? "Road station" : "Remote station", rank: air ? 0 : 1 });
    }
    return out;
  }
  const tidy = s => { const t = (s ?? "").replace(/\s+/g, " ").replace(/^\w{12,} - /, "").trim(); return /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s/(-])[a-z]/g, c => c.toUpperCase()) };

  // What an airport report says about the weather, in words: "Light snow, overcast". The remarks at its end are left out
  const KIND = { DZ: "drizzle", RA: "rain", SN: "snow", SG: "snow grains", IC: "ice crystals", PL: "ice pellets", GR: "hail", GS: "small hail", UP: "precipitation", BR: "mist", FG: "fog", FU: "smoke", VA: "volcanic ash", DU: "dust", SA: "sand", HZ: "haze", SQ: "squalls", FC: "funnel cloud", SS: "sandstorm", DS: "dust storm", PO: "dust whirls" };
  const SKY = { CLR: "clear", SKC: "clear", CAVOK: "clear", FEW: "few clouds", SCT: "scattered clouds", BKN: "mostly cloudy", OVC: "overcast", VV: "sky hidden" }, RANK = ["CLR", "SKC", "CAVOK", "FEW", "SCT", "BKN", "OVC", "VV"];
  function skies(raw) {
    const words = (raw ?? "").split(/\sRMK\b/)[0].split(/\s+/).slice(1), said = [];
    let cloud = null;
    for (const w of words) {
      const m = /^([-+]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|SQ|FC|SS|DS|PO)*)$/.exec(w);
      if (m && (m[2] || m[3])) {
        const kinds = (m[3].match(/../g) ?? []).map(k => KIND[k]).join(" and "), how = m[2];
        let s = how === "TS" ? "thunderstorm" + (kinds ? " with " + kinds : "") : how === "SH" ? (kinds + " showers").trim() : how === "FZ" ? "freezing " + kinds : how === "BL" ? "blowing " + kinds : how === "DR" ? "drifting " + kinds : how === "BC" || how === "PR" ? "patches of " + kinds : how === "MI" ? "shallow " + kinds : kinds;
        said.push((m[1] === "-" ? "light " : m[1] === "+" ? "heavy " : "") + s + (m[1] === "VC" ? " nearby" : ""));
        continue;
      }
      const c = /^(CLR|SKC|CAVOK|FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)?/.exec(w)?.[1];
      if (c && (cloud === null || RANK.indexOf(c) > RANK.indexOf(cloud))) cloud = c;
    }
    if (cloud) said.push(SKY[cloud]);
    const s = said.join(", ");
    return s && s[0].toUpperCase() + s.slice(1);
  }

  // The warnings at a point, in both countries. Each country answers apart, so that a failure of one is said and never looks like "no warnings"
  const atPoint = (lat, lon) => ({ us: `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, canada: get("https://api.weather.gc.ca/collections/weather-alerts/items", { f: "json", lang: "en", limit: 50, bbox: [lon - 5e-4, lat - 5e-4, lon + 5e-4, lat + 5e-4].map(v => v.toFixed(4)) }) });
  const HARD = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 }, CANADA = { red: 4, orange: 3, yellow: 2 };
  const when = s => { const t = Date.parse(s ?? ""); return Number.isFinite(t) ? t : null };
  const readUS = answer => (answer.features ?? []).map(({ properties: p }) => ({ title: p.event, headline: p.parameters?.NWSheadline?.[0] ?? "", hard: HARD[p.severity] ?? 0, from: when(p.onset ?? p.effective), until: when(p.ends ?? p.expires), text: unwrap(p.description), advice: unwrap(p.instruction), by: p.senderName ?? "National Weather Service" }));
  function readCanada(answer, now = Date.now()) {
    const seen = new Set(), up = s => s && s[0].toUpperCase() + s.slice(1);
    return (answer.features ?? []).flatMap(({ properties: p }) => {
      const until = when(p.event_end_datetime) ?? when(p.expiration_datetime), key = p.alert_name_en + p.alert_text_en;
      if (seen.has(key) || when(p.expiration_datetime) < now || /ended|cancel/i.test(p.status_en ?? "")) return [];
      seen.add(key);
      return [{ title: up(p.alert_name_en ?? "Alert"), headline: "", hard: CANADA[(p.risk_colour_en ?? "").toLowerCase()] ?? (p.alert_type === "warning" ? 3 : p.alert_type === "watch" ? 2 : 1), from: when(p.validity_datetime), until, text: (p.alert_text_en ?? "").trim(), advice: "", by: "Environment Canada" }];
    });
  }
  // The US texts break their lines at a fixed width; only empty lines and lists are meant
  const unwrap = s => (s ?? "").replace(/\r/g, "").replace(/([^\n])\n(?!\n|\s*[*•-])/g, "$1 ").replace(/ {2,}/g, " ").trim();
  const sorted = list => list.sort((a, b) => b.hard - a.hard || (a.from ?? 0) - (b.from ?? 0));

  // Wind and temperature in the reader's units
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const units = metric => ({ temp: f => Math.round(metric ? (f - 32) / 1.8 : f) + "°", degree: metric ? "°C" : "°F", wind: k => Math.round(k * (metric ? 1.852 : 1.15078)), speed: metric ? "km/h" : "mph", height: f => metric ? Math.round(f * .3048).toLocaleString("en") + " m" : Math.round(f).toLocaleString("en") + " ft", sees: m => metric ? +(m * 1.609).toFixed(1) + " km" : +m.toFixed(1) + " mi" });
  const compass = d => COMPASS[Math.round(d / 22.5) % 16];

  root.weather = { cloudTops, topColor: top, satellite, satelliteTimes, readSpans, side, radar, strength, shade, tint, squares, near, apart, bolts, SHADES, uncovered, lightning, warnings, anyWarnings, layerTimes, RAINS, rainModel, rainCoverages, rainShare, rainAmounts, rainPicture, fileList, newestFiles, readHail, readTotals, hailPicture, beyond, depthCoverages, depthPicture, snow, times, readTimes, frames, iso, networks, network, readStations, skies, atPoint, readUS, readCanada, sorted, units, compass, unwrap };
})(globalThis);
