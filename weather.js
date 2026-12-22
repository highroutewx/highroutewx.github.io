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
  const SHADES = Object.fromEntries(Object.entries({ rain: ["#cdfac6", "#5fe05f", "#00b400", "#007a00", "#004a00"], mix: ["#f3daf5", "#d58be0", "#b04cc2", "#84189a", "#540868"], snow: ["#d3f6fa", "#7fd6f4", "#3f9df2", "#1f50ea", "#1c0fa8"], freezing: ["#ffe0dd", "#ffa79f", "#ff5a4c", "#e81505", "#980000"], hail: ["#ffc107"] })
    .map(([k, stops]) => { const s = stops.map(rgb); return [k, Array.from({ length: LEVELS }, (_, i) => { const at = (i / (LEVELS - 1)) ** .7 * (s.length - 1), n = Math.min(Math.floor(at), Math.max(0, s.length - 2)), f = s.length > 1 ? at - n : 0; return s[n].map((v, c) => Math.round(v + ((s[n + 1] ?? s[n])[c] - v) * f)) })] }));
  // The colors of the type picture: [color, type, level where the other picture has none]
  const TYPES = [["#7fe0ec", "snow", 0], ["#47a5f1", "snow", 6], ["#0000e1", "snow", 10], ["#e1bee7", "mix", 0], ["#c46dd3", "mix", 6], ["#9b26ad", "mix", 10], ["#9bfe9b", "rain", 0], ["#00cc00", "rain", 6], ["#008000", "rain", 10], ["#ffc107", "hail", 0], ["#ffccc9", "freezing", 0], ["#ff2010", "freezing", 7]].map(([c, ...t]) => [rgb(c), ...t]);
  const STRENGTHS = ["#99ccff", "#0099ff", "#00ff66", "#00cc00", "#009900", "#006600", "#ffff00", "#ffcc00", "#ff9900", "#ff6600", "#ff0000", "#ff0099", "#9933cc", "#660099"].map((c, i) => [rgb(c), i]);
  function nearest(list) { const known = new Map(); return (r, g, b) => { const key = r << 16 | g << 8 | b; let got = known.get(key); if (!got) { let best = Infinity; for (const x of list) { const [[R, G, B]] = x, d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2; if (d < best) { best = d; got = x } } known.set(key, got) } return got } }
  const typeOf = nearest(TYPES), strengthOf = nearest(STRENGTHS);
  // Recolors the pixels of a type picture (red, green, blue, opacity) with those of the strength picture, or null
  function shade(type, strong) {
    for (let i = 0; i < type.length; i += 4) {
      if (!type[i + 3]) continue;
      const [, kind, level] = typeOf(type[i], type[i + 1], type[i + 2]), c = SHADES[kind][strong?.[i + 3] ? strengthOf(strong[i], strong[i + 1], strong[i + 2])[1] : level];
      type[i] = c[0]; type[i + 1] = c[1]; type[i + 2] = c[2];
    }
  }
  const uncovered = (kind, view, time) => wms(GEOMET, RADAR[kind].cover, view, { styles: "Radar-Coverage_Inv-LightGray", time });
  const lightning = (view, time) => wms(LIGHTNING, "ldn_lightning_strike_density", view, { time });
  // Areas under a warning, drawn by each country's service. at: changes the address, so that the browser does not show an old picture
  const warnings = (view, at) => [
    get(NOAA + "eventdriven/rest/services/WWA/watch_warn_adv/MapServer/export", { bbox: view.box.map(Math.round), bboxSR: 3857, imageSR: 3857, size: view.size, format: "png32", transparent: true, layers: "show:0,1", f: "image", at }),
    wms(GEOMET, "Current-Alerts", view, { at })];
  // How to ask each country whether anything is in effect in the middle 80% of a view (its edges may only touch an area). To check a blank picture
  function anyWarnings({ box: [w, s, e, n] }) {
    const x = (e - w) / 10, y = (n - s) / 10, box = [w + x, s + y, e - x, n - y], lon = v => v / 20037508.34 * 180, lat = v => Math.atan(Math.sinh(v / 6378137)) * 180 / Math.PI;
    return [get(NOAA + "eventdriven/rest/services/WWA/watch_warn_adv/MapServer/1/query", { where: "1=1", geometry: box.map(Math.round), geometryType: "esriGeometryEnvelope", inSR: 3857, spatialRel: "esriSpatialRelIntersects", returnCountOnly: true, f: "json" }),
      get("https://api.weather.gc.ca/collections/weather-alerts/items", { f: "json", lang: "en", limit: 200, skipGeometry: true, bbox: [lon(box[0]), lat(box[1]), lon(box[2]), lat(box[3])].map(v => v.toFixed(3)) })];
  }
  const times = { radar: kind => get(GEOMET, { service: "WMS", version: "1.3.0", request: "GetCapabilities", layer: RADAR[kind].layer }), lightning: get(LIGHTNING, { service: "WMS", version: "1.3.0", request: "GetCapabilities" }) };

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
  // Rain and melted snow, from Canada's analysis of gauges, radar and a model. The detailed one ends near 41.7 degrees north in the west,
  // so it is used only where it covers the whole view. 24-hour totals end at 6 or 12 UTC: whichever is newer
  const DETAILED = [-14800000, 5140000, -6460000, 8390000];
  const rainLayers = ({ box }, hours) => { const fine = box[0] >= DETAILED[0] && box[1] >= DETAILED[1] && box[2] <= DETAILED[2] && box[3] <= DETAILED[3], name = `${fine ? "HRDPA-Prelim_2.5km" : "RDPA-Prelim_10km"}_Precip-Accum`; return hours === 6 ? [name + "6h"] : [name + "24h-T06Z", name + "24h-T12Z"] };
  const layerTimes = layer => get(GEOMET, { service: "WMS", version: "1.3.0", request: "GetCapabilities", layer });
  const rain = (layer, view, time) => wms(GEOMET, layer, view, { styles: "CAPA24-LINEAR", time });

  // Hail: the largest size that NOAA's radars suggest in the last hour or day (MRMS, lower 48 states), a compressed GRIB2 file with a PNG inside
  const HAIL = "https://noaa-mrms-pds.s3.amazonaws.com/", MIN_HAIL = 6.35;   // mm; smaller sizes are mostly noise
  function hailList(hours, now) {
    const name = `MESH_Max_${hours * 60}min_00.50`, [day, clock] = new Date(now - 3 * 3600e3).toISOString().replace(/[-:]/g, "").split("T");
    return get(HAIL, { "list-type": 2, prefix: `CONUS/${name}/`, "start-after": `CONUS/${name}/${day}/MRMS_${name}_${day}-${clock.slice(0, 6)}` });
  }
  const newestHail = xml => { const key = [...xml.matchAll(/<Key>([^<]+\.grib2\.gz)<\/Key>/g)].map(m => m[1]).sort().at(-1); if (!key) throw Error("no hail file"); return HAIL + key };
  // { time, cells: [[mm, west, south, east, north] in degrees, smallest first] }
  async function readHail(file) {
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
    // The rows are undone as they arrive, and only the cells with hail are kept: the whole grid would take 50 MB
    const least = Math.ceil((MIN_HAIL * scale.over - scale.from) / scale.by), cells = []; let row = new Uint8Array(wide), above = new Uint8Array(wide), filter = -1, x = 0, y = 0;
    const reader = open(data, "deflate").getReader();
    for (let got; !(got = await reader.read()).done;) {
      const v = got.value;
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
        for (let c = 0; c < grid.wide; c++) {
          const raw = deep === 1 ? row[c] : row[2 * c] << 8 | row[2 * c + 1];
          if (raw >= least) { const lon = grid.west + (c - .5) * grid.dx, lat = grid.north - (y - .5) * grid.dy; cells.push([(scale.from + raw * scale.by) / scale.over, lon, lat - grid.dy, lon + grid.dx, lat]) }
        }
        [row, above] = [above, row]; x = 0; y++; filter = -1;
      }
    }
    need(y === grid.high && x === 0, "rows");
    return { time, cells: cells.sort((a, c) => a[0] - c[0]) };
  }
  // Where those cells are on a picture of a view: [mm, x, y, width, height], at least 2 pixels wide
  function hailBoxes(cells, { box: [w, , e, n], size: [wide] }) {
    const k = wide / (e - w), px = lon => (lon / 180 * 20037508.34 - w) * k, py = lat => (n - Math.asinh(Math.tan(lat * Math.PI / 180)) * 6378137) * k;
    return cells.map(([mm, a, s, c, t]) => { const x = px(a), y = py(t); return [mm, x, y, Math.max(2, px(c) - x), Math.max(2, py(s) - y)] });
  }

  // Snow that has fallen: Snow Stake's layer, squares of 256 pixels up to zoom 7. A square that is not there has no snow, if its layer has an "ok" file
  const SNOW = "https://snowstake.github.io/", snow = { info: SNOW + "info.json", ok: hours => `${SNOW}values/past-${hours / 24}day/ok`, tile: (hours, { z, x, y }, v) => `${SNOW}tiles/past-${hours / 24}day/${z}/${x}/${y}.png?v=${encodeURIComponent(v)}`, zoom: 7 };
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

  root.weather = { radar, strength, shade, SHADES, uncovered, lightning, warnings, anyWarnings, rainLayers, layerTimes, rain, hailList, newestHail, readHail, hailBoxes, snow, times, readTimes, frames, iso, networks, network, readStations, skies, atPoint, readUS, readCanada, sorted, units, compass, unwrap };
})(globalThis);
