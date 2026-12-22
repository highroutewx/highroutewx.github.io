"""Adds to rivers.json, after tests/rivers.py: "zero", for gauges that give the water's height above the sea or another far point, where to count from instead, in feet.
US: the gauge's own zero. That is NOAA's reading less the gauge height that the USGS has for the same time, or the height of the zero in NOAA's report of all gauges or in the USGS's list. Canada: the lowest level on record, as no zero is published ("CA" ids).
Run by hand: python tests/zeros.py"""
import collections, concurrent.futures, csv, datetime, io, json, os, sys, time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

HERE = os.path.join(os.path.dirname(__file__), "..", "rivers.json"); FT = 3.28084
NOAA = "https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query?where=units%3D%27ft%27&outFields=gaugelid,observed,obstime&returnGeometry=false&f=json&resultOffset="
def get(url):
    for left in (1, 0):
        try:
            with urlopen(Request(url, headers={"User-Agent": "curl/8.0"}), timeout=45) as r: return r.read().decode("utf-8", "replace")
        except HTTPError as e:
            if e.code == 404: return ""   # none of these gauges
            if not left: raise
        except Exception:
            if not left: raise
def number(v):
    try: v = float(v); return v if v > -900 else None
    except (TypeError, ValueError): return None
def when(t): return datetime.datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp()

def america():
    rows = []
    for start in (0, 10000): rows += [f["attributes"] for f in json.loads(get(NOAA + str(start)))["features"]]
    report = list(csv.reader(io.StringIO(get("https://water.noaa.gov/resources/downloads/reports/nwps_all_gauges_report.csv")))); twin = {r[3]: r[5].strip() for r in report[1:] if r[5].strip().isdigit() and 8 <= len(r[5].strip()) <= 15}
    listed = {r[3]: [v for v in map(number, r[-7:]) if v is not None] for r in report[1:]}   # the last columns: the zero above several seas
    high = {g["gaugelid"]: g for g in rows if (number(g["observed"]) or 0) > 40}; ask = {twin[i]: i for i in high if i in twin}; sites = sorted(ask); out = {}
    def some(k):
        found = json.loads(get("https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=00065&period=PT6H&sites=" + ",".join(sites[k:k + 60])) or '{"value":{"timeSeries":[]}}')
        return [(s["sourceInfo"]["siteCode"][0]["value"], [(when(v["dateTime"]), number(v["value"])) for part in s["values"] for v in part["value"]]) for s in found["value"]["timeSeries"]]
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for part in pool.map(some, range(0, len(sites), 60)):
            for site, values in part:
                g = high[ask[site]]; at = when(g["obstime"].replace(" ", "T") + "+00:00"); near = min((v for v in values if v[1] is not None), key=lambda v: abs(v[0] - at), default=None)
                if near and abs(near[0] - at) < 3600 and -5 < near[1] < 100 and float(g["observed"]) - near[1] > 15: out[g["gaugelid"]] = round(float(g["observed"]) - near[1], 1)
    first = len(out); fits = lambda i, z: z > 15 and -3 < float(high[i]["observed"]) - z < 100
    for i in high:
        z = [v for v in listed.get(i, []) if fits(i, v)]
        if i not in out and z: out[i] = round(max(z), 1)
    second = len(out); left = [twin[i] for i in high if i in twin and i not in out]
    def heights(k):
        rows = [l.split("\t") for l in get("https://waterservices.usgs.gov/nwis/site/?format=rdb&sites=" + ",".join(left[k:k + 80])).splitlines() if l and not l.startswith("#")]
        if not rows: return []
        a, b = rows[0].index("site_no"), rows[0].index("alt_va"); return [(r[a], number(r[b])) for r in rows[2:]]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for part in pool.map(heights, range(0, len(left), 80)):
            for site, z in part:
                if z is not None and fits(ask[site], z): out[ask[site]] = round(z, 1)
    rest = [i for i in high if float(high[i]["observed"]) > 100 and i not in out]; kinds = {r[3]: r[23] for r in report[1:]}; print("by comparing", first, "from the report", second - first, "from the USGS", len(out) - second, "| without:", collections.Counter(kinds.get(i, "")[:2] for i in rest), rest[::max(1, len(rest) // 12)])
    print("US: above 40 ft", len(high), "with a USGS number", len(ask), "zero found", len(out), "| over 100 ft", sum(float(g["observed"]) > 100 for g in high.values()), "of these found", sum(float(high[i]["observed"]) > 100 for i in out)); return out

def canada():
    base = "https://api.weather.gc.ca/collections/hydrometric-annual-statistics/items?f=json&limit=10000&DATA_TYPE_EN=Water%20Level&properties=STATION_NUMBER,MIN_DATE,MIN_VALUE&skipGeometry=true&offset="
    first = json.loads(get(base + "0")); pages = [first]
    with concurrent.futures.ThreadPoolExecutor(4) as pool: pages += pool.map(lambda o: json.loads(get(base + str(o))), range(10000, first["numberMatched"], 10000))
    years = collections.defaultdict(list)
    for p in pages:
        for f in p["features"]:
            q = f["properties"]; v = number(q["MIN_VALUE"])
            if v is not None and q["MIN_DATE"]: years[q["STATION_NUMBER"]].append((q["MIN_DATE"], v))
    out = {}   # only the years counted from the same point as the last one
    for i, all_ in years.items():
        last = max(all_)[1]; low = min(v for _, v in all_ if abs(v - last) < 15)
        if low > 15: out[i] = round(low * FT, 1)
    print("Canada: stations with yearly lows", len(years), "counted from far below", len(out)); return out

t = time.time(); parts = {"us": america, "ca": canada}; names = sys.argv[1:] or list(parts)   # "us" or "ca" alone keeps the other as it was
with concurrent.futures.ThreadPoolExecutor(2) as pool: found = {n: f.result() for n, f in [(n, pool.submit(parts[n])) for n in names]}
data = json.load(open(HERE)); kept = {i: z for i, z in data.get("zero", {}).items() if ("ca" if i[:2].isdigit() else "us") not in found}
for f in found.values(): kept.update(f)
data["zero"] = dict(sorted(kept.items())); json.dump(data, open(HERE, "w"), separators=(",", ":")); print(len(kept), "zeros,", os.path.getsize(HERE), "bytes,", round(time.time() - t), "s")
