// Blowing snow: where the National Weather Service forecasts it (backup.js), and an estimate from wind and new snow elsewhere. No page parts here, so that Node can test it.
globalThis.drift = (() => {
  "use strict";
  const HOUR = 36e5, CALM = 17, WET = 22, LOOSE = 2.5, LOW = 1610;   // mph of wind that on average moves dry and wet snow (Li and Pomeroy 1997: 7.7 and 9.9 m/s); cm of new snow; meters one can see
  const lifts = temp => CALM + (WET - CALM) * Math.min(1, Math.max(0, (temp - 20) / 12));
  /** Whether the wind can move snow, for each hour of a place's forecast with the days before it (forecast.readSpot): { t, open, ridge }. The forecast is the mean of squares of 2.5 km and more, with less wind than on their ridges: there it needs 3 mph less. */
  function estimate(hours) {
    const fell = []; let bare = 0; return hours.map((h, i) => {
      if (h.temp > 33 || h.water - h.snow / .7 >= .3) bare = i + 1; fell.push(h.snow ?? 0); let loose = 0; for (let k = Math.max(bare, i - 47); k <= i; k++) loose += fell[k];   // thaw and rain bind it
      const over = h.temp > 33 || h.wind === null || loose < LOOSE ? -1 : h.wind * 1.15078 - lifts(h.temp); return { t: h.t, open: over >= 3, ridge: over >= 0 };
    });
  }
  /** What is known of a place. hours: see estimate; blow: backup.blowing, or null; now: from when the service's forecast counts */
  const place = (hours, blow, now) => ({ list: estimate(hours), blow: blow ?? null, now });
  /** Blowing snow at a time: { sure, see: meters one can see, or null }, or null. The service's word goes, but on a ridge its silence does not rule out our estimate */
  function at(p, t, ridge = false) {
    const covered = p.blow && t >= p.now - HOUR && t < p.blow.until; if (covered) { const all = p.blow.list.filter(b => t >= b[0] && t < b[1]); if (all.length) { const see = all.map(b => b[4]).filter(v => v !== null); return { sure: all.some(b => b[3]), see: see.length ? Math.min(...see) : null } } if (!ridge) return null }
    const h = p.list.length && p.list[Math.round((Math.ceil(t / HOUR) * HOUR - p.list[0].t) / HOUR)]; return h && (ridge ? h.ridge : h.open) ? { sure: false, see: null } : null;
  }
  /** Whether the wind may have carried snow onto the slopes below a ridge, at a time or in the day before it */
  const loaded = (p, t) => { for (let k = 0; k <= 24; k++) if (at(p, t - k * HOUR, true)) return true; return false };
  const low = b => b.see !== null && b.see <= LOW, name = b => b.sure ? "Blowing snow" : "Blowing snow possible";
  /** The periods from one time to another: [{ from, to, sure, see }]. A pause of up to 2 hours does not end one */
  function spells(p, from, to) {
    const out = []; for (let t = Math.floor(from / HOUR) * HOUR; t < to; t += HOUR) { const b = at(p, Math.max(t, from)); if (!b) continue; const last = out.at(-1); if (last && last.sure === b.sure && t - last.to <= 2 * HOUR) { last.to = t + HOUR; if (b.see !== null) last.see = Math.min(last.see ?? Infinity, b.see) } else out.push({ from: t, to: t + HOUR, ...b }) } return out;
  }
  const cold = hours => hours.some(h => h.temp <= 34);
  return { DAYS: 3, estimate, place, at, loaded, spells, low, name, cold };
})();
