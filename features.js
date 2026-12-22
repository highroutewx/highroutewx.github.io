// Roads, trails, lifts, borders and names to lay over satellite pictures. Drawn by MapLibre from OpenFreeMap's
// OpenStreetMap data: light lines with a dark edge and white lettering, so they show on forest, snow and forecast colors.
// Like in Snow Stake, but the trails come from base.js, in the same look on every map
globalThis.featureLayer = (() => {
  const CDN = "https://cdn.jsdelivr.net/npm/";
  const FILES = [["maplibre-gl@5.24.2/dist/maplibre-gl.js", "sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF"], ["@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js", "sha384-tXYNKOHx4T02jMP7YYCtBxPIv1B5gaA5mcVPBzqMp6d7VzWzxJgI2aWF/nJLrQdS"]];
  const CONTOURS = ["maplibre-contour@0.2.0/dist/index.min.js", "sha384-tof7uhq/tluhorxY8y26FzPZxzCsiDFISkCIi6oZjlcL5F0RQoJRlWTT0wdps50A"];
  const CSS = ["maplibre-gl@5.24.2/dist/maplibre-gl.css", "sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK"];
  const EDGE = "rgba(12,16,24,.75)", WHITE = "#fff";

  const is = (...classes) => ["in", ["get", "class"], ["literal", classes]];
  const size = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
  const name = ["coalesce", ["get", "name:en"], ["get", "name"]];
  const ROADS = [   // id, filter, first zoom, color, widths by zoom, dashes
    ["track", is("track"), 12, "#e6dfd0", [12, .6, 15, 1.6, 18, 3], [4, 2]],
    ["service", is("service"), 14, WHITE, [14, .6, 18, 4]],
    ["minor", is("minor", "unclassified", "residential"), 12, WHITE, [12, .6, 15, 2, 18, 7]],
    ["path", is("path"), 12, "#b4c2a5", [12, .9, 15, 1.8, 18, 3], [2, 1.5]],
    ["rail", is("rail"), 10, "#c9ced6", [10, .7, 15, 1.8, 18, 3], [6, 2]],
    ["tertiary", is("tertiary"), 10, WHITE, [10, .6, 14, 2, 18, 9]],
    ["secondary", is("secondary"), 9, "#fffbf0", [9, .7, 14, 2.6, 18, 11]],
    ["main", is("primary", "trunk"), 7, "#fff4d6", [7, .5, 11, 1.8, 14, 3.4, 18, 14]],
    ["motorway", is("motorway"), 5, "#ffefc2", [5, .6, 10, 2.2, 14, 4.2, 18, 18]],
    ["lift", is("aerialway"), 11, "#ff8f8f", [11, 1, 15, 2.2, 18, 3.5]]];
  const wider = (w, by) => w.map((v, i) => i % 2 ? v + by : v);
  const line = (id, layer, filter, minzoom, color, width, dash) => ({ id, type: "line", source: "osm", "source-layer": layer, minzoom, filter,
    layout: { "line-join": "round", "line-cap": dash ? "butt" : "round" }, paint: { "line-color": color, "line-width": size(...width), ...(dash && { "line-dasharray": dash }) } });
  const label = (id, layer, minzoom, text, sizes, { filter, layout, font = "Regular", color = WHITE } = {}) => ({ id, type: "symbol", source: "osm", "source-layer": layer, minzoom, ...(filter && { filter }),
    layout: { "text-field": text, "text-font": [`Noto Sans ${font}`], "text-size": size(...sizes), "text-max-width": 8, ...layout },
    paint: { "text-color": color, "text-halo-color": "rgba(10,14,22,.85)", "text-halo-width": 1.3, "text-halo-blur": .6 } });
  const dot = { "text-anchor": "top", "text-offset": [0, .15] };
  const along = { "symbol-placement": "line", "symbol-spacing": 350 };
  const height = unit => { const key = unit === "m" ? "ele" : "ele_ft"; return ["case", ["has", key], ["concat", "\n", ["to-string", ["round", ["to-number", ["get", key]]]], unit === "m" ? " m" : " ft"], ""] };
  const styleFor = unit => ({ version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: { osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" }, shut: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
    layers: [
      line("state", "boundary", ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]], 3, "rgba(255,255,255,.75)", [3, .6, 10, 1.6], [4, 2]),
      line("country", "boundary", ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], 2, WHITE, [3, 1, 10, 2.4]),
      ...ROADS.filter(([id]) => !["track", "path"].includes(id)).map(([id, filter, from, , width]) => line(id + "-edge", "transportation", filter, from, EDGE, wider(width, 1.4))),
      ...ROADS.filter(([id]) => !["track", "path"].includes(id)).map(([id, filter, from, color, width, dash]) => line(id, "transportation", filter, from, color, width, dash)),
      label("water", "water_name", 8, name, [8, 11, 14, 14], { filter: ["==", ["geometry-type"], "Point"], font: "Italic", color: "#bfe4ff" }),
      label("stream", "waterway", 13, name, [13, 10.5, 16, 13], { layout: along, font: "Italic", color: "#bfe4ff" }),
      label("trail-name", "transportation_name", 13, name, [13, 10.5, 17, 13], { filter: is("path", "track"), layout: along, color: "#dbe3d1" }),
      label("lift-name", "transportation_name", 13, name, [13, 10.5, 17, 13], { filter: is("aerialway"), layout: along, color: "#ffc2c2" }),
      label("street-name", "transportation_name", 13, name, [13, 10.5, 17, 14], { filter: ["!", is("path", "track", "aerialway", "motorway", "trunk", "primary")], layout: along }),
      (({ "source-layer": _, ...l }) => ({ ...l, source: "shut" }))(label("shut-name", "", 13, ["get", "text"], [13, 10.5, 17, 13], { layout: { "symbol-placement": "line-center", "text-max-angle": 80 }, color: "#dbe3d1" })),   // closed trails and tracks, from base.js
      label("route", "transportation_name", 8, ["get", "ref"], [8, 10, 14, 12.5], { filter: ["all", is("motorway", "trunk", "primary", "secondary"), ["has", "ref"]], layout: { ...along, "text-rotation-alignment": "viewport" }, font: "Bold", color: "#fff4d6" }),
      label("poi", "poi", 14, name, [14, 10.5, 17, 12.5], { filter: ["all", ["has", "name"], is("campsite", "lodging", "hospital", "fuel", "parking", "information", "railway", "shelter", "alpine_hut", "ranger_station", "ferry_terminal")], layout: { ...dot, "symbol-sort-key": ["get", "rank"] }, color: "#e7ebf1" }),
      label("park", "park", 9, name, [9, 10.5, 13, 13], { filter: ["==", ["geometry-type"], "Point"], font: "Italic", color: "#cfeec0" }),
      label("airport", "aerodrome_label", 10, name, [10, 10.5, 14, 13], { color: "#e7ebf1" }),
      label("peak", "mountain_peak", 11, ["concat", name, height(unit)], [11, 11.5, 15, 14], { filter: ["has", "name"], font: "Bold", layout: { "icon-image": ["match", ["get", "class"], ["peak", "volcano"], "peak", ""], "icon-size": size(11, .85, 15, 1.1), "text-anchor": "top", "text-offset": [0, .6], "text-padding": ["interpolate", ["linear"], ["zoom"], 11, 26, 14, 6], "text-line-height": 1.15, "symbol-sort-key": ["get", "rank"] } }),
      label("village", "place", 10, name, [10, 11, 15, 16], { filter: is("village", "hamlet", "suburb", "neighbourhood") }),
      label("town", "place", 7, name, [7, 11, 14, 19], { filter: is("town"), font: "Bold" }),
      label("city", "place", 4, name, [4, 11, 12, 22], { filter: is("city"), layout: { "symbol-sort-key": ["get", "rank"] }, font: "Bold" }),
      label("region", "place", 4, name, [4, 11, 7, 16], { filter: is("state", "province"), layout: { "text-transform": "uppercase", "text-letter-spacing": .12 }, color: "rgba(255,255,255,.85)" })] });

  let files;
  const add = (tag, [path, integrity], more) => new Promise((done, fail) => document.head.append(Object.assign(document.createElement(tag), { crossOrigin: "anonymous", integrity, onload: done, onerror: () => fail(Error(path)), ...more(CDN + path) })));
  const load = () => files ??= (async () => {
    await Promise.all([add("link", CSS, href => ({ rel: "stylesheet", href })), (async () => { for (const f of FILES) await add("script", f, src => ({ src })) })()]);
  })().catch(e => { files = null; throw e });

  // The triangle for a summit: its middle sits on the summit, and the name goes below it
  function triangle() {
    const k = 3, c = Object.assign(document.createElement("canvas"), { width: 14 * k, height: 14 * k }).getContext("2d");
    c.scale(k, k); c.beginPath(); c.moveTo(7, 2); c.lineTo(12, 12); c.lineTo(2, 12); c.closePath();
    c.lineJoin = "round"; c.lineWidth = 2.6; c.strokeStyle = "rgba(10,14,22,.85)"; c.stroke(); c.fillStyle = WHITE; c.fill();
    return [c.getImageData(0, 0, 14 * k, 14 * k), { pixelRatio: k }];
  }
  const over = async (pane, style) => {
    await load();
    const layer = L.maplibreGL({ style, pane, interactive: false, attributionControl: false });
    return layer.on("add", () => { const gl = layer.getMaplibreMap(); gl.on("styleimagemissing", e => { if (e.id === "peak" && !gl.hasImage("peak")) gl.addImage("peak", ...triangle()) }) });
  };

  // A gray terrain map with its heights in feet, for use without a connection. The contour lines are worked out here
  // from the same public terrain tiles the page reads heights from. MapLibre's zooms are one less than Leaflet's
  // kept: from what the Android app stored (offline.js), which goes to zoom 12
  const heights = {}, HEIGHTS = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";   // the stored ones are read directly: only then does a missing one leave its place to a coarser one
  const terrain = (kept = false) => heights[kept] ??= load().then(() => add("script", CONTOURS, src => ({ src }))).then(() => {
    const source = new mlcontour.DemSource({ url: HEIGHTS, encoding: "terrarium", maxzoom: kept ? 12 : 13, worker: true, ...(kept && { id: "kept" }) });
    source.setupMaplibre(maplibregl);
    return source;
  }).catch(e => { delete heights[kept]; throw e });
  const INK = "#2c2f33", WATER = "#b9c2c9", SHORE = "#8d99a3";
  const dark = (layer, color = INK) => ({ ...layer, paint: { ...layer.paint, "text-color": color, "text-halo-color": "rgba(255,255,255,.85)", "text-halo-width": 1.4, "text-halo-blur": .4 } });
  // Contour lines with a wider one now and then: steps by zoom, in the unit
  const STEPS = { ft: { 8: [500, 1000], 10: [200, 1000], 12: [100, 500], 13: [40, 200] }, m: { 8: [200, 1000], 10: [100, 500], 12: [50, 250], 13: [20, 100] } };
  const lines = (source, unit) => ({ type: "vector", maxzoom: 14, tiles: [source.contourProtocolUrl({ multiplier: unit === "m" ? 1 : 3.28084, thresholds: STEPS[unit], contourLayer: "contours", elevationKey: "ele", levelKey: "level" })] });
  const numbers = unit => ({ id: "contour-height", type: "symbol", source: "contours", "source-layer": "contours", minzoom: 10, filter: [">", ["get", "level"], 0],
    layout: { "symbol-placement": "line", "symbol-spacing": 280, "text-field": ["concat", ["number-format", ["get", "ele"], {}], " " + unit], "text-font": ["Noto Sans Regular"], "text-size": size(10, 9.5, 14, 11.5), "text-padding": 8 } });
  const feetStyle = (source, unit, kept) => ({ version: 8, glyphs: styleFor().glyphs,
    sources: { osm: styleFor().sources.osm, shut: styleFor().sources.shut, dem: { type: "raster-dem", encoding: "terrarium", tiles: [kept ? HEIGHTS : source.sharedDemProtocolUrl], maxzoom: kept ? 12 : 13, tileSize: 256 },
      contours: lines(source, unit) },
    layers: [
      { id: "land", type: "background", paint: { "background-color": "#f3f3f1" } },
      { id: "wood", type: "fill", source: "osm", "source-layer": "landcover", filter: is("wood"), paint: { "fill-color": "#d9dcd8" } },
      { id: "ice", type: "fill", source: "osm", "source-layer": "landcover", filter: is("ice"), paint: { "fill-color": "#ffffff" } },
      { id: "shade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": .38, "hillshade-shadow-color": "#4a4f55", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#80858a" } },
      { id: "lakes", type: "fill", source: "osm", "source-layer": "water", paint: { "fill-color": WATER } },
      line("streams", "waterway", ["!=", ["get", "brunnel"], "tunnel"], 10, SHORE, [10, .5, 14, 1.4, 18, 4]),
      { id: "contour", type: "line", source: "contours", "source-layer": "contours", paint: { "line-color": "#6f6a63", "line-opacity": ["match", ["get", "level"], 1, .75, .42], "line-width": ["match", ["get", "level"], 1, 1.1, .6] } },
      line("borders", "boundary", ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]], 3, "#5b5f66", [3, .8, 12, 1.8], [5, 2, 1, 2]),
      ...ROADS.filter(([id]) => !["track", "path", "rail", "lift"].includes(id)).map(([id, filter, from, , width]) => line(id + "-edge", "transportation", filter, from, "#6d7178", wider(width, 1.2))),
      ...ROADS.map(([id, filter, from, , width, dash]) => line(id, "transportation", filter, from, dash || id === "lift" ? INK : "#fff", width, dash)),
      dark(numbers(unit), "#55504a"),
      ...styleFor(unit).layers.filter(l => l.type === "symbol").map(l => dark(l, ["water", "stream"].includes(l.id) ? "#44525e" : INK))] });
  const feet = async (pane, unit = "ft", kept = false) => { const source = await terrain(kept); return over(pane, feetStyle(source, unit, kept)) };
  // Contour lines alone, to lay over satellite pictures: light with a dark edge, so they show on snow and on forest
  const level = (major, minor) => ["match", ["get", "level"], 1, major, minor], onPhoto = paint => ({ type: "line", source: "contours", "source-layer": "contours", layout: { "line-join": "round" }, paint });
  const contourStyle = (source, unit) => ({ version: 8, glyphs: styleFor().glyphs, sources: { contours: lines(source, unit) }, layers: [
    { id: "contour-edge", ...onPhoto({ "line-color": "#14100a", "line-opacity": level(.55, .28), "line-width": level(2.6, 1.8) }) },
    { id: "contour", ...onPhoto({ "line-color": "#d5d4d0", "line-opacity": level(.6, .26), "line-width": level(1.1, .7) }) },
    { ...numbers(unit), paint: { "text-color": "#e6e5e1", "text-halo-color": "rgba(10,14,22,.85)", "text-halo-width": 1.3, "text-halo-blur": .4 } }] });
  const contours = async (pane, unit) => { const source = await terrain(); return over(pane, contourStyle(source, unit)) };

  // A Leaflet layer, once the drawing library has loaded. `pane` is the map pane it is drawn in, `unit` is ft or m for summits
  const shut = (layer, called, list) => {   // list: [{ text, line }]: written instead of the map's own labels with the names called
    const gl = layer.getMaplibreMap(), put = () => { if (layer.getMaplibreMap() !== gl) return; const names = [...new Set(called.filter(Boolean))];
      gl.getSource("shut").setData({ type: "FeatureCollection", features: list.map(l => ({ type: "Feature", properties: { text: l.text }, geometry: { type: "LineString", coordinates: l.line } })) }); gl.setFilter("trail-name", names.length ? ["all", is("path", "track"), ["!", ["in", name, ["literal", names]]]] : is("path", "track")) };
    if (gl) gl.getSource("shut") ? put() : gl.once("load", put);
  };
  return Object.assign((pane, unit) => over(pane, styleFor(unit)), { shut, feet, contours, library: [CSS, ...FILES, CONTOURS].map(([path]) => CDN + path) });
})();
