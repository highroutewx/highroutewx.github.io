"""Writes rivers.json: how large the river at each stream gauge is, by the land that drains to it. Run by hand, about once a year: python tests/rivers.py, then tests/zeros.py
{ "US": ["ids of the largest rivers", "ids of the next", ...], "CA": [...] }; gauges that are not listed are on small streams, or nobody gives their size.
US: the drainage areas of the USGS, matched to NOAA's gauges by NOAA's own report, and otherwise by place. Canada: Water Survey of Canada."""
import concurrent.futures, csv, gzip, io, json, math, os, re, sys, urllib.parse, urllib.request

SIZES = [100000, 25000, 5000, 1000, 250]   # square kilometers
STATES = "al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy pr".split()
NOAA = "https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query?where=1%3D1&outFields=gaugelid,waterbody,location,latitude,longitude&returnGeometry=false&f=json&resultOffset="

def get(url):
    for left in (2, 1, 0):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept-Encoding": "gzip"}), timeout=75) as r:
                body = r.read(); return (gzip.decompress(body) if r.headers.get("Content-Encoding") == "gzip" else body).decode("utf-8", "replace")
        except Exception:
            if not left: raise

def usgs(state):
    rows = [l.split("\t") for l in get(f"https://waterservices.usgs.gov/nwis/site/?format=rdb&stateCd={state}&siteType=ST&siteOutput=expanded&siteStatus=active&hasDataTypeCd=iv").splitlines() if not l.startswith("#")]
    at = {k: rows[0].index(k) for k in ("site_no", "dec_lat_va", "dec_long_va", "drain_area_va")}; out = []
    for r in rows[2:]:
        try: out.append((r[at["site_no"]], float(r[at["dec_lat_va"]]), float(r[at["dec_long_va"]]), float(r[at["drain_area_va"]]) * 2.58999))
        except (ValueError, IndexError): pass
    return out

with concurrent.futures.ThreadPoolExecutor(5) as pool:
    report, canada = pool.submit(get, "https://water.noaa.gov/resources/downloads/reports/nwps_all_gauges_report.csv"), pool.submit(get, "https://api.weather.gc.ca/collections/hydrometric-stations/items?f=json&limit=9000&REAL_TIME=1&properties=STATION_NUMBER,DRAINAGE_AREA_GROSS")
    sites = [s for l in pool.map(usgs, STATES) for s in l]; gauges = []
    while True:
        page = json.loads(get(NOAA + str(len(gauges))))["features"]; gauges += [f["attributes"] for f in page]
        if len(page) < 1000: break
    twin = {r[3]: r[5].strip() for r in csv.reader(io.StringIO(report.result())) if len(r) > 5 and r[5].strip()}; canada = json.loads(canada.result())["features"]

area = {s[0]: s[3] for s in sites}; cells = {}
for s in sites: cells.setdefault((round(s[1], 1), round(s[2], 1)), []).append(s)
def near(g):   # a USGS gauge within 400 m
    la, lo = g["latitude"], g["longitude"]; best = None
    if la is None or lo is None: return None
    for a in (-.1, 0, .1):
        for b in (-.1, 0, .1):
            for s in cells.get((round(round(la, 1) + a, 1), round(round(lo, 1) + b, 1)), []):
                d = math.hypot((s[1] - la) * 111.2, (s[2] - lo) * 111.2 * math.cos(math.radians(la)))
                if d < .4 and (not best or d < best[0]): best = (d, s[3])
    return best and best[1]
def sort(pairs):
    out = [[] for _ in SIZES]
    for name, size in sorted(pairs):
        k = next((i for i, least in enumerate(SIZES) if size is not None and size >= least), None)
        if k is not None: out[k].append(name)
    return out
us = {g["gaugelid"]: area.get(twin.get(g["gaugelid"])) or near(g) for g in gauges}
# Without a size of its own: that of the nearest gauge on a river of the same name, within 80 km
named, called = {}, lambda g: re.sub(r"[^a-z ]", "", (g["waterbody"] or "").lower()).strip()
for g in gauges:
    if us[g["gaugelid"]] is not None and g["latitude"] and re.search(r" (river|r|fork|creek)$", called(g)): named.setdefault(called(g), []).append((g["latitude"], g["longitude"], us[g["gaugelid"]]))
def kin(g):
    if not g["latitude"]: return None
    all_ = [(math.hypot((a - g["latitude"]) * 111.2, (b - g["longitude"]) * 111.2 * math.cos(math.radians(a))), size) for a, b, size in named.get(called(g), [])]
    return min(all_)[1] if all_ and min(all_)[0] < 80 else None
us.update({g["gaugelid"]: kin(g) for g in gauges if us[g["gaugelid"]] is None})
ca = {f["properties"]["STATION_NUMBER"]: f["properties"]["DRAINAGE_AREA_GROSS"] for f in canada}
if len(us) < 9000 or len(ca) < 1500 or sum(v is not None for v in us.values()) < 4000: sys.exit(f"too few: {len(us)}, {len(ca)}")
res = {"US": sort(us.items()), "CA": sort(ca.items())}
HERE = os.path.join(os.path.dirname(__file__), "..", "rivers.json"); zero = json.load(open(HERE)).get("zero", {}) if os.path.exists(HERE) else {}   # what zeros.py found stays
json.dump({**{k: [" ".join(l) for l in v] for k, v in res.items()}, "zero": zero}, open(HERE, "w"), separators=(",", ":"))
print({k: [len(l) for l in v] for k, v in res.items()}, "US without a size:", sum(v is None for v in us.values()), "of", len(us))
unknown = [g for g in gauges if us[g["gaugelid"]] is None]; print([g["gaugelid"] + " " + (g["waterbody"] or "") for g in unknown[::max(1, len(unknown) // 40)]])
