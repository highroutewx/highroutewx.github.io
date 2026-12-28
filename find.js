// The search: a button beside the map that opens a bar for a place name or coordinates. What is chosen gets the spot forecast that holding the map gives.
// Names come from Photon (komoot), made from OpenStreetMap. find.read and find.list work in the page and in Node; the rest only in the page
"use strict";
globalThis.find = (() => {
  // Coordinates as people write them: 39.64, -106.37 · 39.64N 106.37W · 39°38'24"N 106°22'12"W · 39 38.4 N, 106 22.2 W. Null when it is something else
  function read(text) {
    const t = text.trim().toUpperCase().replace(/[()[\]]/g, " ").replace(/[−–]/g, "-").replace(/[º˚]/g, "°").replace(/[’′]/g, "'").replace(/[”″]|''/g, '"').replace(/\b(?:LATITUDE|LONGITUDE|LAT|LONG|LON|LNG)\b[:=]?/g, " ").trim();
    if (!/\d/.test(t) || /[^\d\s.,;:°'"+\-NSEW]/.test(t)) return null;
    const N = String.raw`(\d+(?:\.\d+)?)`, ONE = String.raw`([NSEW])?\s*([+-])?\s*${N}\s*(?:[°:\s]\s*(?:${N}\s*(?:[':\s]\s*(?:${N}\s*"?)?)?)?)?\s*([NSEW])?`, plain = /^([+-]?\d+(?:\.\d+)?)\s*°?\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)\s*°?$/.exec(t);
    let two; if (plain) two = [1, 2].map(i => ({ v: +plain[i], side: "", sign: /^[+-]/.test(plain[i]) }));
    else {
      const half = s => { const m = new RegExp(`^${ONE}$`).exec(s.trim()); if (!m || m[1] && m[6] || +(m[4] ?? 0) >= 60 || +(m[5] ?? 0) >= 60) return null; const side = m[1] ?? m[6] ?? "", v = +m[3] + (m[4] ?? 0) / 60 + (m[5] ?? 0) / 3600; if (side && m[2]) return null; return { v: m[2] === "-" || side === "S" || side === "W" ? -v : v, side, sign: !!m[2] } };
      const cut = /[,;]/.test(t) ? t.split(/[,;]/) : /^[NSEW]/.test(t) ? t.split(/\s+(?=[NSEW])/) : t.replace(/([NSEW])\s*(?=[\d+-])/, "$1|").split("|"); if (cut.length !== 2) return null; two = cut.map(half); if (two.includes(null)) return null;
    }
    let [a, b] = two; if (/[EW]/.test(a.side) || /[NS]/.test(b.side)) { if (/[NS]/.test(a.side) || /[EW]/.test(b.side)) return null; [a, b] = [b, a] }
    let lon = b.v; if (!b.side && !b.sign && lon >= 50 && a.v >= 15) lon = -lon;   // the maps cover North America, where many leave out the minus
    return Math.abs(a.v) <= 85 && Math.abs(lon) <= 180 ? { lat: a.v, lon } : null;
  }

  const KINDS = { peak: "Peak", volcano: "Volcano", saddle: "Saddle", ridge: "Ridge", valley: "Valley", glacier: "Glacier", cliff: "Cliff", bay: "Bay", hot_spring: "Hot spring", spring: "Spring", lake: "Lake", water: "Lake", reservoir: "Reservoir", river: "River", stream: "Stream", waterfall: "Waterfall", city: "City", town: "Town", village: "Village", hamlet: "Hamlet", locality: "Locality", suburb: "Neighborhood", county: "County", state: "State", trailhead: "Trailhead", path: "Trail", alpine_hut: "Hut", wilderness_hut: "Hut", camp_site: "Campground", viewpoint: "Viewpoint", winter_sports: "Ski area", national_park: "National park", nature_reserve: "Protected area", protected_area: "Protected area", park: "Park", island: "Island", mountain_range: "Mountains" };
  // Photon's answer: places in the US and Canada, each once, streets last
  function list(answer, most = 7) {
    const seen = new Set(), all = (answer.features ?? []).filter(f => ["US", "CA"].includes(f.properties?.countrycode)).map(f => {
      const p = f.properties, street = [p.housenumber, p.street].filter(Boolean).join(" "), name = p.name || street, kind = p.osm_key === "mountain_pass" ? "Pass" : KINDS[p.osm_value] ?? "", town = p.city && p.city !== name ? p.city : "", county = p.county && !town ? /county|borough|parish|district|region/i.test(p.county) || p.countrycode !== "US" ? p.county : p.county + " County" : "";
      return { name, more: [...new Set([kind, p.name && p.housenumber ? street : "", town, county === name ? "" : county, p.state === name ? "" : p.state])].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], road: p.osm_key === "highway" && !["trailhead", "path"].includes(p.osm_value) };
    }).filter(p => { const k = p.name + "|" + p.more; return p.name && !seen.has(k) && seen.add(k) });
    return [...all.filter(p => !p.road), ...all.filter(p => p.road)].slice(0, most);
  }
  const url = (text, lat, lon) => "https://photon.komoot.io/api/?" + new URLSearchParams({ q: text, limit: 15, lang: "en", lat: lat.toFixed(1), lon: lon.toFixed(1) });
  return { read, list, url };
})();

if (typeof document !== "undefined") (() => {
  const bar = $("find"), box = $("findq"), hits = $("hits"), open = $("search"); let turn = 0, timer = 0, found = [], at = 0;
  const say = text => { found = []; hits.replaceChildren(...(text ? [el("li", { className: "soft", role: "presentation", textContent: text })] : [])); hits.hidden = !text; box.removeAttribute("aria-activedescendant"); box.setAttribute("aria-expanded", "false") };
  const shown = on => { bar.hidden = !on; open.setAttribute("aria-expanded", on); document.body.classList.toggle("finding", on); clearTimeout(timer); turn++; if (on) { menu(false); layerList(false); map.closePopup(); box.focus(); box.select(); if (box.value) look() } else { say(""); box.blur() } };
  const mark = i => { at = i; [...hits.children].forEach((li, k) => { li.setAttribute("aria-selected", k === i); if (k === i) { box.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }) } }) };
  function show(list) {
    found = list; hits.replaceChildren(...list.map((p, i) => { const li = el("li", { id: "hit" + i, role: "option", onclick: () => go(p) }, el("b", { textContent: p.name }), ...(p.more ? [el("span", { className: "soft", textContent: p.more })] : [])); return li })); hits.hidden = false; box.setAttribute("aria-expanded", "true"); mark(0);
  }
  function go(p) {
    shown(false); const where = L.latLng(p.lat, p.lon); if (!p.spot) shared.calls?.(p.lat, p.lon, p.name);
    map.setView(where, Math.max(p.wide ? 9 : 11, map.getZoom()), { animate: false }); shared.spotForecast(where);
  }
  async function look() {
    const text = box.value.trim(), mine = ++turn, spot = find.read(text); clearTimeout(timer);
    if (spot) return show([{ ...spot, spot: true, name: `${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}`, more: "Coordinates" }]);
    if (text.length < 3 || !/\p{L}/u.test(text)) return say("");
    if (offline.off()) return say("Searching by name needs a connection. Coordinates work without one.");
    try { const c = map.getCenter().wrap(), list = find.list(await fetched(find.url(text, c.lat, c.lng))); if (mine !== turn) return; list.length ? show(list) : say("Nothing found in the US or Canada.") }
    catch { if (mine === turn) say("The search did not answer. Try again.") }
  }
  open.onclick = () => shown(bar.hidden); $("findx").onclick = () => { if (box.value) { box.value = ""; turn++; say(""); box.focus() } else { shown(false); open.focus() } };
  box.oninput = () => { clearTimeout(timer); turn++; if (find.read(box.value)) look(); else { found = []; timer = setTimeout(look, 350) } };
  bar.onsubmit = e => { e.preventDefault(); if (found.length) go(found[at]); else look() };
  bar.onkeydown = e => { if (e.isComposing) return; if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shown(false); open.focus() } else if (found.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); mark((at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length) } };
  document.addEventListener("pointerdown", e => { if (!bar.hidden && !bar.contains(e.target) && !open.contains(e.target)) shown(false) }, true);
})();
