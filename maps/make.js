// Small forecast maps, made from NOAA's blend for each run, for the map zoomed out, and from Environment Canada's models. The reading and the packing are the page's own, in forecast.js.
// node maps/make.js OUT [OLD INDEX] : writes OUT/index.json and the files, or nothing when the old index already has the newest run.
// For a trial, STEPS limits the steps, and AREAS names the areas
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib");
for (const f of ["../weather.js", "../air.js", "../forecast.js"]) (0, eval)(fs.readFileSync(path.join(__dirname, f), "utf8"));
const FC = forecast, [out, old] = process.argv.slice(2), most = +(process.env.STEPS || 999), areas = (process.env.AREAS || "conus,alaska,canada").split(","), pause = s => new Promise(r => setTimeout(r, s * 1000));
async function get(url, tries = 4) {
  for (let k = 1; ; k++) try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()) } catch (e) { if (k >= tries) throw e; await pause(k * 3) }
}
const listing = async (version, area, run, what) => FC.fileTimes((await get(FC.list(FC.folder(version, area, run, what)))).toString());
async function newest() {
  const all = FC.versions((await get("https://noaa-nbm-pds.s3.amazonaws.com/?list-type=2&delimiter=/")).toString()).slice(0, 2);
  for (const run of FC.runsBefore(Date.now())) for (const version of all) if ((await Promise.all(areas.filter(a => a !== "canada").flatMap(a => [listing(version, a, run, "snowamt06").then(l => l.size > 40), listing(version, a, run, "temp").then(l => l.size > 100)]))).every(Boolean)) return { run, version };
  throw Error("no run");
}
function grid(file) {   // the whole of a file as numbers
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length), h = FC.head(buffer), v = new Float32Array(h.cols * h.rows).fill(NaN), across = Math.ceil(h.cols / h.wide);
  h.starts.forEach((s, i) => { if (!h.sizes[i]) return; const b = FC.block(h, new Uint8Array(buffer, s, h.sizes[i])), x0 = i % across * h.wide, y0 = Math.floor(i / across) * h.high; for (let y = 0; y < h.high && y0 + y < h.rows; y++) for (let x = 0; x < h.wide && x0 + x < h.cols; x++) { const n = b[y * h.wide + x]; if (n !== undefined && n !== h.none && n > -9000) v[(y0 + y) * h.cols + x0 + x] = n } });
  return { h, v };
}
(async () => {
  const { run, version } = await newest(); let was = null; try { was = JSON.parse(old && (/^https/.test(old) ? (await get(old, 2)).toString() : fs.readFileSync(old, "utf8"))) } catch { }
  if (was?.v === 1 && was.run >= run) return console.log("already made:", new Date(was.run).toISOString());
  const index = { v: 1, run, made: Date.now(), areas: {}, files: {} }, n = FC.TINY.times, stamp = new Date(run).toISOString().slice(0, 13).replace(/\D/g, ""); let missed = 0, bytes = 0, count = 0; fs.mkdirSync(out, { recursive: true });
  const work = areas.filter(a => a !== "canada").flatMap(area => [...Object.keys(FC.PARTS), "day"].map(kind => [area, kind])), lists = new Map(), times = (area, what) => { const k = area + what; if (!lists.has(k)) lists.set(k, listing(version, area, run, what)); return lists.get(k) };
  // One step of NOAA's blend, or null past its end
  async function blended(area, kind, t, h) {
    const urls = await Promise.all(FC.PARTS[kind](h).map(async what => (await times(area, what)).get(t))); if (urls.some(u => !u)) return null;
    const parts = (await Promise.all(urls.map(u => get(u)))).map(grid), g = parts[0].h; index.areas[area] ??= { cols: Math.ceil(g.cols / n), rows: Math.ceil(g.rows / n), tie: g.tie, step: g.step.map(s => s * n), rim: 40 / n };
    return { values: FC.readBlend[kind](parts.map(p => p.v), h), cols: g.cols, rows: g.rows };
  }
  // The same of Canada's models, for all of North America
  const box = FC.TINY.box, cells = { cols: Math.ceil((box[2] - box[0]) / FC.TINY.cell), rows: Math.ceil((box[3] - box[1]) / FC.TINY.cell) }, spans = new Map();
  const merc = 6378137, lit = { ...cells, lons: Array.from({ length: cells.cols }, (_, i) => (box[0] + (i + .5) * (box[2] - box[0]) / cells.cols) / merc * 180 / Math.PI), lats: Array.from({ length: cells.rows }, (_, i) => Math.atan(Math.sinh((box[3] - (i + .5) * (box[3] - box[1]) / cells.rows) / merc)) * 180 / Math.PI) };
  const edges = new Map(), deep = a => { if (!edges.has(a)) edges.set(a, times(a, "temp").then(async l => { const b = await get([...l.values()][0]); return FC.places(a, FC.head(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), lit).edge })); return edges.get(a) };   // how far inside the blend each cell is
  async function canadian(area, kind, t, h) {
    for (const layers of FC.CANADA[kind](h)) {
      if (!spans.has(layers[0])) spans.set(layers[0], get(weather.layerTimes(layers[0])).then(b => new Set(weather.readTimes(b.toString())))); if (!(await spans.get(layers[0])).has(t)) continue;
      const parts = await Promise.all(layers.map(async l => { const b = await get(FC.coverage(l, { box }, cells, t)); return FC.whole(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }));
      const mapped = FC.readCanada[kind](parts, cells, h);   // left empty where NOAA's blend has this step, which keeps the files small
      for (const a of FC.PARTS[kind] ? ["conus", "alaska"] : []) if ((await times(a, FC.PARTS[kind](h)[0])).has(t)) { const inside = await deep(a); for (let i = 0; i < inside.length; i++) if (inside[i] >= 1) for (const m of mapped) m[i] = NaN }
      index.areas[area] ??= { ...cells, flat: [box[0], box[3], (box[2] - box[0]) / cells.cols, (box[3] - box[1]) / cells.rows] }; return { values: mapped, ...cells, n: 1 };
    }
    return null;
  }
  const from = (area, ...what) => (area === "canada" ? canadian : blended)(area, ...what);
  // For the app's large widget: rain and snow of 24 hours, for each quarter of the day in which this run is the newest
  async function days(area) {
    const files = index.files[`${area} day`] = [], steps = new Map(), at = i => { if (!steps.has(i)) steps.set(i, from(area, "rain", run + i * 6 * FC.HOUR, 6)); return steps.get(i) };
    for (let first = 1; first <= 4; first++) try {
      const parts = []; for (let i = first; i < first + 4; i++) parts.push(await at(i)); steps.delete(first); if (parts.some(p => !p)) continue; const { cols, rows, n } = parts[0], last = run + (first + 3) * 6 * FC.HOUR;
      const name = `${stamp}-${area}-day-${first}.gz`, packed = zlib.gzipSync(Buffer.concat(FC.shrink("rain", FC.day(parts.map(p => p.values)), cols, rows, n)), { level: 9 }); fs.writeFileSync(path.join(out, name), packed); files.push([name, [[last, 24]]]); bytes += packed.length; count++;
    } catch (e) { missed++; steps.clear(); console.log("missed", area, "day", first, e.message) }
  }
  async function one([area, kind]) {
    if (kind === "day") return days(area);
    const steps = FC.steps(run, run + 1).slice(0, most), files = index.files[`${area} ${kind}`] = [];
    for (let start = 0; start < steps.length; start += FC.TINY.steps) {
      const got = (await Promise.all(steps.slice(start, start + FC.TINY.steps).map(async t => {
        const h = FC.span(run, t);
        try {
          const got = await from(area, kind, t, h); return got && { at: [t, h], planes: FC.shrink(kind, got.values, got.cols, got.rows, got.n) };
        } catch (e) { missed++; console.log("missed", area, kind, new Date(t).toISOString(), e.message); return null }
      }))).filter(Boolean); if (!got.length) continue;
      const name = `${stamp}-${area}-${kind}-${start / FC.TINY.steps}.gz`, packed = zlib.gzipSync(Buffer.concat(got.flatMap(s => s.planes)), { level: 9 }); fs.writeFileSync(path.join(out, name), packed); files.push([name, got.map(s => s.at)]); bytes += packed.length; count += got.length;
    }
  }
  const north = areas.includes("canada") ? [...Object.keys(FC.CANADA), "day"].map(kind => ["canada", kind]) : [];
  await Promise.all([work, work, north].map(async list => { while (list.length) await one(list.shift()) }));   // Canada's server gets 4 steps at a time
  if (missed > count / 20) throw Error(`${missed} steps missed`);   // the maps of the run before stay
  fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index)); console.log(`${new Date(run).toISOString()}: ${count} steps, ${(bytes / 1e6).toFixed(1)} MB, ${missed} missed`);
  for (const [k, f] of Object.entries(index.files)) console.log(k, f.map(([name]) => Math.round(fs.statSync(path.join(out, name)).size / 1024)).join(" "), "KB");
})().catch(e => { console.error(e); process.exit(1) });
