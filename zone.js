// Times where a route is, rather than where the device is. No page parts here, so that Node can test it. zone: a name such as America/Denver; without one, the device's own
globalThis.zone = (() => {
  const made = {}, two = v => String(v).padStart(2, "0");
  const known = z => { if (typeof z !== "string" || !z) return false; try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return true } catch { return false } };
  /** The date and the clock at a moment: [year, month 0..11, day, hour, minute] */
  function parts(t, z) {
    if (!z) { const d = new Date(t); return [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()] }
    const f = made[z] ??= new Intl.DateTimeFormat("en-US", { timeZone: z, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }), o = {}; for (const p of f.formatToParts(t)) o[p.type] = +p.value; return [o.year, o.month - 1, o.day, o.hour, o.minute];
  }
  const ahead = (t, z) => { const m = Math.floor(t / 6e4) * 6e4; return Date.UTC(...parts(m, z)) - m };
  /** The moment of a date and a clock; an hour 24 or a day 32 runs on into the next */
  function at(z, y, m, d = 1, h = 0, min = 0) { if (!z) return +new Date(y, m, d, h, min); const u = Date.UTC(y, m, d, h, min), t = u - ahead(u, z); return u - ahead(t, z) }
  /** Whether its clocks show another time than the device's at that moment */
  const other = (t, z) => !!z && ahead(t, z) !== ahead(t);
  /** "Pacific Time" */
  function name(t, z) { for (const timeZoneName of ["longGeneric", "short"]) try { const p = new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName }).formatToParts(t).find(q => q.type === "timeZoneName"); if (p) return p.value } catch { } return z }
  /** For a field of date and time, and back */
  const field = (t, z) => { const [y, m, d, h, min] = parts(t, z); return `${y}-${two(m + 1)}-${two(d)}T${two(h)}:${two(min)}` };
  const read = (text, z) => { const p = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(text); return p ? at(z, +p[1], p[2] - 1, +p[3], +p[4], +p[5]) : NaN };
  /** get(url) gives JSON. The second service knows the US only */
  async function find(lat, lon, get) {
    try { const z = (await get("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: lat.toFixed(2), longitude: lon.toFixed(2), hourly: "temperature_2m", forecast_days: 1, timezone: "auto" }))).timezone; if (known(z)) return z } catch { }
    const z = (await get(`https://api.weather.gov/points/${+lat.toFixed(2)},${+lon.toFixed(2)}`)).properties?.timeZone; if (known(z)) return z; throw Error("no time zone");
  }
  return { known, parts, at, other, name, field, read, find };
})();
