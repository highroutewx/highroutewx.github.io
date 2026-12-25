// Sun, shade, twilight or night at a place and a time: where the sun stands, and whether the terrain is in its way. Nothing here touches the page
globalThis.sun = (() => {
  "use strict";
  const RAD = Math.PI / 180, FAR = 30000, EYE = 1.7;
  /** Where the sun stands: { up: degrees above the horizon, as seen through the air; from: its compass direction }. Good to about .02° (the Astronomical Almanac's short formulas) */
  function at(t, lat, lon) {
    const n = t / 864e5 - 10957.5, g = (357.528 + .9856003 * n) * RAD, long = (280.46 + .9856474 * n + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, tilt = (23.439 - 4e-7 * n) * RAD;
    const right = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long)), down = Math.asin(Math.sin(tilt) * Math.sin(long)), hour = (280.46062 + 360.98564737 * n + lon) * RAD - right, f = lat * RAD;
    const up = Math.asin(Math.sin(f) * Math.sin(down) + Math.cos(f) * Math.cos(down) * Math.cos(hour)) / RAD, from = Math.atan2(-Math.cos(down) * Math.sin(hour), Math.sin(down) * Math.cos(f) - Math.cos(down) * Math.cos(hour) * Math.sin(f)) / RAD;
    return { up: up + (up > -1 ? 1.02 / Math.tan((up + 10.3 / (up + 5.11)) * RAD) / 60 : 0), from: (from + 360) % 360 };
  }
  const between = (get, x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = get(i, j), b = get(i + 1, j), c = get(i, j + 1), d = get(i + 1, j + 1); return a === null || b === null || c === null || d === null ? null : (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v };
  /** Whether terrain hides the sun. layers, from close by to far away: [{ get(x, y): the height at a whole cell or null, x, y: the place in cells, cell: meters in one, reach: how far to follow it }]. Null without the height of the place */
  function hidden(layers, { up, from }) {
    const own = between(layers[0].get, layers[0].x, layers[0].y); if (own === null) return null; const eye = own + EYE, east = Math.sin(from * RAD), south = -Math.cos(from * RAD), rise = Math.tan((up + .27) * RAD); let d = layers[0].cell * 1.5;   // .27: the upper edge of the sun
    for (const { get, x, y, cell, reach } of layers) for (; d <= reach; d += Math.max(cell, d / 100)) {
      const h = between(get, x + east * d / cell, y + south * d / cell); if (h !== null && h - eye - .87 * d * d / 12742000 > d * rise) return true;   // the ground curves away, and the air bends light after it
    }
    return false;
  }
  // The names and colors. "day": the sun is up, and the terrain is not known (yet)
  const KINDS = { night: ["Night", "#26365f"], twilight: ["Twilight", "#8d78c9"], shade: ["Shade", "#5f8296"], sun: ["Sun", "#ffd24a"], day: ["Daylight", "#ffd24a"] };
  /** One of KINDS. Twilight: the sun is up to 6° below the horizon. blocked(sun): true, false or null */
  function kind(t, lat, lon, blocked) { const s = at(t, lat, lon); if (s.up < -6) return "night"; if (s.up < -.27) return "twilight"; const b = blocked(s); return b === null || b === undefined ? "day" : b ? "shade" : "sun" }
  return { FAR, KINDS, at, hidden, kind };
})();
