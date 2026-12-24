// When Open-Meteo refuses or fails: the National Weather Service's forecast (US only, about 7 days), given in Open-Meteo's own form so that its readers need not know.
// Also its forecast of blowing snow, which Open-Meteo does not have.
// The same file serves High Route and Road Ahead. No page parts here, so that Node can test it.
globalThis.backup = (() => {
  const HOUR = 36e5, REST = 30 * 6e4, squares = new Map(); let until = 0;
  /** "2026-12-24T04:00:00+00:00/P1DT2H": from and until */
  const span = s => { const [a, b] = s.split("/"), m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(b), from = Date.parse(a); return [from, from + ((+m[1] || 0) * 24 + (+m[2] || 0) + (+m[3] || 0) / 60) * HOUR] };
  const FALLS = [["thunderstorms", [95, 95, 95]], ["freezing_rain", [66, 66, 67]], ["sleet", [66, 66, 67]], ["freezing_drizzle", [56, 56, 57]], ["snow_showers", [85, 85, 86]], ["snow", [71, 73, 75]], ["rain_showers", [80, 81, 82]], ["rain", [61, 63, 65]], ["drizzle", [51, 53, 55]]];
  /** The weather's number, as Open-Meteo writes it. What only may fall counts where an amount is forecast */
  function code(list, sky, water, snow) {
    let best = null; for (const w of list ?? []) { const k = FALLS.findIndex(f => f[0] === w.weather), sure = !/chance|isolated|scattered/.test(w.coverage ?? ""); if (k < 0 || !sure && water < .05 && snow <= 0) continue; if (!best || k < best.k) best = { k, hard: /light/.test(w.intensity ?? "") ? 0 : /heavy/.test(w.intensity ?? "") ? 2 : 1 } }
    if (best) return FALLS[best.k][1][best.hard]; if (snow > 0) return snow >= 1.5 ? 75 : snow >= .5 ? 73 : 71; if (water >= .1) return water >= 4 ? 65 : water >= 1.5 ? 63 : 61;
    if ((list ?? []).some(w => /fog/.test(w.weather ?? ""))) return 45; return sky === null ? null : sky >= 88 ? 3 : sky >= 45 ? 2 : sky >= 13 ? 1 : 0;
  }
  /** A square's forecast by the hour. An amount belongs to the hour before its time; h: the place's height in meters, as a square of 2.5 km can lie higher or lower */
  function read(answer, h = null) {
    const p = answer.properties, own = p.elevation?.value ?? null, parts = k => (p[k]?.values ?? []).map(v => [...span(v.validTime), v.value]).filter(v => v[2] !== null), temps = parts("temperature"); if (!temps.length) throw Error("no forecast");
    const from = Math.ceil(temps[0][0] / HOUR) * HOUR, n = Math.min(400, Math.round((temps.at(-1)[1] - from) / HOUR)), time = Array.from({ length: n }, (_, i) => from + i * HOUR);
    const at = (k, by = v => v) => { const l = parts(k), out = Array(n).fill(null); for (const [a, b, v] of l) for (let i = Math.max(0, Math.ceil((a - from) / HOUR)); i < n && time[i] < b; i++) out[i] = by(v); return out };
    const sum = k => { const out = Array(n).fill(0); for (const [a, b, v] of parts(k)) { const each = v / Math.max(1, (b - a) / HOUR); for (let i = Math.max(0, Math.round((a - from) / HOUR) + 1); i < n && time[i] <= b; i++) out[i] += each } return out };
    const higher = h !== null && Number.isFinite(h) && own !== null ? (own - h) * .0065 : 0, sky = at("skyCover"), water = sum("quantitativePrecipitation"), snow = sum("snowfallAmount").map(v => v / 10), words = at("weather"), knots = v => v / 1.852;
    return { nws: true, blow: blowing(answer), elevation: h ?? own, hourly: { time: time.map(t => t / 1000), temperature_2m: at("temperature", v => (v + higher) * 1.8 + 32), precipitation: water, snowfall: snow, weather_code: time.map((_, i) => code(words[i], sky[i], water[i], snow[i])), wind_speed_10m: at("windSpeed", knots), wind_gusts_10m: at("windGust", knots), wind_direction_10m: at("windDirection"),
      thunderstorm_probability: at("probabilityOfThunder"), cloud_cover: sky, relative_humidity_2m: at("relativeHumidity"), visibility: at("visibility") } };
  }
  /** Blowing snow, apart from the weather's number, as it can come with a clear sky: { until: where the forecast ends, list: [[from, until, level 1 to 3, sure, meters one can see or null]] } */
  function blowing(answer) {
    const all = (answer.properties.weather?.values ?? []).map(v => [span(v.validTime), v.value ?? []]); if (!all.length) return null; const list = [];
    for (const [[a, b], v] of all) for (const w of v) { if (w.weather !== "blowing_snow") continue; const far = w.visibility?.value ?? null, see = far === null ? null : far * (/km$/.test(w.visibility.unitCode ?? "") ? 1000 : 1), sure = !/chance|isolated|scattered/.test(w.coverage ?? ""); list.push([a, b, !sure ? 1 : see !== null && see <= 410 ? 3 : see !== null && see <= 1610 || /widespread|definite|numerous|frequent/.test(w.coverage ?? "") || /heavy/.test(w.intensity ?? "") ? 2 : 1, sure, see]) }
    return { until: all.at(-1)[0][1], list };
  }
  const short = v => String(+v.toFixed(4)), twice = (u, get) => get(u).catch(() => new Promise(f => setTimeout(f, 700)).then(() => get(u)));
  /** The square that a place lies in */
  async function squareOf(lat, lon, once) { const key = `${short(lat)},${short(lon)}`; if (!squares.has(key)) { const to = (await once(`https://api.weather.gov/points/${key}`)).properties?.forecastGridData; if (!/^https:\/\/api\.weather\.gov\/gridpoints\//.test(to ?? "")) throw Error("no forecast"); squares.set(key, to) } return squares.get(key) }
  /** blowing() for each place, null where the service has no forecast */
  async function blowingAt(places, get) {
    const got = new Map(), out = Array(places.length).fill(null), once = u => { if (!got.has(u)) got.set(u, twice(u, get)); return got.get(u) }; let next = 0;
    const work = async () => { while (next < places.length) { const i = next++; try { out[i] = blowing(await once(await squareOf(places[i].lat, places[i].lon, once))) } catch {} } }; await Promise.all(Array.from({ length: Math.min(6, places.length) }, work)); return out;
  }
  /** The answer to a question for Open-Meteo. get(url) gives JSON. Fails if one of the places is outside the US */
  async function answer(url, get) {
    const q = new URL(url).searchParams, list = k => q.get(k)?.split(",").map(Number), lat = list("latitude"), lon = list("longitude"), high = list("elevation"), got = new Map(), out = []; let next = 0;
    const once = u => { if (!got.has(u)) got.set(u, twice(u, get)); return got.get(u) };
    const work = async () => { while (next < lat.length) { const i = next++; out[i] = read(await once(await squareOf(lat[i], lon[i], once)), high?.[i]) } };
    await Promise.all(Array.from({ length: Math.min(6, lat.length) }, work)); return out.length > 1 ? out : out[0];
  }
  const wanted = url => url.startsWith("https://api.open-meteo.com/v1/forecast?") && url.includes("wind_speed_10m");
  /** Asks Open-Meteo, and the National Weather Service where that fails: for the next half hour in the other order */
  async function through(url, main, get, now = Date.now()) {
    if (now < until) try { return await answer(url, get) } catch { return main() }
    try { const a = await main(); until = 0; return a } catch (e) { let a; try { a = await answer(url, get) } catch { throw e } until = now + REST; return a }
  }
  return { span, code, read, blowing, blowingAt, answer, wanted, through };
})();
