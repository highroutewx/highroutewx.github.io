// Run: node tests/test.js
const assert = require("assert"), fs = require("fs"), path = require("path");
(0, eval)(fs.readFileSync(path.join(__dirname, "../weather.js"), "utf8")); const W = weather;
const same = (a, b) => assert.deepStrictEqual(a, b);
// Times: a range with a step, a list, and nothing
const range = W.readTimes('<Dimension name="time" units="ISO8601" default="x">2026-12-22T03:00:00Z/2026-12-22T06:00:00Z/PT6M</Dimension>');
same([range.length, W.iso(range[0]), W.iso(range.at(-1))], [31, "2026-12-22T03:00:00Z", "2026-12-22T06:00:00Z"]);
same(W.readTimes('<Dimension name="time" units="x">2026-12-22T05:45:00.000Z,2026-12-22T05:30:00.000Z</Dimension>').map(W.iso), ["2026-12-22T05:30:00Z", "2026-12-22T05:45:00Z"]); same(W.readTimes("<x/>"), []);
for (const h of [1, 3]) { const f = W.frames(range, h); assert(f.length <= 11 && f.length >= 10); same(f.at(-1), range.at(-1)); same(new Set(f.slice(1).map((t, i) => t - f[i])).size, 1); assert(range.at(-1) - f[0] >= h * 3600e3 * .9) }
same(W.frames([5], 1), [5]);
same(W.readSpans("<Domain>2026-12-22T07:00:00Z/2026-12-22T07:20:00Z/PT10M,2026-12-22T07:50:00Z/2026-12-22T07:50:00Z/PT10M</Domain>").map(W.iso), ["07:00", "07:10", "07:20", "07:50"].map(t => `2026-12-22T${t}:00Z`)); same(W.readSpans("<Domain></Domain>"), []); same([W.side([-14e6, 0, -12e6, 1]), W.side([-11e6, 0, -9e6, 1])], ["West", "East"]);
// Airport reports in words; remarks and times are not weather
same(W.skies("CYZH 220536Z AUTO 27007KT 9SM -SN CLR M12/M14 A2990 RMK SLP174"), "Light snow, clear");
same(W.skies("KDEN 220553Z 18008G20KT 10SM FEW020 BKN050 OVC090 14/08 A2974 RMK AO2 TSB05"), "Overcast");
same(W.skies("KX 220553Z 18008KT 1SM +TSRA BR VV002 14/08 A2974"), "Heavy thunderstorm with rain, mist, sky hidden");
same(W.skies("KX 220553Z 00000KT 1/4SM FZFG VCSH M03/M03 A3000"), "Freezing fog, showers nearby"); same(W.skies("KX 220553Z 00000KT BLSN -SHSN"), "Blowing snow, light snow showers"); same(W.skies(null), "");
// Stations: old ones, unknown values and doubles are left out
const now = Date.parse("2026-12-22T06:00:00Z"), row = o => ({ properties: { station: "A", name: "ASPEN/SARDY  FIELD", network: "CO_ASOS", utc_valid: "2026-12-22T05:40:00Z", tmpf: 20, sknt: 5, gust: 3, raw: "KASE 220540Z -SN BR", ...o }, geometry: { coordinates: [-105, 40] } });
const got = W.readStations({ features: [row({}), row({ utc_valid: "2026-12-22T03:00:00Z" }), row({ tmpf: null }), row({ tmpf: 999 }), row({ station: "D", name: "070E23905RWS1RHS - 0.2 mi E of S", network: "CO_RWIS", tmpf: 0, sknt: null }), { ...row({}), geometry: null }] }, now);
same(got.map(s => [s.id, s.temp, s.wind, s.gust, s.name, s.sky, s.kind]), [["A", 20, 5, null, "Aspen/Sardy Field", "Light snow, mist", "Airport"], ["D", 0, null, null, "0.2 mi E of S", "", "Road station"]]);
same(W.networks([-106, 39, -105.5, 39.5], 5), null); same(W.networks([-106, 39, -105.5, 39.5], 6), ["CO_ASOS"]); same(W.networks([-106, 39, -105.5, 39.5], 9), ["CO_ASOS", "CO_RWIS", "CO_DCP"]); same(W.networks([-73, 47, -72, 48], 9), ["CA_QC_ASOS", "CA_PQ_DCP"]);
// Warnings
const ca = p => ({ properties: { alert_name_en: "snowfall warning", alert_text_en: "a", alert_type: "warning", expiration_datetime: "2026-12-22T13:00:00Z", status_en: "issued", risk_colour_en: "orange", ...p } });
same(W.readCanada({ features: [ca({}), ca({}), ca({ alert_text_en: "b", status_en: "ended" }), ca({ alert_text_en: "c", expiration_datetime: "2026-12-22T05:00:00Z" })] }, now).map(w => [w.title, w.hard]), [["Snowfall warning", 3]]);
const us = W.readUS({ features: [{ properties: { event: "Wind Advisory", severity: "Moderate", description: "Gusts to\n50 mph.\n\n* WHERE...Hills\nand peaks.", instruction: null, expires: "2026-12-22T10:00:00-07:00", ends: null } }] })[0];
same([us.text, us.advice, us.until, us.hard], ["Gusts to 50 mph.\n\n* WHERE...Hills and peaks.", "", Date.parse("2026-12-22T17:00:00Z"), 2]);
same(W.sorted([{ hard: 1 }, { hard: 4 }, { hard: 2 }]).map(w => w.hard), [4, 2, 1]);
const any = W.anyWarnings({ box: [-12050000, 4550000, -11050000, 5550000] }).map(u => new URL(u).searchParams);
same(any[0].get("geometry"), "-11950000,4650000,-11150000,5450000"); const [w, s, e, n] = any[1].get("bbox").split(",").map(Number); assert(Math.abs(w + 107.348) < .01 && Math.abs(s - 38.49) < .1 && e > w && n > s && n < 45);
// Radar shades: the type gives the hue, the other picture the strength; without it the service's own level counts
const px = (...c) => new Uint8ClampedArray(c.flatMap(h => h ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).concat(255) : [0, 0, 0, 0])), first = px("#7fe0ec", "#80e0ea", "#7fe0ec", null, "#00cc00");
const drawn = W.shade(first, px("#99ccff", "#ffff00", null, "#ff0000", "#660099"), 5, 1, 5, 1, false);   // as many pixels as squares: each keeps its own value
same([...drawn], [...W.SHADES.snow[0], 255, ...W.SHADES.snow[6], 255, ...W.SHADES.snow[0], 255, 0, 0, 0, 0, ...W.SHADES.rain[13], 255].map(Math.round));
same([...W.shade(px("#0000e1", "#ffc107"), null, 2, 1, 2, 1, false)], [...W.SHADES.snow[10], 255, ...W.SHADES.hail[0], 255].map(Math.round));
{ // Drawn larger: a small strong cell keeps its peak and gets a weaker rim; rain beside snow never gives a third color family; an empty map stays empty
  const w = 7, wide = 70, t = px(...Array.from({ length: 49 }, (_, i) => i === 24 ? "#008000" : null)), f = px(...Array.from({ length: 49 }, (_, i) => i === 24 ? "#ff0000" : null)), big = W.shade(t, f, w, w, wide, wide), at = (x, y) => [...big.slice((y * wide + x) * 4, (y * wide + x) * 4 + 4)];
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); assert(far(at(35, 35), W.SHADES.rain[10]) < 12, String(at(35, 35))); assert(at(35, 26)[3] > 0 && far(at(35, 26), W.SHADES.rain[10]) > 60); same(at(3, 3), [0, 0, 0, 0]);
  const two = W.shade(px("#008000", "#0000e1"), px("#006600", "#006600"), 2, 1, 40, 4); for (let i = 0; i < two.length; i += 4) assert(Math.min(far(two.slice(i, i + 3), W.SHADES.rain[5]), far(two.slice(i, i + 3), W.SHADES.snow[5])) < 14);
  same([...W.shade(px("#00cc00", "#7fe0ec", "#00cc00"), px("#ff0000", "#ff0000", "#ff0000"), 3, 1, 3, 1, false, px("#00ff66", "#00ff66", null))], [...W.SHADES.rain[2], 255, ...W.SHADES.snow[10], 255, ...W.SHADES.rain[0], 255].map(Math.round));   // rain by the rain rate, snow by the snow rate
  assert(W.shade(px(null, null), null, 2, 1, 9, 9).every(v => v === 0)); assert(W.shade(null, px("#ff0000"), 1, 1, 2, 2)[0] === 255);
  same(W.squares({ box: [0, 0, 100000, 50000], size: [900, 700] }), [100, 50]); same(W.squares({ box: [0, 0, 9e6, 5e6], size: [900, 700] }), [900, 700]);
  const field = new Uint8ClampedArray(100 * 100 * 4); field.set([255, 255, 204, 255], (10 * 100 + 10) * 4); field.set([255, 0, 255, 255], (80 * 100 + 80) * 4); same(W.bolts(field, 100, 100).map(b => [b.n, b.x, b.y]), [[11, 80, 80], [1, 10, 10]]);
  const seen = zoom => { const half = 156543.034 / 2 ** zoom * 200; return { box: [-half, -half, half, half], size: [400, 400] } }; same([5, 7, 9, 11, 13].map(z => +W.near(seen(z)).toFixed(2)), [0, 0, .5, 1, 1]); same([7, 9, 11, 13].map(z => Math.round(W.apart(seen(z)))), [30, 57, 84, 262]) }
for (const k of ["rain", "mix", "snow", "freezing"]) assert(new Set(W.SHADES[k].map(String)).size === 14);
// Recent rain, snow and hail
same(W.readTimes('<Dimension name="time">2026-12-20T12:00:00Z/2026-12-21T12:00:00Z/PT24H</Dimension>').length, 2);
// Rain: what the model is asked for, fine where it reaches; the share that is rain; the picture's amounts
{ const at = (a, b, c, d) => { const m = v => v / 180 * 20037508.34, y = v => Math.asinh(Math.tan(v * Math.PI / 180)) * 6378137; return [m(a), y(b), m(c), y(d)] }, end = Date.UTC(2026, 11, 22, 16), now = end + 3600e3, ask = (box, h) => W.rainModel({ box: at(...box) }, h, end, now), clock = t => W.iso(t).slice(5, 13);
  const north = ask([-122, 46, -120, 48], 3), south = ask([-108, 37, -106, 39], 3); same([north.cell, clock(north.run), clock(north.end), north.layers[0]], [2500, "12-22T12", "12-22T16", "HRDPS.CONTINENTAL.DIAG_RN_PT3H"]); same([south.cell, clock(south.end), south.layers[1]], [10000, "12-22T15", "RDPS_10km_Precip-Accum3h"]); same(clock(ask([-122, 46, -120, 48], 24).run), "12-21T12"); same(ask([-125, 25, -70, 50], 3).cell, 10000); same(ask([-80, 43, -75, 46], 3).cell, 2500);
  same([[2, 4, -5], [0, 0, 5], [0, 0, 1], [.1, .2, -3], [5, 4, 9]].map(a => W.rainShare(...a)), [.5, 1, .5, 0, 1]);
  const v = { box: at(-100, 40, -99, 41), size: [40, 40] }, cells = (code) => ({ wide: 400, high: 400, west: -101.5, north: 42.5, dx: .01, dy: .01, cells: new Uint8Array(160000).fill(code) }), model = (rain, all, temp) => ({ cols: 4, rows: 4, rain: new Float32Array(16).fill(rain), all: new Float32Array(16).fill(all), temp: new Float32Array(16).fill(temp) }), middle = (g, m) => +W.rainAmounts(g, m, v)[820].toFixed(2);
  same([middle(cells(64), model(4, 4, 9)), middle(cells(64), model(1, 4, 0)), middle(cells(64), model(0, 4, -9)), middle(cells(255), model(3, 4, 1)), middle(cells(0), model(3, 4, 1))], [16, 4, 0, 3, 0]);   // measured, half snow, all snow, not measured, dry
  const p = W.rainPicture(cells(64), model(4, 4, 9), v); same([...p.slice(3280, 3284)], [11, 132, 32, 165]); }
assert(new URL(W.fileList("hail", 1, Date.UTC(2026, 11, 22, 1))).searchParams.get("start-after").endsWith("/20261221/MRMS_MESH_Max_60min_00.50_20261221-210000"));
{ const list = (...times) => times.map(t => `<Key>a/M_${t}.grib2.gz</Key>`).join(""); same(W.newestFiles("hail", 1, list("20261222-010000", "20261222-020000")).map(u => u.slice(-24)), ["M_20261222-020000.grib2.gz".slice(-24)]);
  same(W.newestFiles("hail", 3, list("20261221-235800", "20261222-000000", "20261222-010000", "20261222-020000")).map(u => u.slice(-15, -9)), ["020000", "010000", "000000"]); assert.throws(() => W.newestFiles("hail", 3, list("20261222-020000"))); assert.throws(() => W.newestFiles("rain", 3, "<x/>")) }
// Hail: a block of cells keeps its color inside and has none beyond its edge; the largest size counts where cells share a pixel
{ const m = v => v / 180 * 20037508.34, y = v => Math.asinh(Math.tan(v * Math.PI / 180)) * 6378137, steps = [[6, [1, 1, 1]], [25, [2, 2, 2]]], at = (p, x, r, w) => [...p.slice((r * w + x) * 4, (r * w + x) * 4 + 4)], cells = []; for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) cells.push([30, -100 + c * .01, 39.99 - r * .01, -99.99 + c * .01, 40 - r * .01]);
  const near = W.hailPicture(cells, { box: [m(-100.1), y(39.8), m(-99.8), y(40.1)], size: [90, 90] }, steps); same([at(near, 45, 45, 90), at(near, 5, 5, 90), at(near, 45, 70, 90)], [[2, 2, 2, 165], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const far = W.hailPicture([[7, -100, 39.99, -99.99, 40], ...cells.slice(1)], { box: [m(-105), y(35), m(-95), y(45)], size: [100, 100] }, steps); same([Math.max(...far), far.filter(v => v === 165).length > 0], [165, true]); same(Math.max(...W.hailPicture([], { box: [0, 0, 1, 1], size: [2, 2] }, steps)), 0) }
// Units and wind directions
same([W.units(true).temp(14), W.units(false).temp(-3.6), W.units(true).wind(10), W.units(false).wind(10)], ["-10°", "-4°", 19, 12]); same([0, 359, 45, 200].map(W.compass), ["N", "N", "NE", "SSW"]);
// ---- Forecast
(0, eval)(fs.readFileSync(path.join(__dirname, "../air.js"), "utf8")); (0, eval)(fs.readFileSync(path.join(__dirname, "../forecast.js"), "utf8")); const F = forecast, H = F.HOUR, near = (a, b, d) => assert(Math.abs(a - b) <= d, `${a} is not near ${b}`);
// Places on the blend's two maps, checked against GDAL
const CONUS = { cols: 2345, rows: 1597, step: [2539.703, 2539.703], tie: [0, 0, 0, -3272421.46, 3790842.11] }, ALASKA = { cols: 1649, rows: 1105, step: [2976.56, 2976.56], tie: [0, 0, 0, -2620872.33, -1522470.84] };
const place = (area, grid, lat, lon) => { const p = F.places(area, grid, { cols: 1, rows: 1, lons: [lon], lats: [lat] }); return [Math.round(p.y[0]), Math.round(p.x[0])] };
same(place("conus", CONUS, 39.64, -105.87), [829, 909]); same(place("conus", CONUS, 51.18, -115.57), [253, 655]); same(place("conus", CONUS, 39.64, -465.87), [829, 909]); same(place("alaska", ALASKA, 61.2, -149.5), [513, 889]); same(place("alaska", ALASKA, 58.3, -134.4), [580, 1185]);
assert(!F.places("conus", CONUS, { cols: 1, rows: 1, lons: [-120], lats: [65] }).any); assert(!F.places("alaska", ALASKA, { cols: 1, rows: 1, lons: [30], lats: [-65] }).any);
// Packed numbers: the example of the TIFF specification, and a cut file
same([...F.lzw(Uint8Array.from([0x80, 0x01, 0xe0, 0x40, 0x80, 0x44, 0x08, 0x0c, 0x06, 0x80, 0x80]), 15)].slice(0, 1), [7]); assert.throws(() => F.lzw(Uint8Array.from([0x80, 0x01]), 50));
// Steps: every hour to 36 hours after the run, then every 6; what a step covers changes with them
const run = Date.parse("2026-12-22T00:00:00Z"), steps = F.steps(run, run + 7.2 * H); same([steps[0], steps[28], steps[29], steps.at(-1)].map(t => (t - run) / H), [8, 36, 42, 264]); same([F.span(run, run + 36 * H), F.span(run, run + 42 * H)], [1, 6]); same(F.steps(run, run + 40 * H).slice(0, 2).map(t => (t - run) / H), [42, 48]);
same([...F.fileTimes("<Key>blendv5.1/conus/2026/12/22/0000/temp/blendv5.1_conus_temp_2026-12-22T00:00_2026-12-22T01:00.tif</Key><Key>x/readme.txt</Key>").keys()], [run + H]); same(F.versions("<Prefix>blendv4.3/</Prefix><Prefix>blendv5.1/</Prefix><Key>index.html</Key>"), ["blendv5.1/", "blendv4.3/"]);
// Rain, mix, snow, freezing rain
same([F.kindOf(.1, 0, 0, 45), F.kindOf(.1, .3, 0, 34), F.kindOf(.1, 1, 0, 33), F.kindOf(.02, 0, 0, 32), F.kindOf(.2, 0, .1, 30)], [0, 1, 2, 2, 3]);
// Along the edge the two sources change gradually; beyond it only the other one counts
const edge = Float32Array.from([1, .5, 0]), blend = { edge, values: [Float32Array.from([10, 10, NaN])] }; same([...F.join("temp", [blend], [Float32Array.from([20, 20, 20])], 3)[0]], [10, 15, 20]); same([...F.join("temp", [blend], null, 3)[0]], [10, 10, NaN]);
// Outlooks: with and without words and hours
const square = { type: "Polygon", coordinates: [[[-100, 30], [-90, 30], [-90, 40], [-100, 40], [-100, 30]]] }, shape = (properties, day, kind = "storms") => F.readOutlook({ features: [{ geometry: square, properties }] }, day, kind);
const one = shape({ dn: 4, label: "SLGT", label2: "Slight Risk", fill: "#fff", stroke: "#000", valid: "202612221200", expire: "202612231200" }, 1); same([one[0].title, W.iso(one[0].from), W.iso(one[0].until)], ["Slight risk of severe storms", "2026-12-22T12:00:00Z", "2026-12-23T12:00:00Z"]);
const far = shape({ dn: 15, idp_source: "day5otlk_20261221_2130_prob" }, 5); same([far[0].title, W.iso(far[0].from)], ["15% chance of severe storms", "2026-12-25T12:00:00Z"]); same(shape({ dn: 0, idp_source: "day5otlk_20261221_2130_prob" }, 5), []); same(shape({ dn: 5, label: "0.05", valid: "202612221200", expire: "202612231200" }, 1, "hail")[0].title, "5% chance of hail"); assert.throws(() => F.readOutlook({ error: {} }, 5, "storms"));
assert(F.outlookAt(one, 35, -95)); same(F.outlookAt(one, 45, -95), null);
// A spot: the blend first, then the other model; sums and the reach of the storm chance
const time = Array.from({ length: 48 }, (_, i) => run / 1000 + i * 3600), both = (k, a, b) => ({ [k + "_ncep_nbm_conus"]: time.map((_, i) => i < 24 ? a : null), [k + "_best_match"]: time.map(() => b) });
const spot = F.readSpot({ elevation: 3000, hourly: { time, ...both("temperature_2m", 20, 40), ...both("precipitation", 1, 2), ...both("snowfall", 1, 0), ...both("weather_code", 73, 61), ...both("wind_speed_10m", 5, 6), ...both("wind_gusts_10m", 9, 9), ...both("wind_direction_10m", 270, 270), ...both("thunderstorm_probability", 7, null) } }, run);
same([spot.hours.length, spot.hours[0].kind, spot.hours[30].kind, spot.hours[30].temp], [48, 2, 0, 40]); const sum = F.total(spot.hours, 24), two = F.total(spot.hours, 48); same([sum.snow, sum.rain, sum.storm], [24, 0, 7]); same([two.rain, two.storm], [48, null]);
const cold = F.readSpot({ hourly: { time: time.slice(0, 1), temperature_2m_best_match: [15], precipitation_best_match: [.3], snowfall_best_match: [0], weather_code_best_match: [71] } }, run).hours[0]; same([cold.kind, +cold.snow.toFixed(2)], [2, .21]);   // a trace in the cold is snow
same(F.readSpot({ hourly: { time: time.slice(0, 2), temperature_2m: [40, 40], cloud_cover_ncep_nbm_conus: [30, null], cloud_cover_best_match: [90, 80] } }, run).hours.map(h => h.sky), [30, 80]);
{ const px = (...list) => new Uint8ClampedArray(list.flatMap(c => [...c, 255])), clear = d => Array.from({ length: d.length / 4 }, (_, i) => d[i * 4 + 3] < 100);
  same(clear(W.cloudTops(px([144, 144, 144], [80, 250, 3], [0, 255, 255]), 3)), [true, false, true]);
  // Gray: a cold top inside dark red, warm ground inside light blue even where one mixed pixel is red
  { const g = [90, 90, 90], red = [77, 0, 0], sea = [0, 255, 255], at = (...rows) => clear(W.cloudTops(px(...rows.flat()), 4)); same(at([red, red, red, red], [red, g, g, red], [red, red, red, red]).some(Boolean), false); same(at([sea, red, sea, sea], [sea, g, g, sea], [sea, sea, sea, sea]).slice(5, 7), [true, true]) }
  // One pixel of the coldest color on open ground is a mix, not a cloud
  same(clear(W.cloudTops(px([0, 255, 255], [0, 255, 255], [0, 255, 255], [0, 255, 255], [178, 51, 157], [0, 255, 255], [0, 255, 255], [0, 255, 255], [0, 255, 255]), 3)), Array(9).fill(true)); same(clear(W.cloudTops(px([90, 90, 90], [90, 90, 90]), 2)), [true, true]) }   // ground is clear, a top of -44 °C is not
same(F.official(39.5, -105.123456), { page: "https://forecast.weather.gov/MapClick.php?lat=39.5&lon=-105.1235", ask: "https://api.weather.gov/points/39.5,-105.1235" });
same(F.readSpot({ hourly: { time: time.slice(0, 1), temperature_2m: [40], precipitation: [2], snowfall: [0], weather_code: [61], wind_speed_10m: [4] } }, run).hours.map(h => [h.temp, h.kind, h.wind, h.storm]), [[40, 0, 4, null]]);   // Alaska: one model, plain names

// ---- Snapping: a made-up tile's lines, joined where they nearly meet; the shorter way counts, bridges do not connect
for (const f of ["trails.js", "trip.js"]) (0, eval)(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
{
  const R = trails, near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m ?? ""} ${a} is not ${b}`), base = R.unit(40, -105).map(Math.round), l = (points, more = {}) => ({ kind: "path", slow: 1, level: 0, points: points.map((v, i) => v + base[i % 2]), ...more });
  same(R.place(R.unit(51.4, -116.2)).map(v => +v.toFixed(6)), [51.4, -116.2]);
  same(R.cut([-10, 5, 10, 5, 10, 5000], 0, 0), [[0, 5, 10, 5, 10, 4096]]);
  const net = R.network([l([0, 0, 1000, 0]), l([500, 4, 500, 800]), l([900, 800, 0, 800]), l([800, -300, 800, 900], { level: 1 })]), at = (x, y) => net.nearest([base[0] + x, base[1] + y], 60), w = R.way(net, at(0, 0), at(900, 800)), m = R.length([[base[0], base[1]], [base[0] + 1, base[1]]]);
  near(w.cost / m, 1704, 8, "over the side trail"); same(R.way(net, at(100, 0), at(800, -300)), null); near(R.way(net, at(100, 0), at(300, 0)).cost / m, 200, 1); same(at(3000, 3000), null);
}
// ---- A trip: files, climbing, pace, times, and where the traveler is
{
  const P = trip, near = (a, b, e) => assert(Math.abs(a - b) <= e, `${a} is not ${b}`);
  const file = P.readJSON({ type: "FeatureCollection", features: [{ type: "Feature", properties: { title: "Camp" }, geometry: { type: "Point", coordinates: [-105, 40.01] } }, { type: "Feature", properties: { title: "Short" }, geometry: { type: "LineString", coordinates: [[-105, 40], [-105, 40.001]] } }, { type: "Feature", properties: { title: "Long" }, geometry: { type: "LineString", coordinates: [[-105, 40, 1500, 0], [-105, 40, 1500, 0], [-105, 40.02], [200, 40]] } }, { type: "Feature", properties: {}, geometry: null }] });
  same(file, { lines: [{ name: "Long", points: [[40, -105], [40.02, -105]] }, { name: "Short", points: [[40, -105], [40.001, -105]] }], marks: [{ name: "Camp", lat: 40.01, lon: -105 }] });
  same(P.simplify([[40, -105], [40.005, -105.000001], [40.01, -105]]).length, 2); near(P.onLine([[40, -105], [40.02, -105]], [40.01, -105.001]).d, 1112, 2);
  same(P.climb([100, 103, 99, 150, 148, 120]), { up: 50, down: 30 });
  const pts = [{ lat: 40, lon: -105 }, { lat: 40.02, lon: -105, line: [[40, -105], [40.02, -105]], stop: true }, { lat: 40.04, lon: -105, line: [[40.02, -105], [40.04, -105]] }], list = P.samples(pts, 50), T0 = 1e12 - 1e12 % P.HOUR; list.forEach(s => { s.h = 2000 }); same(list.filter(s => s.stop !== undefined).map(s => s.stop), [0, 1, 2]);
  const plan = P.schedule(list, [{}, { stay: 30, fixed: 60 }, {}], "hike", "normal", T0); near(plan.stops[1].arrive - T0, P.HOUR, 1); near(plan.stops[1].leave - T0, 1.5 * P.HOUR, 1); near(plan.stops[2].pace, 29.65, .2); near((plan.end - T0) / 60e3, 90 + 29.65, .2);
  near(P.where(list, plan, T0 + P.HOUR / 2).d, 1112, 3); same(P.where(list, plan, T0 + 1.2 * P.HOUR).still, true); near(P.where(list, plan, plan.end + 1).d, 4448, 5);
  // Under way: behind, ahead, at a stop, at the start, and a night that takes up the delay
  { const M = 60e3, half = list[20], due = P.timeAt(list, plan, half.d), late = P.moved(list, plan, half.d, due + 20 * M), rises = p => p.arrive.every((t, i) => (!i || t >= p.leave[i - 1]) && p.leave[i] >= t); near(P.where(list, late, due + 20 * M).d, half.d, 1); near(late.end - plan.end, 20 * M, 1); near(late.late, 20 * M, 1); same([late.start, rises(late)], [T0, true]);
    const early = P.moved(list, plan, half.d, due - 10 * M); near(early.end - plan.end, -10 * M, 1); near(P.where(list, early, due - 10 * M).d, half.d, 1); same(rises(early), true);
    const stop = plan.stops[1], resting = P.moved(list, plan, list[stop.i].d, stop.arrive + 10 * M), slow = P.moved(list, plan, list[stop.i].d, stop.leave + 15 * M); same([resting.late, resting.end], [0, plan.end]); near(slow.end - plan.end, 15 * M, 1); same([rises(resting), rises(slow)], [true, true]);
    const first = P.moved(list, plan, 0, T0 + 30 * M); near(first.end - plan.end, 30 * M, 1); near(P.where(list, first, T0 + 30 * M).d, 0, 1); same(rises(first), true); const done = P.moved(list, plan, list.at(-1).d, plan.end - 5 * M); near(done.end, plan.end - 5 * M, 1);
    const night = P.schedule(list, [{}, { stay: 600, fixed: 60 }, {}], "hike", "normal", T0), tired = P.moved(list, night, half.d, P.timeAt(list, night, half.d) + 90 * M); near(tired.stops[1].arrive - night.stops[1].arrive, 90 * M, 1); same([tired.stops[1].leave, tired.end, rises(tired)], [night.stops[1].leave, night.end, true]);
    const back = P.samples([{ lat: 40, lon: -105 }, { lat: 40.02, lon: -105, line: [[40, -105], [40.02, -105]] }, { lat: 40, lon: -105, line: [[40.02, -105], [40, -105]] }], 50), two = P.passes(back, [40.005, -105.0005]); same(two.all.length, 2); near(two.all[0].d, 556, 3); near(two.all[1].d, 3892, 3); near(two.least, 43, 1); }
  // Export: rising times, a rest as two points, corners of the line kept, and names that would break the file
  { const bend = [{ lat: 40, lon: -105 }, { lat: 40.02, lon: -105, line: [[40, -105], [40.01, -105.003], [40.02, -105]], stop: true }, { lat: 40.04, lon: -105, line: [[40.02, -105], [40.04, -105]] }], l2 = P.samples(bend, 50); l2.forEach((s, i) => { s.h = 2000 + i }); const p2 = P.schedule(l2, [{}, { stay: 30, fixed: 60 }, {}], "hike", "normal", T0), marks = [{ name: "Start" }, { name: "Tom & <Jo>", desc: "Arrive" }, { name: "End" }];
    const text = P.gpx('A "b" & c\u0001', bend, l2, p2, marks, "Planned"), pt = [...text.matchAll(/<trkpt lat="([\d.-]+)" lon="([\d.-]+)"><ele>([\d.]+)<\/ele><time>([^<]+)<\/time>/g)].map(m => [+m[1], +m[2], +m[3], Date.parse(m[4])]), wp = [...text.matchAll(/<wpt .*?<time>([^<]+)<\/time><name>([^<]*)</g)].map(m => [Date.parse(m[1]), m[2]]);
    assert(pt.length > 80 && pt.every((p, i) => !i || p[3] >= pt[i - 1][3] && P.meters(p, pt[i - 1]) < 60)); assert(pt.some(p => p[0] === 40.01 && p[1] === -105.003)); near(P.long(pt), l2.at(-1).d, 1); same([pt[0][3], pt.at(-1)[3]], [T0, Math.round(p2.end / 1000) * 1000]);
    const rest = pt.filter(p => p[0] === 40.02); same(rest.map(p => p[3] - T0), [P.HOUR, 1.5 * P.HOUR]); same(wp.map(w => w[1]), ["Start", "Tom &amp; &lt;Jo&gt;", "End"]); same(wp[1][0], T0 + P.HOUR); assert(text.includes("<name>A &quot;b&quot; &amp; c</name>"));
    const only = P.gpx("x", bend, l2, null, marks); same([only.includes("<time>"), only.match(/<trkpt/g).length], [false, pt.length - 1]); const bare = P.gpx("x", bend, l2.map(s => ({ ...s, h: null })), null, marks); same(bare.includes("<ele>"), false); }
  near(P.minutes({ d: 0, h: 0 }, { d: 1000, h: 400 }, "hike", "normal"), 75, .01); near(P.minutes({ d: 0, h: 400 }, { d: 1000, h: 0 }, "ski", "normal"), 30, .01);
  const hoursOf = (temp, water) => Array.from({ length: 6 }, (_, i) => ({ t: T0 + i * P.HOUR, temp: temp + i, wind: 10, gust: 20, from: 270, water, snow: 0, code: 61, kind: 0, storm: i < 4 ? 10 : null })), all = [{ d: 0, hours: hoursOf(50, 1) }, { d: 4448, hours: hoursOf(30, 3) }], now = P.weather(all, 2224, T0 + P.HOUR / 2);
  near(now.temp, 40.5, .01); near(now.water, 2, .01); same(P.weather(all, 0, T0 + 9 * P.HOUR), null);
  const h = P.hours(list, plan, all); same(h.length, 2); near(h[1].end - h[1].t, 59.65 * 60e3, 20e3); near(h[0].water + h[1].water, 1.5 + 2, .05);
  // Recorded times: read, kept along the simpler line with a rest in it, cut and joined, and counting before pace and fixed durations
  const iso = m => new Date(T0 + m * 60e3).toISOString(), way = [[-105, 40], [-105, 40.01], [-105, 40.01], [-105, 40.02], [-105, 40.03]], stamp = [0, 10, 40, 50, 80], gps = P.readJSON({ type: "Feature", properties: { coordinateProperties: { times: stamp.map(iso) } }, geometry: { type: "LineString", coordinates: way } }).lines[0];
  same(gps.times.map(w => w.map(t => (t - T0) / 60e3)), [[0, 0], [10, 40], [50, 50], [80, 80]]); same(P.readJSON({ type: "LineString", coordinates: way.map((c, i) => [...c, 1500, T0 + stamp[i] * 60e3]) }).lines[0].times, gps.times); same("times" in P.readJSON({ type: "LineString", coordinates: way.map(c => [...c, 1500, 0]) }).lines[0], false);
  same(P.readJSON({ type: "Feature", properties: { coordTimes: [0, 30, 20, null, 60].map(m => m === null ? null : iso(m)) }, geometry: { type: "LineString", coordinates: [0, 1, 2, 3, 4].map(i => [-105, 40 + i / 100]) } }).lines[0].times.map(w => Number.isNaN(w[0])), [false, false, true, true, false]);
  const thin = P.simplify(gps.points), C = P.clock(gps, thin), all3 = P.long(thin), round = c => c.map(([x, t]) => [+x.toFixed(3), +t.toFixed(2)]); same(thin.length, 2);
  const one = P.part(C, 0, all3 / 2, 60e3), two = P.part(C, all3 / 2, all3, 60e3); same(round(P.part(C, 0, all3, 60e3)), [[0, 0], [.333, 10], [.333, 40], [.667, 50], [1, 80]]); same([one.at(-1), two.at(-1)].map(p => +p[1].toFixed(2)), [45, 35]); same(round(P.join(one, all3 / 2, two, all3 / 2)), [[0, 0], [.333, 10], [.333, 40], [.5, 45], [.667, 50], [1, 80]]);
  const D = C[1][0]; same([P.left(C, D + 10) - P.reached(C, D), P.left(C, D * 2) - P.reached(C, D * 2)].map(t => Math.round(t / 60e3)), [30, 0]); same(round(P.part(C, D, all3, 60e3, P.left(C, D))), [[0, 0], [.5, 10], [1, 40]]);
  const timed = P.schedule(list, [{}, { stay: 5, fixed: 60 }, { fixed: 7 }], "hike", "normal", T0, [null, one, null]); near(timed.stops[1].arrive - T0, 45 * 60e3, 1); near(timed.stops[2].arrive - timed.stops[1].leave, 7 * 60e3, 1); same(timed.stops.map(s => s.recorded), [undefined, "all", null]); assert(timed.arrive.every((t, i) => !i || t >= timed.arrive[i - 1]));
  const noon = +new Date(2026, 11, 22, 12); same(P.again(noon + 5 * 864e5, noon), noon + 5 * 864e5); same([new Date(2020, 5, 1, 13, 30, 40), new Date(2020, 5, 1, 6, 15), new Date(2020, 5, 1, 12)].map(t => P.again(+t, noon)), [+new Date(2026, 11, 22, 13, 30), +new Date(2026, 11, 23, 6, 15), noon]);
  same(P.places(list).length, 3); same(F.along([{ lat: 40, lon: -105, h: 2000.4 }, { lat: 41, lon: -106, h: 3000 }]).includes("elevation=2000%2C3000"), true);
}

// ---- Fronts: coded in whole degrees and in tenths, today's date from the issue, lines that go on, the later issue counting
(0, eval)(fs.readFileSync(path.join(__dirname, "../fronts.js"), "utf8"));
{
  const N = fronts, T = Date.UTC(2026, 11, 31, 22), H = 36e5, fine = "CODSUS\n\nCODED SURFACE FRONTAL POSITIONS\nVALID 123121Z\nHIGHS 997 3721066 1021\n3190839\nLOWS 995 5021071\nCOLD 3861090 3801085\n3691092\nTROF 4051007 4051007\n$$", prog = "24HR PROG VALID 010000Z\nHIGHS 1026 4072 1026 52121 \nLOWS 998 5199 \nSTNRY 44108 44111 \nOCFNT 5199 5197 \n\n48HR PROG VALID 020000Z\nWARM 4592 4491\n";
  const [c] = N.read(fine, T); same([c.valid, c.ahead, c.highs, c.lows, c.lines], [T - H, false, [{ mb: 997, at: [37.2, -106.6] }, { mb: 1021, at: [31.9, -83.9] }], [{ mb: 995, at: [50.2, -107.1] }], [{ kind: "cold", points: [[38.6, -109], [38, -108.5], [36.9, -109.2]] }]]);
  const m = N.merge([{ words: fine, issued: T }, { words: prog, issued: T }, { words: prog.replace("998", "970"), issued: T - 6 * H }]); same(m.all.map(x => x.valid), [T - H, T + 2 * H, T + 26 * H]); same([m.all[1].lows[0].mb, m.all[1].highs[1].at, m.all[1].lines.map(l => l.kind)], [998, [52, -121], ["still", "occluded"]]);
  same([N.pick(m, null) === m.now, N.pick(m, T + 5 * H).valid, N.pick(m, T + 40 * H)], [true, T + 2 * H, null]); same(N.wanted([{ id: "a", wmoCollectiveId: "ASUS01", issuanceTime: "2026-12-22T03:00:00Z" }, { id: "b", wmoCollectiveId: "ASUS02", issuanceTime: "2026-12-22T03:00:00Z" }]).map(x => x.id), ["b"]);
}
{ const px = new Uint8ClampedArray(8); F.paint("wind", [Float32Array.of(0, 30), null], px, W.SHADES, 1); assert(px[3] < 80 && px[7] === 255) }   // calm air barely tints the map
for (let f = -80; f < -20; f += 10) assert(F.warm(f + 10)[0] < F.warm(f)[0] - 5);   // very cold air keeps its differences down to -80 degrees F

// ---- Snow depth beyond Snow Stake's map: each grid at its own place, the global model only where the finer one has nothing, and nothing where that map is
{ const M = 111319.49, view = { box: [-160 * M, 9e6, -120 * M, 9.4e6], size: [40, 4] }, grid = (west, cols, m) => ({ cols, rows: 4, v: new Float32Array(cols * 4).fill(m), at: [west * M, 9.4e6, M, 1e5] }), row = W.depthPicture([grid(-140, 20, .5), grid(-150, 30, .1)], view, [1, 12], ["#010203", "#040506"]), red = x => row[(40 + x) * 4];
  same([red(4), red(15), red(25), red(39), row[(40 + 25) * 4 + 3]], [0, 1, 4, 4, 165]); same([W.beyond(view), W.beyond({ box: [-110 * M, 4.5e6, -100 * M, 5e6] })], [true, false]);
  const south = W.depthPicture([grid(-140, 20, .5), grid(-150, 30, .1)].map(g => ({ ...g, at: [g.at[0], 5.4e6, M, 1e5] })), { ...view, box: [-160 * M, 5e6, -120 * M, 5.4e6] }, [1, 12], ["#010203", "#040506"]); same([south[(40 + 30) * 4], south[(40 + 36) * 4]], [4, 0]) }
const later = [];   // tests that wait
// ---- Small maps: what goes in comes out, by average, main kind and main direction; a step is found by its time and hours
{
  const cols = 7, rows = 4, size = cols * rows, grid = { cols: 3, rows: 2 }, fill = v => new Float32Array(size).fill(v), back = (kind, values) => F.unshrink(kind, Buffer.concat(F.shrink(kind, values, cols, rows)), 0, grid);
  const rain = fill(2), kind = fill(0); for (let i = 0; i < 5; i++) kind[[0, 1, 2, 7, 8][i]] = 2; const [mm, type] = back("rain", [rain, kind]); near(mm[0], 2, .06); same([type[0], type[1]], [2, 0]);
  same(back("rain", [fill(0), fill(0)])[0][0], 0); const half = fill(NaN); half[0] = 50; assert(Number.isNaN(back("temp", [half])[0][0]));   // mostly missing stays missing
  const from = fill(350); for (let i = 0; i < size; i += 2) from[i] = 10; const [knots, way] = back("wind", [fill(20), from]); near(knots[3], 20, .5); assert(way[0] < 8 || way[0] > 352);   // around north, not south
  near(back("temp", [fill(-12.4)])[0][5], -12, .5); near(back("sky", [fill(62)])[0][2], 62, 2); near(back("air", [fill(151)])[0][1], 151, 1.01);
  const index = { v: 1, run: 0, areas: { conus: grid }, files: { "conus rain": [["a.gz", [[H, 1]]], ["b.gz", [[2 * H, 1], [42 * H, 6]]]] } };
  same(F.tinyAt(index, "conus", "rain", 42 * H, 6, 6 * H), { name: "b.gz", nth: 1, grid }); same([F.tinyAt(index, "conus", "rain", 42 * H, 1, 0), F.tinyAt(index, "conus", "rain", H, 1, 12 * H), F.tinyAt(null, "conus", "rain", H, 1, 0), F.tinyAt(index, "alaska", "rain", H, 1, 0)], [null, null, null, null]);
  const cell = F.flat({ cols: 10, rows: 10, flat: [-12e6, 5e6, 1e5, 1e5] }, { cols: 1, rows: 1, lons: [-11.75e6 / 6378137 * 180 / Math.PI], lats: [Math.atan(Math.sinh(4.85e6 / 6378137)) * 180 / Math.PI] }); near(cell.x[0], 2, .01); near(cell.y[0], 1, .01); assert(cell.all);
}
// A file of the blend: small ones come whole, once; tiles near each other come together; a tile that failed is asked again
later.push(async () => {
  const make = () => { const tiles = [0, 1, 2, 3].map(i => Int16Array.from({ length: 4 }, () => i * 10)), b = Buffer.alloc(4096), entries = [[256, 4], [257, 4], [258, 16], [259, 1], [317, 1], [322, 2], [323, 2], [339, 2]]; b.write("II"); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4); b.writeUInt16LE(entries.length + 2, 8); let p = 10; for (const [t, v] of entries) { b.writeUInt16LE(t, p); b.writeUInt16LE(3, p + 2); b.writeUInt32LE(1, p + 4); b.writeUInt16LE(v, p + 8); p += 12 } for (const [t, at] of [[324, 400], [325, 420]]) { b.writeUInt16LE(t, p); b.writeUInt16LE(4, p + 2); b.writeUInt32LE(4, p + 4); b.writeUInt32LE(at, p + 8); p += 12 } tiles.forEach((v, i) => { b.writeUInt32LE(1000 + i * 8, 400 + i * 4); b.writeUInt32LE(8, 420 + i * 4); Buffer.from(v.buffer).copy(b, 1000 + i * 8) }); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }, file = make();
  let asked = []; const get = async (u, a, b) => { asked.push([a, b]); return file.slice(a, b + 1) }, all = async f => [...(await f.need([0, 3])).entries()].map(([i, v]) => [i, v[0]]);
  const small = F.open("u", get, 4096); same(await all(small), [[0, 0], [3, 30]]); same((await small.need([1])).get(1)[0], 10); same(asked, [[0, 4095]]); same(small.held, 3);
  asked = []; const large = F.open("u", get); await all(large); same(asked, [[0, 16383], [1000, 1031]]);
  let bad = true; const shaky = F.open("u", get, 4096, async (h, b) => { if (bad) throw Error("x"); return F.block(h, b) }); await assert.rejects(shaky.need([0])); bad = false; await new Promise(r => setTimeout(r)); same((await shaky.need([0])).get(0)[0], 0);
});

// ---- Hazards: avalanche zones and forecasts, terrain with known slopes, and periods of danger
(0, eval)(fs.readFileSync(path.join(__dirname, "../hazard.js"), "utf8")); const runout = (0, eval)(fs.readFileSync(path.join(__dirname, "../runout.js"), "utf8") + ";runout");
{
  const Z = hazard, T = Date.UTC(2026, 11, 22, 12), H = 36e5, square = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  const geo = { features: [{ id: 7, properties: { name: "East", center: "A Center", center_id: "AC", danger_level: 3, start_date: "2026-12-22T02:00:00", end_date: "2026-12-23T02:00:00", link: "javascript:alert(1)", travel_advice: "x" }, geometry: { type: "MultiPolygon", coordinates: [[square(-121, 47, 1), square(-120.6, 47.4, .2)]] } }, { id: 8, properties: { name: "West", center_id: "AC", danger_level: -1 }, geometry: { type: "Polygon", coordinates: [square(-123, 47, 1)] } }] };
  const zones = Z.zones(geo), z = zones[0]; same([z.link, z.level, zones[1].level, z.until], ["https://avalanche.org/", 3, 0, Date.UTC(2026, 11, 23, 2)]); same([Z.zoneAt(zones, 47.1, -120.9)?.id, Z.zoneAt(zones, 47.5, -120.5), Z.zoneAt(zones, 47.5, -122.5).id, Z.zoneAt(zones, 40, -100)], [7, null, 8, null]);   // a hole is outside
  same([Z.levelAt(z, T), Z.levelAt(z, z.until + 1), Z.levelAt(zones[1], T)], [3, 0, 0]);
  same([Z.edges({ middle: "Middle Elevations <br>5500-4500ft" }), Z.edges({ middle: "(7500-9500')" }), Z.edges({ middle: "Near Treeline" }), Z.edges(undefined)], [[4500, 5500], [7500, 9500], null, null]);
  const p = { published_time: "2026-12-22T02:00:00+00:00", expires_time: "2026-12-23T02:00:00+00:00", danger: [{ lower: 1, middle: 2, upper: 3, valid_day: "current" }, { lower: 1, middle: 1, upper: 2, valid_day: "tomorrow" }], forecast_avalanche_problems: [{ rank: 1, name: "Wind Slab", likelihood: "likely", size: ["1", "2"], location: ["north upper", "east middle"] }] }, center = { zones: [{ id: 7, config: { elevation_band_names: { lower: "Lower <br>3000-4500ft", middle: "Middle 4500-5500ft", upper: "Upper 5500-6500ft" } } }] };
  const b = Z.bulletin(z, p, center, T), N = 0, E = 2, S = 4, high = 1800, mid = 1500, low = 1000, at = (aspect, h, t = T) => { const m = Z.meets(b, [{ aspect, h }], t); return m && [m.level, m.names.join(), m.day] };
  same([at(N, high), at(S, high), at(N, mid), at(E, mid), at(N, low)], [[3, "Wind Slab", 0], [0, "", 0], [0, "", 0], [2, "Wind Slab", 0], [0, "", 0]]);
  same([at(S, high, T + 20 * H), at(S, mid, T + 20 * H), at(N, high, T + 40 * H)], [[2, "", 1], [0, "", 1], null]);   // the next day has levels only; after it there is no forecast, which is not a low danger
  same([Z.bulletin(z, p, center, z.until + 1), Z.bulletin(zones[1], null, null, T), Z.bulletin(z, null, null, T).days[0]], [null, null, [3, 3, 3]]);
  const unknownBands = Z.bulletin(z, p, null, T); same(Z.meets(unknownBands, [{ aspect: N, h: 100 }], T).level, 3); same([[N, true], [E, true], [N, false]].map(([aspect, wooded]) => Z.meets(unknownBands, [{ aspect, h: 1800, wooded }], T).level), [0, 2, 3]);   // in the trees is not above the tree line
  same([at(N, 5450 / 3.28084), at(N, 5350 / 3.28084)].map(m => m[0]), [3, 0]); same(Z.meets(b, [{ aspect: N, h: mid, wooded: true }], T).level, 0);   // bands without heights: the highest that fits
  // A 35 degree slope that faces east and ends on a flat at x = 100, cells of 15 m
  const rise = Math.tan(35 * Math.PI / 180) * 15, east = x => x < 100 && x > 60 ? (100 - x) * rise : x <= 60 ? 40 * rise : 0, g = x => Z.ground(east, x, 50, 15), aspects = q => [...new Set(q.steep.map(s => s.aspect))];
  same([g(80).on, aspects(g(80)), g(110).on, g(110).steep.length, g(180).steep.length, g(40).steep.length], [true, [E], false, 0, 0, 0]);   // on it, below it, far out on the flat, above it
  const gentle = Z.ground(x => -x * Math.tan(20 * Math.PI / 180) * 15, 5, 5, 15); same([gentle.on, gentle.steep.length, gentle.ridge], [false, 0, false]);
  const crest = Z.ground(x => -Math.abs(x) * 6, 0, 0, 15), gorge = Z.ground(x => Math.abs(x) * 12, 0, 0, 15); same([crest.ridge, crest.canyon, gorge.ridge, gorge.canyon], [true, false, false, true]); same(Z.ground(() => null, 0, 0, 15), null);
  // An hour's walk of 5 km: storm in the open, none among trees, rain at a stream, snow and wind on a ridge
  const list = Array.from({ length: 101 }, (_, i) => ({ d: i * 50, lat: 47, lon: -120, h: 1800 })), arrive = list.map((_, i) => T + i * 36e3), plan = { arrive, leave: arrive.slice(), start: T, end: arrive.at(-1) }, plainFact = { steep: [], on: false, ridge: false, canyon: false, open: 0, water: false, zone: 0 };
  const facts = list.map((_, i) => ({ ...plainFact, ...(i < 20 ? { open: 1 } : i >= 40 && i < 50 ? { water: true } : i >= 70 && i < 80 ? { steep: [{ aspect: N, h: high }], on: true } : i >= 90 ? { ridge: true } : {}) })), hour = (t, more) => ({ t, temp: 40, wind: 10, gust: 10, from: 0, code: 3, water: 0, snow: 0, kind: 0, storm: 0, ...more }), sky = more => [{ d: 0, hours: Array.from({ length: 9 }, (_, i) => hour(T - H + i * H, more)) }], run = (more, bs = [b], winter = () => true) => Z.periods(list, plan, sky(more), facts, bs, winter, trip.weather).map(r => [r.kind, r.level, r.a, r.b]);
  same(run({}), [["avalanche", 3, 70, 79]]);
  { const two = facts.map((f, i) => i >= 74 && i < 80 ? { ...f, steep: [{ aspect: E, h: mid }] } : f), rs = Z.periods(list, plan, sky({}), two, [b], () => true, trip.weather); same(rs.map(r => [r.kind, r.level, r.a, r.b, r.meters]), [["avalanche", 3, 70, 73, 150], ["avalanche", 2, 74, 79, 300]]); same(rs[0].to, rs[1].from) }   // another danger level is a stretch of its own, with no gap
  { // Blowing snow: the service's word, else an estimate; and what the wind may have loaded, with the danger level as it was
    (0, eval)(fs.readFileSync(path.join(__dirname, "../drift.js"), "utf8")); const D = drift, hrs = more => Array.from({ length: 81 }, (_, i) => ({ t: T - 72 * H + i * H, temp: 20, wind: 5, water: 0, snow: 0, ...more?.(i - 72) })), snowed = i => i >= -30 && i < -25 ? { snow: 1, water: 1.4 } : {}, place = (more, blow = null) => D.place(hrs(more), blow, T), wind = k => i => ({ ...snowed(i), wind: k });
    same([wind(5), wind(16), wind(18), i => ({ wind: 30 }), i => ({ ...wind(30)(i), temp: i === -10 ? 36 : 20 }), i => ({ ...wind(30)(i), ...(i === -10 ? { water: 2 } : {}) }), i => ({ wind: 30, snow: i === -60 ? 9 : 0 })].map(f => [D.at(place(f), T), D.at(place(f), T, true)].map(Boolean)), [[false, false], [false, true], [true, true], [false, false], [false, false], [false, false], [false, false]]);   // calm, a ridge's wind, wind; no new snow, thaw, rain, old snow
    const blow = { until: T + 6 * H, list: [[T + H, T + 3 * H, 3, true, 400], [T + 4 * H, T + 5 * H, 1, false, null]] }, p = place(wind(30), blow); same([0, 1, 3, 4, 6].map(h => D.at(p, T + h * H)), [null, { sure: true, see: 400 }, null, { sure: false, see: null }, { sure: false, see: null }]); same(D.at(p, T, true), { sure: false, see: null });
    same(D.spells(place(null, { until: T + 9 * H, list: [[T + H, T + 3 * H, 2, true, 800], [T + 4 * H, T + 5 * H, 1, true, null]] }), T, T + 8 * H).map(s => [(s.from - T) / H, (s.to - T) / H, D.name(s), D.low(s)]), [[1, 5, "Blowing snow", true]]);
    same([place(i => ({ ...snowed(i), wind: i === -20 ? 30 : 5 })), place(i => ({ ...snowed(i), wind: i === -24 ? 30 : 5 })), place(wind(5))].map(q => D.loaded(q, T)), [true, true, false]);
    const go = (winds, more = f => f) => Z.periods(list, plan, sky({ temp: 20 }), facts.map(more), [b], () => true, trip.weather, undefined, winds), old = go(null), yes = go([place(wind(30))]), row = r => [r.kind, r.a, r.b, r.sure]; same(yes.filter(r => r.kind === "blow").map(row), [["blow", 0, 19, false], ["blow", 90, 100, false]]);
    same(yes.filter(r => r.kind === "avalanche").map(r => [r.level, r.blown === r.moments, r.blown > 0]), [[3, true, true]]); same(old.map(r => [r.kind, r.level, r.blown]), [["avalanche", 3, 0]]); same(go([place(wind(30))], f => ({ ...f, steep: f.steep.map(s => ({ ...s, wooded: true })) })).find(r => r.kind === "avalanche").blown, 0);
    same(go([place(null, { until: T + 9 * H, list: [[T - H, T + 9 * H, 2, true, 800]] })]).filter(r => r.kind === "blow").map(r => [r.sure, r.level]), [[true, 2], [true, 2]]);   // not among the trees
  }
  // Snow on the ground: 8 in on the route or on the slope above it; with none, no avalanche hazard, with or without a forecast; new snow counts until it melts
  { const deep = (here, above, bs = [b], more = {}, season = false) => Z.periods(list, plan, sky(more), facts.map(f => ({ ...f, snow: here, steep: f.steep.map(s => ({ ...s, snow: above, on: false })) })), bs, () => season, trip.weather).filter(r => r.kind === "avalanche" || r.kind === "unknown").map(r => [r.kind, [...r.why].join()]), yes = [["avalanche", "below steep slopes"]], gray = [["unknown", "below steep slopes"]];
    same([deep(8, 0), deep(0, 8), deep(7.9, 7.9), deep(0, 0), deep(null, null)], [yes, yes, [], [], yes]); same([deep(8, 0, [null]), deep(0, 8, [null]), deep(7, 7, [null], {}, true), deep(null, null, [null]), deep(null, null, [null], {}, true)], [gray, gray, [], [], gray]);
    same([deep(0, 6, [null], { snow: 2.54, temp: 30 }), deep(0, 6, [null], { snow: 2.54, temp: 120 })], [gray, []]);
    { const hs = [1, 2, 3, 4].map(i => ({ t: i * H, snow: i > 2 ? 2.54 : 0, temp: 20 })), r = o => [o.each.map(v => +v.toFixed(2)), +o.before.toFixed(2)]; same([r(Z.matched(hs, null)), r(Z.matched(hs, [[0, 0], [4 * H, 6]])), r(Z.matched(hs, [[-4 * H, 0], [4 * H, 8]])), r(Z.matched(hs, [[0, 0], [2 * H, 3], [4 * H, 3]])), r(Z.matched(hs, [[0, 0], [3 * H, 4]]))], [[[0, 0, 1, 1], 0], [[0, 0, 3, 3], 0], [[0, 0, 2, 2], 4], [[1.5, 1.5, 0, 0], 0], [[0, 0, 4, 1], 0]]); same(Z.piles(hs, [[0, 0], [4 * H, 6]]), [0, 0, 3, 6]);   // the amount of one forecast at the times of the other
      const soon = [[T - 2 * H, 0], [T + 6 * H, 32]], with_ = s => Z.periods(list, plan, sky({ temp: 20 }), facts.map(f => ({ ...f, snow: 1, steep: f.steep.map(q => ({ ...q, snow: 1 })) })), [null], () => false, trip.weather, () => s).filter(r => r.kind === "unknown").length; same([with_(null), with_(soon), with_([[T - 2 * H, 0], [T + 6 * H, 8]])], [0, 1, 0]) }
    {  // The snow pack: new snow settles, and it thaws with warmth and faster with rain
      const T0 = Date.parse("2026-12-24T00:00:00Z"), run = (deep, temp, more = {}, from = T0, days = 3, warmer = 0) => Z.pack(Array.from({ length: days * 24 }, (_, i) => ({ t: from + i * H, temp, water: 0, snow: 0, kind: 0, ...more })), null, deep, warmer).at(-1), June = Date.parse("2027-06-20T00:00:00Z");
      near(run(40, 15), 40, .5); same(run(0, 15), 0); const fell = run(0, 15, { snow: 1, water: 1.4, kind: 2 }, T0, 1); assert(fell > 24 / 2.54 * .75 && fell < 24 / 2.54, fell);
      const winter = 40 - run(40, 41), summer = 40 - run(40, 41, {}, June); assert(winter > 4 && summer > 4 && winter < 12 && summer < 12, [winter, summer].join()); assert(run(40, 41, { water: 4 }) < run(40, 41) - 1); same(run(3, 60, {}, June), 0); assert(run(40, 32, {}, T0, 3, 9) < run(40, 32) - .3);
    }
    {  // The sun: its height and direction, and terrain in its way
      (0, eval)(fs.readFileSync(path.join(__dirname, "../sun.js"), "utf8")); const S = globalThis.sun, up = (s, lat, lon) => S.at(Date.parse(s), lat, lon);
      const noon = up("2026-06-21T12:02:00Z", 51.4769, 0); near(noon.up, 61.96, .1); near(noon.from, 180, .7); near(up("2026-12-24T14:18:00Z", 39.74, -104.99).up, -.27, .35); near(up("2026-12-24T23:41:00Z", 39.74, -104.99).up, -.27, .35); near(up("2026-12-24T14:18:00Z", 39.74, -104.99).from, 120, 1.5);
      const wall = { get: (x, y) => x >= 100 ? 500 : 0, x: 50, y: 50, cell: 10, reach: 5000 };   // 500 m high, 500 m to the east
      same([S.hidden([wall], { up: 40, from: 90 }), S.hidden([wall], { up: 47, from: 90 }), S.hidden([wall], { up: 5, from: 270 }), S.hidden([{ ...wall, get: () => null }], { up: 5, from: 90 })], [true, false, false, null]);
      same([S.hidden([{ ...wall, reach: 100 }], { up: 40, from: 90 }), S.hidden([{ ...wall, reach: 100 }, { ...wall, x: 5, y: 5, cell: 100, get: x => x >= 10 ? 500 : 0 }], { up: 40, from: 90 })], [false, true]);
      const k = (s, b) => S.kind(Date.parse(s), 39.74, -104.99, () => b); same([k("2026-12-24T19:00:00Z", false), k("2026-12-24T19:00:00Z", true), k("2026-12-24T19:00:00Z", null), k("2026-12-24T23:55:00Z", false), k("2026-12-25T01:00:00Z", false)], ["sun", "shade", "day", "twilight", "night"]);
    }
    const h = (snow, temp) => ({ snow, temp }); same(Z.piles([h(2.54, 30), h(2.54, 30), h(0, 58), h(0, 200)]).map(v => +v.toFixed(2)), [1, 2, 1.7, 0]);
    const patch = Z.ground(east, 90, 50, 15, undefined, x => x < 90 ? 20 : 2); same([patch.snow, Math.max(...patch.steep.map(s => s.snow)), patch.on, patch.steep.every(s => s.on)], [2, 20, true, true]); same([Z.charted(40, -105), Z.charted(61, -149)], [true, false]); same(Z.modelDepth({ hourly: { time: [0, 3600, 7200], snow_depth: [1, .5, 2] } }, 4e6), 19.685) }
  same(run({}, [null]), [["unknown", 0, 70, 79]]); same(run({}, [null], () => false), []);
  same(run({ storm: 20 }), [["storm", 1, 0, 19], ["avalanche", 3, 70, 79], ["storm", 1, 90, 100]]); same(run({ storm: 60 })[0], ["storm", 2, 0, 19]); same(run({ storm: null }), run({}));
  same([[0, 15, 50], [-10, 30, 50], [40, 1, 50], [95, 0, 50], [100, 0, 10], [70, 5, 90]].map(([f, mph, humid]) => Math.round(Z.feels(f, mph / 1.15078, humid))), [-19, -39, 40, 105, 94, 70]);   // as in the tables of the National Weather Service
  same(run({ temp: 0, wind: 14 }).filter(r => r[0] === "cold"), [["cold", 1, 0, 100]]); same(run({ temp: 98, humid: 60 }).filter(r => r[0] === "heat"), [["heat", 2, 0, 100]]); same(run({ temp: 90, humid: 20 }).filter(r => r[0] === "heat"), []);
  same(run({ water: 9 }).filter(r => r[0] === "flood"), [["flood", 1, 40, 49]]); same(run({ water: 9, snow: 6.3, kind: 2 }).filter(r => r[0] === "flood"), []); same(run({ gust: 40, water: 2, snow: 1.4, kind: 2 }).filter(r => r[0] === "blizzard"), [["blizzard", 2, 0, 19], ["blizzard", 2, 90, 100]]);
}

// ---- Stream crossings: a bridge, a ford, a road, off the trail; the streams of the model; what counts as high or large
(0, eval)(fs.readFileSync(path.join(__dirname, "../water.js"), "utf8"));
{
  const w = water, brook = (x, name = "", river = false) => Object.assign([x, -500, x, 500], { name, river }), line = [[0, 0, 0], [1000, 0, 1000]], path_ = (points, more) => ({ kind: "path", level: 0, points, ...more }), on = path_([0, 0, 1000, 0]);
  const got = (ways, streams = [brook(500, "Bear Creek")]) => w.crossings(line, ways, streams, 1).map(c => [c.d, c.name, c.ford, c.off]);
  same(got([on]), [[500, "Bear Creek", false, false]]); same(got([on, path_([490, 0, 510, 0], { level: 1 })]), []); same(got([path_([0, 0, 1000, 0], { ford: true })]), [[500, "Bear Creek", true, false]]);
  same(got([path_([0, 0, 1000, 0], { kind: "tertiary" })]), []); same(got([]), [[500, "Bear Creek", false, true]]); same(got([path_([0, 30, 1000, 30])]), [[500, "Bear Creek", false, false]]); same(got([path_([530, -400, 530, 400])]), [[500, "Bear Creek", false, true]]);   // a recorded track beside the trail; a trail along the stream
  same(got([on], [brook(500, "Bear Creek"), brook(530, "Bear Creek"), brook(700)]).map(c => c[0]), [500, 700]);
  const unit = (lat, lon) => [lon, lat], c = w.crossings(line, [], [brook(500, "Bear Creek")], 1)[0], reach = (id, name, x, more) => ({ id, name, paths: [[[x, -500], [x, 500]]], ...more }), T = Date.UTC(2026, 5, 10, 12), H = 36e5, june = Array(12).fill(5).with(5, 80);
  same(w.known(c, [reach("1", "Bear Creek", 600), reach("2", "Elk Creek", 500), reach("3", "", 520)], [reach("1", "Bear Creek", 600, { usual: june })], [reach("1", "Bear Creek", 600, { flow: 7, time: T })], unit, 1).high.map(r => r.id), ["1"]);
  const plan = { arrive: [T], leave: [T] }, run = more => w.periods([{ i: 0, name: "Bear Creek", ford: false, off: true, river: false, high: [], usual: null, now: null, ...more }], plan).map(r => [r.kind, r.level]), high = [{ from: T + 2 * H, to: T + 9 * H, flow: 90, high: 60, name: "" }];
  same([run({ high }), run({ high, off: false }), run({ high: [{ ...high[0], from: T + 4 * H }] })], [[["crossing", 1]], [["crossing", 1]], []]);
  same([run({ usual: june }), run({ usual: june, off: false }), run({ usual: Array(12).fill(5) }), run({ river: true }), run({ river: true, usual: Array(12).fill(5) })], [[["perhaps", 0]], [], [], [["perhaps", 0]], []]);
  same([run({ now: { flow: 60, time: T - 5 * H } }), run({ now: { flow: 60, time: T - 30 * H } }), run({ usual: june, now: { flow: 9, time: T } }), run({ off: false, now: { flow: 60, time: T } })], [[["crossing", 1]], [], [["perhaps", 0]], []]);
  const g = (name, lat, flow) => ({ name, lat, lon: 0, flow, time: T }); same([w.gauged(c, { lat: 0, lon: 0 }, [g("Bear Creek, Near Town", .03, 40), g("Bear Creekside, X", .01, 9), g("Bear Creek, Far", .2, 5)]).flow, w.gauged(c, { lat: 0, lon: 0 }, [g("Bear Creek, Far", .2, 5)])], [40, null]);
  // Lakes and wide rivers: from bank to bank, over an island, not on a road or its bridge, with the river's line and the lake's name
  const box = (a, b, kind = "river") => ({ kind, name: "", rings: [[a, -300, b, -300, b, 300, a, 300]] }), lake = { kind: "lake", name: "Long Lake", rings: [[400, 5, 450, 5, 500, 5]] }, over = (areas, ways = [], names = {}) => w.waters(line, ways, { "0,0": areas }, names, 4096, 1).map(o => [o.start, o.end, o.wet, o.kind, o.name]);
  same([over([]), over([box(300, 700)]), over([box(300, 320)]), over([box(300, 400), box(450, 600)]), over([box(300, 400), box(500, 600)]).length], [[], [[300, 700, 400, "river", ""]], [], [[300, 600, 250, "river", ""]], 2]);
  same([over([box(300, 700)], [path_([0, 0, 1000, 0], { kind: "primary", level: 1 })]), over([box(300, 700)], [path_([500, -400, 500, 400])]).length, over([box(300, 700, "lake")], [], { "0,0": [lake] })[0][4]], [[], 1, "Long Lake"]);
  const near = w.crossings(line, [], [brook(500, "Big River", true), brook(720, "Side Creek"), brook(900, "Bear Creek")], 1), all = w.joined(near, w.waters(line, [], { "0,0": [box(300, 700)] }, {}, 4096, 1)); same(all.map(c => [c.name, c.wide, c.lake, c.d]), [["Big River", 400, false, 500], ["Bear Creek", undefined, undefined, 900]]);
  same(w.joined([], w.waters(line, [], { "0,0": [box(300, 700, "lake")] }, { "0,0": [lake] }, 4096, 1)).map(c => [c.label, c.lake, c.off]), [["Long Lake", true, true]]);
  const flow = q => Array(12).fill(q); same([run({ usual: flow(600) }), run({ usual: flow(600), now: { flow: 20, time: T } }), run({ wide: 60, lake: true }), run({ wide: 60, usual: null, river: true }), run({ wide: 60, usual: flow(9) }), run({ wide: 35, lake: true }), run({ usual: flow(600), off: false })], [[["crossing", 1]], [["perhaps", 0]], [["crossing", 1]], [["crossing", 1]], [], [], []]);
  same(w.read(2, { features: [{ attributes: { feature_id: 5, name: "Unnamed Stream", reference_time: "2026-12-22 00:00:00 UTC", high_water_arrival_time: "2026-12-22 15:00:00", below_bank_return_time: null, max_flow: 12, high_water_threshold: 9 }, geometry: { paths: [] } }] }).map(r => [r.name, r.to - r.from]), [["", 225 * H]]); assert.throws(() => w.read(0, { error: {} }));
}

// ---- Air quality: the EPA's steps, the NowCast, the forecast's hours, areas and colors
{
  const A = air, r = v => Math.round(v); same([0, 9, 35.4, 45.4, 55.4, 125.4, 900].map(v => r(A.index(A.PM, v))), [0, 50, 100, 125, 150, 200, 500]); same([r(A.both(5, 70)), r(A.both(NaN, 54)), A.index(A.PM, NaN)], [100, 50, NaN]);
  same([50, 51, 100, 101, 151, 201, 301, 500].map(A.levelOf), [0, 1, 1, 2, 3, 4, 5, 5]); same([A.nowCast(Array(12).fill(20)), A.nowCast([null, null, 5, 5]), r(A.nowCast([100, ...Array(11).fill(10)]))], [20, null, 55]);
  const time = Array.from({ length: 30 }, (_, i) => 1e6 + i * 3600), by = A.read({ hourly: { time, pm2_5: time.map((_, i) => i < 24 ? 45.4 : null), us_aqi_ozone: time.map((_, i) => i === 5 ? 140 : 30), us_aqi_pm10: time.map(() => null) } }); same([by.size, by.get(time[5] * 1000), by.get(time[20] * 1000), by.has(time[25] * 1000)], [23, 140, 125, false]);
  same(A.join([{ t: time[5] * 1000 }, { t: 5 }], by).map(h => h.aqi), [140, null]); same(A.join([{ t: 5 }], undefined)[0].aqi, null);
  const got = A.areas({ features: [3, 1, 9].map(gridcode => ({ geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { gridcode, Timestamp: 7 } })) }); same([got.time, got.list.map(s => s.level)], [7, [0, 2]]); assert.throws(() => A.areas({ error: 1 }));
  same([A.haze(1), A.haze(NaN), A.haze(4).slice(0, 3), A.quality(NaN), A.quality(120).slice(0, 3)], [null, null, [217, 199, 168], null, [255, 126, 0]]);
  const px = new Uint8ClampedArray(12); F.paint("air", [Float32Array.of(20, 160, NaN)], px); same([...px], [0, 228, 0, 51, 255, 0, 0, 255, 0, 0, 0, 0]);
  const list = Array.from({ length: 11 }, (_, i) => ({ d: i * 500, lat: 40, lon: -105, h: 2000 })), T = 1.8e12, arrive = list.map((_, i) => T + i * 36e4), all = aqi => [{ d: 0, hours: Array.from({ length: 5 }, (_, i) => ({ t: T - H + i * H, temp: 60, wind: 1, gust: 1, from: 0, code: 0, water: 0, snow: 0, kind: 0, storm: 0, aqi })) }], run = aqi => hazard.periods(list, { arrive, leave: arrive.slice(), start: T, end: arrive.at(-1) }, all(aqi), list.map(() => ({ steep: [], ridge: false, canyon: false, open: 0, water: false, zone: -1 })), [], () => false, trip.weather).map(p => [p.kind, p.level, p.aqi]);
  same([run(100), run(101), run(160), run(null), run(undefined)], [[], [["air", 1, 101]], [["air", 2, 160]], [], []]);
}

// ---- Snapping by the tap: a leg follows the trail only when both ends are near it
// ---- Run-out: how far avalanches of each size get
{
  const R = runout, T = a => Math.tan(a * Math.PI / 180), C = 15, ramp = T(35) * C, foot = 100, east = (x, y) => x < foot && x > 60 ? (foot - x) * ramp : x <= 60 ? 40 * ramp : 0, at = (get, spots, more = {}) => R.reach({ get, spots, cell: () => C, ...more });
  same([1, 2, 2.5, 3, 5, 9].map(R.angleOf), [32, 28, 26, 24, 18, 18]); same([40, 27, 24, 18, 10].map(a => R.sizeFor(T(a))), [1, 2.5, 3, 5, 5]);
  // The largest avalanche of a small path goes to its end; on a large path the same size stops before
  same([1, 5.6e3, 1.8e5, 1e9].map(a => +R.mostOf(a).toFixed(1)), [1.5, 2, 3.5, 5]); same([R.sizeFor(T(22)), R.sizeFor(T(22), 2), R.sizeFor(T(22), 3), R.sizeFor(T(22), 5)], [4, 2, 3, 4]); same([R.sizeFor(T(19), 2), R.sizeFor(T(29), 5), R.sizeFor(T(29), 2)], [5, 2, 1.5]);
  for (let m = 1.5; m <= 5; m += .25) for (let a = 15; a < 45; a += .5) assert(R.sizeFor(T(a), m) <= R.sizeFor(T(a)) && R.sizeFor(T(a + .5), m) <= R.sizeFor(T(a), m), `${m} ${a}`);   // never later than by size alone, and never larger when nearer
  const H = 40 * ramp, out = s => foot + (H / T(R.angleOf(s)) / C - 40), spots = [80, out(2) - 3, out(3) - 3, out(4) - 3, out(5) + 4, 30].map(x => [x, 200]);
  later.push(async () => {
    const r = await at(east, spots), least = r.map(q => q.length ? Math.min(...q.map(s => s.size)) : null); same([least[0], least[4], least[5]], [1, null, null]); assert(least[1] <= 2.5 && least[2] > least[1] && least[2] <= 3.5 && least[3] > least[2] && least[3] <= 4.5, String(least));   // farther out only larger ones; none beyond the largest, none above the slope
    assert(r[2].every(s => s.aspect === 2 && !s.on && s.h > 0));
    const small = (await at((x, y) => Math.abs(y - 200) <= 2 && x < foot ? Math.min(10, foot - x) * ramp : 0, [[106, 200]]))[0], line = (await at(east, [108, 116, 124, 132, 140].map(x => [x, 200]))).map(q => Math.min(...q.map(s => s.size)));
    assert(Math.min(...small.map(s => s.size)) < line[2], `${small.map(s => s.size)} ${line}`); same(line, line.slice().sort((a, b) => a - b));   // at the same angle a small slope needs a smaller one, and farther down it is never a smaller one
    const alone = []; for (const x of [108, 116, 124, 132, 140]) alone.push(Math.min(...(await at(east, [[x, 200]]))[0].map(s => s.size))); same(alone, alone.slice().sort((a, b) => a - b));   // also for a route that only touches the end
    // A ridge as high as the slope keeps it back, a gully leads it around a bend
    same((await at((x, y) => x > 105 ? Math.max(0, 40 * ramp - Math.abs(x - 112) * ramp * .8) : east(x, y), [[140, 200]]))[0].filter(s => s.aspect === 2), []);
    // Leaving out what cannot get to the route any more changes nothing there
    const w = 160, h = Float32Array.from({ length: w * w }, (_, i) => { const x = i % w, y = i / w | 0; return Math.max(0, 90 - x) * 9 + Math.sin(y / 7) * 25 + Math.cos(x / 9 + y / 5) * 12 }), g = { h, w, n: w, cell: C }, cells = [80 * w + 120, 95 * w + 125], faces = R.starts(g), run = need => { const f = R.flows(g, need), best = [0, 0]; for (let i = 0; i < w * w; i += 7) if (faces[i] >= 0 && (!need || h[i] >= need[i])) f.run(i, T(18), (j, t) => { const k = cells.indexOf(j); if (k >= 0) best[k] = Math.max(best[k], t) }); return best.map(t => t && R.sizeFor(t)) }; const whole = run(); assert(whole[0] > 0); same(run(R.needs(g, cells, T(18))), whole);
    const [snowy] = await at(east, [spots[1]], { snow: () => 12, wooded: () => true }); assert(snowy.length && snowy.every(s => s.snow === 12 && s.wooded)); same(await at(() => null, [[0, 0]]), [[]]);
  });
}
// The forecast's size decides between red and yellow
{
  const steep = size => [{ aspect: 0, h: 1800, size }], day = { from: 0, until: 864e5, names: [], edges: [4500, 5500], days: [[1, 2, 3], [1, 2, 4]], detail: true, by: "", problems: [{ name: "Wind Slab", size: [1, 2], where: new Set(["north upper"]) }, { name: "Persistent Slab", size: [2, 3.5], where: new Set(["east upper"]) }] }, level = (s, t = 1, b = day) => hazard.meets(b, steep(s), t).level;
  same([level(2), level(2.5), level(3.5, 9e7), level(4, 9e7)], [3, 0, 4, 0]); const plain = { ...day, problems: [], detail: false }; same([level(3, 1, plain), level(3.5, 1, plain), level(4, 9e7, plain), level(undefined)], [3, 0, 4, 3]);
  const list = Array.from({ length: 30 }, (_, i) => ({ d: i * 50, lat: 47, lon: -120, h: 1800 })), arrive = list.map((_, i) => 36e5 + i * 36e3), hours = Array.from({ length: 5 }, (_, i) => ({ t: i * 36e5, temp: 30, wind: 5, gust: 5, from: 0, code: 3, water: 0, snow: 0, kind: 0, storm: 0 }));
  const facts = list.map((_, i) => ({ steep: i < 5 || i > 24 ? [] : [{ aspect: 0, h: 1800, on: false, snow: 40, size: i > 9 && i < 15 ? 2 : 4 }], on: false, ridge: false, canyon: false, open: 0, water: false, zone: 0, snow: 40 }));
  same(hazard.periods(list, { arrive, leave: arrive, start: arrive[0], end: arrive.at(-1) }, [{ d: 0, hours }], facts, [day], () => true, trip.weather).map(r => [r.kind, r.a, r.b, r.meters, r.size]), [["possible", 5, 9, 200, 4], ["avalanche", 10, 14, 250, undefined], ["possible", 15, 24, 500, 4]]);
}
(async () => {
  for (const test of later) await test();
  const S = trails.SIDE, X = 3400, Y = 6200, ox = X * S, oy = Y * S, unitM = trails.length([[ox, oy + 2000], [ox + 1, oy + 2000]]), load = async (x, y) => x === X && y === Y ? [{ kind: "path", slow: 1, level: 0, points: [ox + 100, oy + 2000, ox + 2000, oy + 2000, ox + 2000, oy + 500, ox + 4000, oy + 500] }] : [], p = (x, y) => trails.place([ox + x, oy + y]), off = m => m / unitM;
  {   // motorized trails: a trail along one is found, one that only crosses it is not
    const S14 = 2 ** 14 * S, ll = (x, y) => [x / S14 * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / S14))) * 180 / Math.PI], net = trails.motorNet([{ features: [{ geometry: { type: "LineString", coordinates: [ll(ox + 100, oy + 900), ll(ox + 3000, oy + 900)] } }, { geometry: null }] }]);
    same([trails.motored([ox + 200, oy + 920, ox + 2500, oy + 930], net), trails.motored([ox + 1000, oy + 100, ox + 1000, oy + 1800], net), trails.motored([ox + 200, oy + 1100, ox + 2500, oy + 1100], net), trails.motored([(ox + 200) / 4, (oy + 920) / 4, (ox + 2500) / 4, (oy + 930) / 4], net, 4), trails.motored([1, 1, 2, 2], new Map())], [true, false, false, true, false]); assert.throws(() => trails.motorNet([{ error: {} }]));
  }
  const on = await trails.leg(p(500, 2000), p(3500, 500 + off(10)), load, 20); same([on.why, on.points.length > 3], [undefined, true]);
  const out = await trails.leg(p(500, 2000 + off(5)), p(1500, 2000 + off(60)), load, 20); same([out.why, !!out.start, out.end], ["none", true, null]);
  const back = await trails.leg(p(1500, 2000 + off(60)), p(1800, 2000 + off(5)), load, 20); same([back.why, back.start, !!back.end], ["none", null, true]);
  const each = await trails.leg(p(1500, 2000 + off(15)), p(3500, 500 + off(15)), load, [8, 30]); same([each.why, each.start, !!each.end], ["none", null, true]);   // each end keeps its own distance
  const lost = await trails.leg(p(500, 2000), p(3500, 500), async () => [], 20); same([lost.why, lost.start, lost.end], ["none", null, null]);
  // Snow sites and stream gauges
  (0, eval)(fs.readFileSync(path.join(__dirname, "../gauges.js"), "utf8")); const G = gauges, T = Date.parse("2026-12-22T18:00:00Z"), H = 36e5;
  same(G.readSnow([{ name: "A", inches: 9, time: "2026-12-22T09:00:00-08:00" }, { name: "B", inches: 9, time: "2026-12-20T09:00:00-08:00" }], T).map(s => s.name), ["A"]); same([G.depthColor(0), G.depthColor(1.5), G.depthColor(400)], ["#c9d1cd", "#87c3f0", "#78cd82"]);
  same(G.readSite([{ stationTriplet: "1", latitude: 40, longitude: -110 }, { stationTriplet: "2", latitude: 45, longitude: -110, dataTimeZone: -9 }], { lat: 45, lon: -110.01 }), { id: "2", zone: -9 }); same(G.readSite([], { lat: 1, lon: 1 }), null);
  const week = G.readWeek([{ data: [{ stationElement: { elementCode: "SNWD" }, values: [20, 21, 90, 21, null, 22].map((value, i) => ({ date: `2026-12-22 0${i}:00`, value })) }] }], -8); same([week.depth.map(p => p[1]), W.iso(week.depth[0][0]), week.water], [[20, 21, 21, 22], "2026-12-22T08:00:00Z", null]);
  same([G.squares([-107, 39, -105.5, 39.5]), G.squares([-117, 49.5, -116.5, 50.5])], [["US -108 36"], ["US -120 48", "CA -118 48", "CA -118 50"]]);
  const seen = (status, more) => ({ geometry: { coordinates: [2, 1] }, properties: { gaugelid: status, waterbody: "Elk River", location: "Almont", status, observed: "5", units: "ft", secvalue: "1.2", secunit: "kcfs", obstime: "2026-12-22 17:00:00", action: "4", flood: "", moderate: "", major: "9", ...more } });
  same(G.readStreams({ features: [seen("minor"), seen("no_flooding", { secvalue: "", waterbody: "Elk", location: "Elk above X" }), seen("out_of_service"), seen("action", { obstime: "2026-12-20 17:00:00" })] }, T).map(s => [s.name, s.level, s.flow, s.flood, s.stages]), [["Elk River, Almont", 5, 1200, "minor", [4, null, null, 9]], ["Elk above X", 5, null, null, [4, null, null, 9]]]);
  same([G.flowUrls({ land: "US", id: "A", stages: [] }).length, G.flowUrls({ land: "US", id: "A", stages: null }).length], [1, 2]);
  const ca = (STATION_NUMBER, DATETIME, LEVEL) => ({ geometry: { coordinates: [2, 1] }, properties: { STATION_NUMBER, STATION_NAME: "A", DATETIME, LEVEL, DISCHARGE: null } }); same(G.readStreams({ features: [ca("1", "2026-12-22T17:00:00Z", 1), ca("1", "2026-12-22T16:00:00Z", 2)] }, T).map(s => [s.level, s.flow]), [[3.28084, null]]);
  const at = (h, primary) => ({ validTime: W.iso(T + h * H), primary, secondary: -999 }), flow = G.readFlow([{ observed: { primaryUnits: "ft", secondaryUnits: "kcfs", data: [at(-200, 1), at(-30, 2), at(-1, 3)] }, forecast: { primaryUnits: "ft", secondaryUnits: "kcfs", data: [at(-2, 9), at(6, 4)] } }, { flood: { categories: { major: { stage: -9999 }, action: { stage: 4 } } } }], null, T);
  same([flow.what, flow.was.map(p => p[1]), flow.next.map(p => p[1]), flow.stages.map(s => [s.name, s.at]), G.change(flow.was, 24)], ["level", [2, 3], [4], [["Near flood", 4]], 1]); same(G.change(flow.was, 60), null); same(G.readFlow([{ observed: { primaryUnits: "ft", secondaryUnits: "kcfs", data: [at(-1, 3)] } }], [null, 7, null, null], T).stages.map(s => [s.name, s.at]), [["Minor flood", 7]]);
  // Gauges by the size of their river: the largest first, by name when zoomed out and in squares closer in; graphs begin at 0 unless heights are counted from far below
  const sizes = G.readSizes({ US: ["AAAA1 BBBB1", "CCCC1", "", "", "DDDD1"], CA: ["05AA001", "", "05BB001", "", ""] }); same(["AAAA1", "CCCC1", "05BB001", "DDDD1", "EEEE1"].map(i => G.fromZoom(sizes, i)), [0, 6, 7, 9, 10]);
  same([G.asked([-110, 38, -104, 42], 5, sizes), G.asked([-110, 38, -104, 42], 6, sizes)], [["US: AAAA1,BBBB1", "CA: 05AA001"], ["US: AAAA1,BBBB1", "US: CCCC1", "CA: 05AA001"]]); same(G.asked([-110, 38, -104, 42], 7, sizes), G.squares([-110, 38, -104, 42])); same(G.asked([-110, 38, -104, 42], 5, null), G.squares([-110, 38, -104, 42]));
  assert(/where=gaugelid%20IN%20\(%27AAAA1%27,%27BBBB1%27\)&outSR/.test(G.squareUrl("US: AAAA1,BBBB1"))); assert(/STATION_NUMBER=05AA001%7C05BB001&/.test(G.squareUrl("CA: 05AA001,05BB001")));
  same([G.bottom("level", 15, 29), G.bottom("level", -3, 20), G.bottom("level", 1245, 1247), G.bottom("level", 105, 400), G.bottom("flow", 5000, 5100)], [0, -3, null, 0, 0]);
  // Heights above the sea are counted from the gauge's zero, and so are the flood stages; a zero that does not fit the reading is left alone
  const sea = { id: "X", land: "US", level: 809.75, stages: [812, 815, null, 700] }; same(G.fromZero(sea, 800.25), { ...sea, zero: 800.25, level: 9.5, stages: [11.75, 14.75, null, null] }); for (const z of [undefined, 830, 500]) same(G.fromZero(sea, z), sea); same(G.fromZero({ ...sea, level: null }, 800).zero, undefined); same(G.fromZero({ level: 1247, stages: [] }, 1240).level, 7);
  same(G.lower({ what: "level", was: [[1, 810]], next: [[2, 812]], stages: [{ name: "a", at: 815 }, { name: "b", at: 0 }] }, 800), { what: "level", was: [[1, 10]], next: [[2, 12]], stages: [{ name: "a", at: 15 }] });
  { const real = JSON.parse(fs.readFileSync(path.join(__dirname, "../rivers.json"), "utf8")), all = G.readSizes(real); assert(all.size > 5000); same([real.US.length, real.CA.length], [5, 5]); assert(Object.keys(real.zero).length > 1000 && Object.values(real.zero).every(z => z > 15 && z < 14000)); for (const i of ["AAAA9", "05BB001"]) assert(G.fromZoom(all, i) >= 0); for (const z of [3, 6]) assert(G.asked([-180, 0, 0, 90], z, all).every(q => G.squareUrl(q).length < 4000)) }
  { const lake = { level: 1594, flow: null, stages: [1617, null, 1644, 1660] }; same([G.above(lake), G.high(lake), G.shown(lake), G.shown({ ...lake, flow: 50 }), G.high({ ...lake, stages: null }), G.above({ level: 8, zero: 1400 }), G.shown({ level: 8, flow: 50 }), G.shown({ level: null, flow: 5 })], [true, 1617, "level", "flow", null, false, "level", "flow"]) }   // a lake's height above the sea
  same(G.readMore([["A", 50, -120, 5000, 40, 1.8e9 - 3600, "bc"], ["old", 50, -120, 5000, 40, 1.8e9 - 2e5, "nws"]], 1.8e12), [{ name: "A", lat: 50, lon: -120, ft: 5000, inches: 40, time: 1.8e12 - 36e5, from: "bc" }]); same(G.readMore({}), []); same(G.readMore([["A", 50, -120, 5000, 40, 1.8e9, "nws", "cdec"]], 1.8e12).map(s => G.sourceOf(s)), ["California's snow sensors"]); same([[{}, "301:CA:SNTL"], [{ net: "SNTLT" }], [{}], [{ from: "bc" }], [{ from: "nws" }]].map(a => G.sourceOf(...a)), ["SNOTEL (USDA)", "SNOLITE (USDA)", "USDA (SNOTEL or similar)", "British Columbia's snow stations", "National Weather Service list"]);
  // Offline use: the app keeps every file the page loads, takes only addresses it knows (Keep.java), and stays within OpenFreeMap's limit
  const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8"); (0, eval)(read("offline.js")); const page = read("index.html");
  for (const [, f] of page.matchAll(/<(?:script src|link rel="(?:icon|stylesheet)" href)="([^"]+)"/g)) assert(offline.SHELL.includes(f), f); for (const f of offline.SHELL) assert(fs.existsSync(path.join(__dirname, "..", f)), f);
  const FROM = [...read("android/src/Keep.java").match(/String\[\] FROM = \{([^}]*)\}/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]), known = u => assert(FROM.some(f => u.startsWith(f)), u), way = (n, step) => Array.from({ length: n + 1 }, (_, i) => ({ lat: 39.8 + i * step, lon: -105.8 + i * step, d: i * step * 141000, h: 3000 }));
  const kept = offline.plan({ abc: { live: [forecast.along(trip.places(way(30, .001))), air.along(trip.places(way(30, .001), 6)), hazard.ZONES, hazard.product({ center: "CAIC", id: 1 }), hazard.centerOf("CAIC"), ...Object.values(W.atPoint(39.8, -105.8))], still: [offline.TERRAIN + "13/1/1.png"] } }, true); same(kept.sets.map(s => [s.name, s.wifi]), [["page", false], ["trip-abc", true]]); kept.sets.flatMap(s => [...s.files, ...(s.still ?? [])]).forEach(known);
  for (const [n, step] of [[30, .001], [2000, .001], [3000, .004]]) { const sets = offline.strip("abc", "v1", offline.thin(way(n, step))); same(sets.map(s => s.name), ["map-roads-r-abc", "map-terrain-r-abc"]); assert(sets[0].files.length <= 3000 && sets[1].files.length <= 1000 && sets.every(s => new Set(s.files).size === s.files.length)); sets.flatMap(s => s.files).forEach(known); assert(n > 30 || sets[0].files.some(f => /\/14\//.test(f))) }
  same(offline.thin(way(30, .001)).length, 5); offline.far("v1", []).flatMap(s => s.files).forEach(known); offline.region("RI", "v1", [[-718000, 412000, 5000, 0, 0, 5000, -5000, 0]]).forEach(s => { assert(s.files.length); s.files.forEach(known) }); same([offline.off(), offline.app], [false, null]);
{ // A closed road takes its name from the line along it, and is cut where the name ends
  const cut = globalThis.trails.called({ points: [0, 0, 100, 0, 200, 0, 300, 0] }, [{ name: "Mine Road", points: [0, 2, 200, 2] }, { name: "Far", points: [0, 90, 300, 90] }]);
  assert.deepStrictEqual(cut, [{ name: "Mine Road", points: [0, 0, 100, 0, 200, 0] }, { name: "", points: [200, 0, 300, 0] }]);
}
  console.log("ok");
})().catch(e => { console.error(e); process.exit(1) });

// The time zone of a route: from a clock to the moment and back, over both changes of the clocks
{ (0, eval)(fs.readFileSync(path.join(__dirname, "../zone.js"), "utf8")); const Z = "America/Los_Angeles", t = Date.parse("2026-12-26T15:12:00Z");
  same(zone.parts(t, Z), [2026, 11, 26, 7, 12]); same(zone.at(Z, 2026, 11, 26, 7, 12), t); same([zone.field(t, Z), zone.read("2026-12-26T07:12", Z), zone.name(t, Z)], ["2026-12-26T07:12", t, "Pacific Time"]); same(zone.read("", Z), NaN);
  same(zone.at(Z, 2026, 11, 31, 24), Date.parse("2027-01-01T08:00:00Z")); same(zone.at(Z, 2026, 2, 8, 12), Date.parse("2026-03-08T19:00:00Z")); same(zone.at(Z, 2026, 10, 1, 0), Date.parse("2026-11-01T07:00:00Z")); same(zone.parts(Date.parse("2026-12-26T08:00:00Z"), Z)[3], 0);
  same([zone.other(t, undefined), zone.other(t, Intl.DateTimeFormat().resolvedOptions().timeZone), zone.other(t, "Asia/Kathmandu")], [false, false, true]); same([zone.known("America/Boise"), zone.known("Nowhere/At all"), zone.known(null)], [true, false, false]);
  zone.find(39, -120, async u => { if (u.includes("open-meteo")) throw Error("refused"); return { properties: { timeZone: Z } } }).then(got => same(got, Z)); }
