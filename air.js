// Air quality and wildfire smoke: the US air quality index, where the numbers come from, and how they are colored. Nothing here touches the page
globalThis.air = (() => {
  "use strict";
  const HOUR = 36e5, LEVELS = [[0, "Good", "#00e400"], [51, "Moderate", "#ffff00"], [101, "Unhealthy for sensitive groups", "#ff7e00"], [151, "Unhealthy", "#ff0000"], [201, "Very unhealthy", "#8f3f97"], [301, "Hazardous", "#7e0023"]];   // the EPA's
  const levelOf = aqi => LEVELS.findLastIndex(([from]) => Math.round(aqi) >= from);
  // The index by the EPA's steps of 2024: fine particles in µg/m³, ozone in ppb
  const PM = [[0, 0], [9, 50], [35.4, 100], [55.4, 150], [125.4, 200], [225.4, 300], [325.4, 500]], OZONE = [[0, 0], [54, 50], [70, 100], [85, 150], [105, 200], [200, 300]];
  const index = (steps, v) => { if (!(v >= 0)) return NaN; let i = 1; while (i < steps.length - 1 && v > steps[i][0]) i++; const [a, p] = steps[i - 1], [b, q] = steps[i]; return Math.min(500, p + (v - a) / (b - a) * (q - p)) };
  const both = (pm, ozone) => { const a = index(PM, pm), b = index(OZONE, ozone); return a !== a ? b : b !== b ? a : Math.max(a, b) };
  /** The EPA's NowCast: the last 12 hours, of which the newest count more the faster the air changes. list: newest first, null where unknown */
  function nowCast(list) {
    const part = list.slice(0, 12), known = part.filter(v => v !== null && v !== undefined); if (part.slice(0, 3).filter(v => v !== null && v !== undefined).length < 2) return null;
    const most = Math.max(...known), w = most > 0 ? Math.max(.5, Math.min(...known) / most) : 1; let sum = 0, all = 0; part.forEach((v, i) => { if (v !== null && v !== undefined) { sum += v * w ** i; all += w ** i } }); return sum / all;
  }

  // ---- The forecast for places, from Open-Meteo (Copernicus, 5 days)
  const along = list => "https://air-quality-api.open-meteo.com/v1/air-quality?" + new URLSearchParams({ latitude: list.map(p => p.lat.toFixed(4)).join(), longitude: list.map(p => p.lon.toFixed(4)).join(), hourly: "pm2_5,us_aqi_ozone,us_aqi_pm10", past_days: 1, forecast_days: 7, timeformat: "unixtime" });
  /** The index by hour: Map of time to number. Hours without fine particles are left out, as the rest alone would look too good */
  function read(a) {
    const { time, pm2_5: pm, us_aqi_ozone: ozone, us_aqi_pm10: coarse } = a.hourly, out = new Map();
    time.forEach((t, i) => { if (pm[i] === null) return; const c = nowCast(pm.slice(Math.max(0, i - 11), i + 1).reverse()); if (c !== null) out.set(t * 1000, Math.round(Math.max(index(PM, c), ozone?.[i] ?? 0, coarse?.[i] ?? 0))) }); return out;
  }
  const join = (hours, by) => { for (const h of hours) h.aqi = by?.get(h.t) ?? null; return hours };

  // ---- Measured now: the EPA's AirNow, as areas of one level. px: degrees in a pixel
  const measured = (b, px) => "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/AirNowLatestContoursCombined/FeatureServer/0/query?" + new URLSearchParams({ where: "1=1", outFields: "gridcode,Timestamp", geometry: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(3)).join(), geometryType: "esriGeometryEnvelope", inSR: 4326, outSR: 4326, maxAllowableOffset: px.toFixed(5), geometryPrecision: 4, f: "geojson" });
  function areas(a) {   // { time, list: [{ level: 0 to 5, polygons }] }, the worst last
    if (!Array.isArray(a.features)) throw Error("air"); const list = a.features.filter(f => f.geometry && f.properties.gridcode >= 1 && f.properties.gridcode <= 6).map(({ geometry: g, properties: p }) => ({ level: p.gridcode - 1, time: p.Timestamp, polygons: g.type === "Polygon" ? [g.coordinates] : g.coordinates })).sort((x, y) => x.level - y.level);
    return { time: list.length ? Math.max(...list.map(s => s.time)) : null, list };
  }

  // ---- Colors. Smoke in mg over each m², through the whole height of the air
  const SMOKE = [[4, "#d9c7a8"], [10, "#c9a878"], [25, "#b08050"], [50, "#8d5836"], [100, "#673826"], [250, "#3c1c18"]], rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), fog = SMOKE.map(([v, c]) => [v, rgb(c)]), tones = LEVELS.map(l => rgb(l[2]));
  const quality = v => v === v ? [...tones[levelOf(v)], levelOf(v) ? 1 : .2] : null;   // good air is faint
  function haze(v) { if (!(v >= 2)) return null; let i = 0; while (i < fog.length - 2 && v >= fog[i + 1][0]) i++; const f = Math.min(1, Math.max(0, (v - fog[i][0]) / (fog[i + 1][0] - fog[i][0]))); return [...fog[i][1].map((c, k) => c + (fog[i + 1][1][k] - c) * f), Math.min(1, (v - 2) / 4)] }
  return { HOUR, LEVELS, SMOKE, BAD: [101, 151], levelOf, index, PM, OZONE, both, nowCast, along, read, join, measured, areas, quality, haze };
})();
