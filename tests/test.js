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
W.shade(first, px("#99ccff", "#ffff00", null, "#ff0000", "#660099"));
same([...first], [...W.SHADES.snow[0], 255, ...W.SHADES.snow[6], 255, ...W.SHADES.snow[0], 255, 0, 0, 0, 0, ...W.SHADES.rain[13], 255]);
const alone = px("#0000e1", "#ffc107"); W.shade(alone, null); same([...alone], [...W.SHADES.snow[10], 255, ...W.SHADES.hail[0], 255]);
for (const k of ["rain", "mix", "snow", "freezing"]) assert(new Set(W.SHADES[k].map(String)).size === 14);
// Recent rain, snow and hail
same(W.readTimes('<Dimension name="time">2026-12-20T12:00:00Z/2026-12-21T12:00:00Z/PT24H</Dimension>').length, 2);
same(W.rainLayers({ box: [-13000000, 6000000, -12000000, 7000000] }, 6), ["HRDPA-Prelim_2.5km_Precip-Accum6h"]); same(W.rainLayers({ box: [-13000000, 4500000, -12000000, 5500000] }, 24), ["RDPA-Prelim_10km_Precip-Accum24h-T06Z", "RDPA-Prelim_10km_Precip-Accum24h-T12Z"]);
assert(new URL(W.hailList(1, Date.UTC(2026, 11, 22, 1))).searchParams.get("start-after").endsWith("/20261221/MRMS_MESH_Max_60min_00.50_20261221-220000"));
assert(W.newestHail("<Key>a/1.grib2.gz</Key><Key>a/2.grib2.gz</Key>").endsWith("/a/2.grib2.gz")); assert.throws(() => W.newestHail("<x/>"));
const [box] = W.hailBoxes([[30, 0, 0, 90, 60]], { box: [0, 0, 20037508.34, 20037508.34], size: [1000, 1000] }); assert(Math.abs(box[1]) < .01 && Math.abs(box[3] - 500) < .01 && Math.abs(box[2] + box[4] - 1000) < .01);
// Units and wind directions
same([W.units(true).temp(14), W.units(false).temp(-3.6), W.units(true).wind(10), W.units(false).wind(10)], ["-10°", "-4°", 19, 12]); same([0, 359, 45, 200].map(W.compass), ["N", "N", "NE", "SSW"]);
console.log("ok");
