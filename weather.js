// High Route: reading the weather services. No page parts in here, so that the tests can run it without a browser.
(root => {
  const GEOMET = "https://geo.weather.gc.ca/geomet", NOAA = "https://mapservices.weather.noaa.gov/", LIGHTNING = "https://nowcoast.noaa.gov/geoserver/lightning_detection/ows";
  const RADAR = { type: { layer: "Radar_1km_SfcPrecipType", style: "SfcPrecipType_Dis", cover: "Radar-Coverage_SfcPrecipType-Inverted" }, rate: { layer: "RADAR_1KM_RRAI", style: "Radar-Rain_Dis-14colors", cover: "RADAR_COVERAGE_RRAI.INV" } };
  const get = (base, q) => base + "?" + new URLSearchParams(q);
  // view: { box: [west, south, east, north] in web map meters, size: [width, height] }
  const wms = (base, layer, view, more = {}) => get(base, { service: "WMS", version: "1.3.0", request: "GetMap", crs: "EPSG:3857", bbox: view.box.map(Math.round), width: view.size[0], height: view.size[1], format: "image/png", transparent: "true", layers: layer, styles: "", ...more });
  const radar = (kind, view, time) => wms(GEOMET, RADAR[kind].layer, view, { styles: RADAR[kind].style, time });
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
    const [from, to, step] = text.split("/"), every = /PT(\d+)M/.exec(step)?.[1] * 60000, out = [];
    if (!every) return [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += every) out.push(t);
    return out;
  }
  // At most so many of them, evenly spaced over the last so many hours and ending with the newest
  function frames(all, hours, most = 11) {
    const last = all.at(-1), recent = all.filter(t => t >= last - hours * 3600e3), skip = Math.max(1, Math.ceil((recent.length - 1) / (most - 1)));
    return recent.filter((t, i) => (recent.length - 1 - i) % skip === 0);
  }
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

  root.weather = { radar, uncovered, lightning, warnings, anyWarnings, times, readTimes, frames, iso, networks, network, readStations, skies, atPoint, readUS, readCanada, sorted, units, compass, unwrap };
})(globalThis);
