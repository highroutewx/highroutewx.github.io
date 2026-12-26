// Weather fronts and pressure centers, from the coded charts of NOAA's Weather Prediction Center. Nothing here touches the page
globalThis.fronts = (() => {
  "use strict";
  const HOUR = 36e5, LIST = "https://api.weather.gov/products?type=COD&limit=100", text = id => `https://api.weather.gov/products/${id}`;
  // The newest chart of now in tenths of a degree (ASUS02), and the last forecasts (FSUS02: 12 and 24 hours in one, 36 and 48 in another)
  function wanted(list) { const of = id => list.filter(p => p.wmoCollectiveId === id).sort((a, b) => Date.parse(b.issuanceTime) - Date.parse(a.issuanceTime)); return [...of("ASUS02").slice(0, 2), ...of("FSUS02").slice(0, 5)].map(p => ({ id: p.id, issued: Date.parse(p.issuanceTime), ahead: p.wmoCollectiveId === "FSUS02" })) }
  // 3991 is 39° N, 91° W; 3910910 is 39.1° N, 91.0° W
  const place = c => c.length === 7 ? [+c.slice(0, 3) / 10, -c.slice(3) / 10] : c.length > 2 && c.length < 6 ? [+c.slice(0, 2), -c.slice(2)] : null;
  function near(day, hour, issued) { let best = null; for (let k = -3; k <= 5; k++) { const d = new Date(issued + k * 24 * HOUR); if (d.getUTCDate() !== day) continue; const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day, hour); if (best === null || Math.abs(t - issued) < Math.abs(best - issued)) best = t } return best }
  const KIND = { COLD: "cold", WARM: "warm", STNRY: "still", OCFNT: "occluded", TROF: "trough" };
  /** One product as charts: [{ valid, ahead, highs, lows: [{ mb, at }], lines: [{ kind, points }] }] */
  function read(words, issued) {
    const charts = []; let chart = null, row = null;
    for (const raw of words.split("\n")) {
      const line = raw.trim(), valid = /VALID (\d{6})Z/.exec(line);
      if (valid) { const v = valid[1], prog = /PROG/.test(line), t = prog ? near(+v.slice(0, 2), +v.slice(2, 4), issued) : near(+v.slice(2, 4), +v.slice(4), issued); chart = { valid: t, ahead: prog, rows: [] }; row = null; if (t !== null) charts.push(chart); continue }
      const [first, ...rest] = line.split(/\s+/); if (!chart) continue;
      if (/^[A-Z]+$/.test(first)) { row = KIND[first] || first === "HIGHS" || first === "LOWS" ? { name: first, codes: rest } : null; if (row) chart.rows.push(row) } else if (/^[\d\s]+$/.test(line) && line) row?.codes.push(first, ...rest); else row = null;
    }
    return charts.map(({ valid, ahead, rows }) => {
      const centers = name => rows.filter(r => r.name === name).flatMap(r => { const out = []; for (let i = 0; i + 1 < r.codes.length; i += 2) { const mb = +r.codes[i], at = place(r.codes[i + 1]); if (mb > 850 && mb < 1100 && at) out.push({ mb, at }) } return out });
      return { valid, ahead, highs: centers("HIGHS"), lows: centers("LOWS"), lines: rows.filter(r => KIND[r.name]).map(r => ({ kind: KIND[r.name], points: r.codes.map(place).filter(Boolean).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]) })).filter(l => l.points.length > 1) };
    });
  }
  /** One chart for each time, the later issue counting: products newest first, as wanted() gives them */
  function merge(products) { const got = new Map(); for (const { words, issued } of products) for (const c of read(words, issued)) { const had = got.get(c.valid); if (!had || had.ahead && !c.ahead) got.set(c.valid, c) } const all = [...got.values()].sort((a, b) => a.valid - b.valid), now = all.filter(c => !c.ahead).at(-1) ?? null; return { now, all: all.filter(c => c === now || c.ahead && (!now || c.valid > now.valid)) } }
  const pick = ({ now, all }, t) => { if (t === null) return now; const best = all.reduce((a, c) => !a || Math.abs(c.valid - t) < Math.abs(a.valid - t) ? c : a, null); return best && Math.abs(best.valid - t) <= 6.5 * HOUR ? best : null };

  // ---- Drawing, in the usual signs. Points run so that a front moves to the left of its line
  const COLORS = { cold: "#3d8bff", warm: "#ff4b4b", occluded: "#c06bff", trough: "#ffb066" }, DARK = "#04130ccc";
  function curve(p, step = 5) {   // a smooth line through the points
    const out = [p[0]]; for (let i = 0; i + 1 < p.length; i++) { const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], d = p[i + 2] ?? c, n = Math.min(60, Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step))); for (let k = 1; k <= n; k++) { const t = k / n, f = j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3); out.push([f(0), f(1)]) } } return out;
  }
  function draw(x, chart, project, [w, h], size = 1) {
    x.lineJoin = x.lineCap = "round"; const run = (p, color, width) => { x.beginPath(); p.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.strokeStyle = color; x.lineWidth = width; x.stroke() };
    for (const { kind, points } of chart.lines) {
      const raw = points.map(project), box = [0, 1].map(k => [Math.min(...raw.map(p => p[k])), Math.max(...raw.map(p => p[k]))]); if (box[0][1] < -40 || box[0][0] > w + 40 || box[1][1] < -40 || box[1][0] > h + 40) continue;
      const line = curve(raw), far = [0]; for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])); const whole = far.at(-1); if (whole < 8) continue;
      if (kind === "trough") { x.setLineDash([9 * size, 7 * size]); run(line, DARK, 3.6 * size); run(line, COLORS.trough, 1.8 * size); x.setLineDash([]); continue }
      let i = 1; const at = d => { while (i < line.length - 1 && far[i] < d) i++; while (i > 1 && far[i - 1] > d) i--; const t = (d - far[i - 1]) / (far[i] - far[i - 1] || 1), a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: a[0] + t * (b[0] - a[0]), y: a[1] + t * (b[1] - a[1]), dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l } };
      const n = Math.max(1, Math.round(whole / (27 * size))), gap = whole / n, signs = Array.from({ length: n }, (_, k) => ({ ...at((k + .5) * gap), k }));
      const sign = ({ x: px, y: py, dx, dy, k }, grow) => { const round = kind === "warm" || kind !== "cold" && k % 2 === 1, side = kind === "still" && round ? -1 : 1, r = 5.6 * size + grow; x.save(); x.translate(px, py); x.rotate(Math.atan2(dy, dx)); x.scale(1, side); x.beginPath(); if (round) x.arc(0, 0, r, Math.PI, 0); else { x.moveTo(-r, 0); x.lineTo(0, -r * 1.75); x.lineTo(r, 0) } x.closePath(); x.fillStyle = grow ? DARK : kind === "still" ? round ? COLORS.warm : COLORS.cold : COLORS[kind]; x.fill(); x.restore() };
      run(line, DARK, 5.6 * size); signs.forEach(s => sign(s, 1.6 * size));
      if (kind === "still") for (let k = 0; k < n; k++) { const part = [at(k * gap), ...line.filter((_, j) => far[j] > k * gap && far[j] < (k + 1) * gap).map(([a, b]) => ({ x: a, y: b })), at((k + 1) * gap)].map(p => [p.x, p.y]); run(part, k % 2 ? COLORS.warm : COLORS.cold, 2.8 * size) } else run(line, COLORS[kind], 2.8 * size); signs.forEach(s => sign(s, 0));
    }
    x.textAlign = "center"; x.textBaseline = "middle"; const taken = [];
    for (const [list, letter, color] of [[chart.lows, "L", "#ff5a5a"], [chart.highs, "H", "#62a8ff"]]) for (const { mb, at } of [...list].sort((a, b) => letter === "L" ? a.mb - b.mb : b.mb - a.mb)) {
      const [px, py] = project(at); if (px < -20 || py < -20 || px > w + 20 || py > h + 20 || taken.some(q => Math.hypot(q[0] - px, q[1] - py) < 34 * size)) continue; taken.push([px, py]);
      for (const [words, font, dy, wide] of [[letter, `800 ${25 * size}px Figtree,sans-serif`, 0, 5], [String(mb), `700 ${11 * size}px Figtree,sans-serif`, 19, 3.5]]) { x.font = font; x.strokeStyle = "#04130c"; x.lineWidth = wide * size; x.strokeText(words, px, py + dy * size); x.fillStyle = dy ? "#fff" : color; x.fillText(words, px, py + dy * size) }
    }
  }
  return { LIST, COLORS, text, wanted, read, merge, pick, curve, draw };
})();
