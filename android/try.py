"""Tries the app on a running emulator: try.py <debug.apk> <picture folder>. The app shows the live page, so that has to be this version"""
import json, pathlib, re, subprocess, sys, time, urllib.request
import websocket

APP = "io.github.highroutewx.highroute"
out = pathlib.Path(sys.argv[2]); out.mkdir(exist_ok=True)
def adb(*a, raw=False):
    r = subprocess.run(["adb", *a], capture_output=True, timeout=90)
    return r.stdout if raw else r.stdout.decode(errors="replace")
def shell(c): return adb("shell", c)
n = 0
def look(name):
    global n; n += 1
    (out / f"{n:02d}-{name}.png").write_bytes(adb("exec-out", "screencap", "-p", raw=True))
def front(): return re.search(r"mCurrentFocus=(.*)", shell("dumpsys window")).group(1)
def why():   # what Android says of the app: whether it runs, its crashes, and why it ended before
    run = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True, timeout=60); told = lambda c: (lambda r: r.stdout + r.stderr)(run(c))
    print("the emulator:", told("adb devices; pgrep -af qemu | cut -c1-120; free -m; df -h / | tail -1; tail -40 emulator.log; sudo dmesg | grep -iE 'killed process|out of memory|segfault|qemu' | tail -8"), flush=True)
    return "\n".join(["pid: " + shell(f"pidof {APP}").strip(), shell("logcat -b crash -d -t 60"), shell(f"dumpsys activity exit-info {APP}")[:2500]])
def page(js, gesture=False):
    for go in range(4):
        try: return ask(js, gesture)
        except OSError as no:
            print("no answer from the page:", no, "\n" + why(), flush=True)
            if go == 3: raise
            if not shell(f"pidof {APP}").strip(): check("the app still runs", False); start(); time.sleep(12)
            time.sleep(4)
def ask(js, gesture):
    pid = shell(f"pidof {APP}").strip()
    adb("forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid}")
    t = [t for t in json.load(urllib.request.urlopen("http://localhost:9333/json", timeout=20)) if t["type"] == "page"][0]
    ws = websocket.create_connection(t["webSocketDebuggerUrl"], suppress_origin=True, timeout=60)
    ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": js, "awaitPromise": True, "returnByValue": True, "userGesture": gesture}}))
    while True:
        m = json.loads(ws.recv())
        if m.get("id") == 1: ws.close(); return m["result"]["result"].get("value", m["result"].get("exceptionDetails"))
def tap(pattern):
    shell("uiautomator dump /sdcard/u.xml")
    m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % pattern, shell("cat /sdcard/u.xml"), re.I)
    if not m: return False
    a, b, c, d = map(int, m.groups()); shell(f"input tap {(a+c)//2} {(b+d)//2}"); return True
bad = []
def check(what, ok, more=""):
    print("ok  " if ok else "BAD ", what, more, flush=True)
    if not ok: bad.append(what)
def until(js, seconds, every=3):
    end = time.time() + seconds
    while True:
        got = page(js)
        if got is True or time.time() > end: return got is True
        time.sleep(every)
def start(): shell(f"am start -W -n {APP}/.Main")
KEPT = "JSON.parse(HighRouteApp.kept())"

print(adb("install", "-r", sys.argv[1])); shell("input keyevent 82")
print(shell("cmd overlay enable-exclusive --category com.android.internal.display.cutout.emulation.hole")); time.sleep(6)   # a camera in the screen
start(); time.sleep(30); look("start"); tap("Got it"); time.sleep(2)   # Android's own hint, the first time an app fills the screen
check("page is open", page("document.querySelectorAll('#layers [data-k]').length") == 12, str(page("navigator.userAgent + ' ' + innerWidth + 'x' + innerHeight")))
tall = int(re.search(r"x(\d+)", shell("wm size")).group(1)); size = "innerHeight*devicePixelRatio"
check("the map fills the screen", page(size) > tall - 10, f"{page(size)} of {tall}")
check("the buttons stay clear of the camera", page("HighRouteApp.top()>0&&document.getElementById('top').getBoundingClientRect().top>=HighRouteApp.top()") is True, str(page("[HighRouteApp.top(),document.getElementById('top').getBoundingClientRect().top].join()")))
check("the app tells its version", page("HighRouteApp.version()") > 0, str(page("HighRouteApp.version()")))
check("offline use is there", page("!document.getElementById('offopen').hidden") is True)
check("the page itself is kept", until(f"!!{KEPT}.sets.page?.at", 60), str(page("HighRouteApp.kept()")))
bar = lambda: re.findall(r"type=statusBars[^\n]*visible=(\w+)", shell("dumpsys window"))[:1] == ["true"]
check("the clock and icons are over the map", bar() and page("HighRouteApp.top()") > 0)
page("document.getElementById('about').showModal()"); shell("input keyevent 4"); time.sleep(2)
check("Back closes a window", page("document.getElementById('about').open") is False and APP in front())

# Full screen: only the map. Back brings the buttons, the clock and the icons back
page("document.getElementById('bare').click()"); time.sleep(3); look("full")
check("full screen shows only the map", page("getComputedStyle(document.getElementById('top')).display") == "none" and page(size) > tall - 10 and not bar())
shell("input keyevent 4"); time.sleep(3); check("Back leaves full screen", page("document.body.classList.contains('bare')") is False and page(size) > tall - 10 and APP in front() and bar()); look("map")

# A long press on the map opens the forecast of the spot, a tap does not
page("[...document.querySelectorAll('#mode button')][1].click()"); time.sleep(3); shell("input tap 540 1150"); time.sleep(3)
check("a tap opens no forecast", page("!!document.querySelector('.spotf')") is False)
shell("input swipe 540 1150 540 1150 1200"); check("a long press opens the forecast", until("!!document.querySelector('.spotf table')", 30)); look("spot")
page("map.closePopup();[...document.querySelectorAll('#mode button')][0].click()"); time.sleep(2)

# Where am I: Android asks once, then the map goes there
adb("emu", "geo", "fix", "-105.7770", "39.7980"); page("document.getElementById('where').click()", True); time.sleep(4); look("place")
check("Android asks for the location", tap("While using the app") or tap("Only this time"), front())
for _ in range(12): adb("emu", "geo", "fix", "-105.7770", "39.7980"); time.sleep(2)
there = "Math.abs(map.getCenter().lng+105.777)<.05"
if page(there) is not True: page("document.getElementById('where').click()", True); [(adb("emu", "geo", "fix", "-105.7771", "39.7981"), time.sleep(2)) for _ in range(6)]
check("the map shows where I am", page(there) is True, str(page("JSON.stringify([map.getCenter(),document.getElementById('say').textContent])"))); look("here")

page("(()=>{const i=document.createElement('input');i.type='file';document.body.append(i);i.click()})()", True); time.sleep(4)
check("choosing a file opens the file list", APP not in front(), front()); shell("input keyevent 4"); time.sleep(2)
page("(()=>{const a=document.createElement('a');a.href='https://www.example.com/';a.target='_blank';document.body.append(a);a.click()})()", True); time.sleep(8)
check("links open outside the app", APP not in front(), front()); start(); time.sleep(3)
check("the app takes no other addresses", page("""HighRouteApp.keep('{"sets":[{"name":"x","files":["https://www.example.com/a"]}]}')""") is False)

# A route over Berthoud Pass, tomorrow at 8, saved for offline use with the button
page("""(()=>{const d=new Date();d.setDate(d.getDate()+1);d.setHours(8,0,0,0);const a=[39.798,-105.777],b=[39.812,-105.806];
  localStorage.setItem('highroute-routes',JSON.stringify({open:'trial1',routes:[{id:'trial1',name:'Berthoud',type:'hike',pace:'normal',start:+d,points:[{id:'p1',lat:a[0],lon:a[1]},{id:'p2',lat:b[0],lon:b[1],line:[a,b],how:'straight'}]}]}));
  set.mode='route';set.at=[...a,13];keep();location.reload()})()"""); time.sleep(15)
OPEN = "(()=>{const b=[...document.querySelectorAll('#plan button')].find(b=>b.textContent==='Forecast');b?.click();return !!b})()"
READY = "/On the way/.test(document.getElementById('trip').textContent)&&!/Working out|Checking for/.test(document.getElementById('trip').textContent)"
WORDS = "JSON.stringify([...document.querySelectorAll('#trip .wx, #trip .risk, #trip .alert summary')].map(e=>e.textContent))"
opened = page(OPEN) is True and until(READY, 60)
if not opened: print("the weather service did not answer, trying again:", page("(()=>{const b=[...document.querySelectorAll('#trip button')].find(b=>b.textContent==='Try again');b?.click();return !!b})()")); opened = until(READY, 60)
check("the route opens", opened); time.sleep(5); look("route"); online = page(WORDS)
page("document.querySelector('#trip .keeping button').click()", True); begun = time.time()
check("the route is saved", until(f"(()=>{{const s={KEPT};return s.doing===null&&['trip-trial1','map-base','map-roads-r-trial1','map-terrain-r-trial1'].every(n=>s.sets[n]?.at&&!s.sets[n].trouble)}})()", 240), f"{time.time()-begun:.0f} s {page('HighRouteApp.kept()')}")
time.sleep(4); check("Android asks about notifications", tap("Allow"), front()); time.sleep(2); look("saved"); print(page("document.querySelector('#trip .keeping').textContent"))
check("the forecasts around it are kept", until(f"!!{KEPT}.sets['near-trial1']?.at", 60), str(page("HighRouteApp.kept()")))
page("openSpot(39.6403,-106.3742)"); check("a spot to keep opens", until("!!document.querySelector('#detail .days')", 40))
page("[...document.querySelectorAll('#detail button')].find(b=>b.textContent==='Save for offline').click()", True)
check("the spot is kept", until(f"!!Object.entries({KEPT}.sets).find(([k])=>k.startsWith('spot-'))?.[1].at", 60), str(page("HighRouteApp.kept()"))); look("spot-kept"); page("document.getElementById('detail').close()")
NEAR = "(async()=>{const r=forecast.readSpot(await %s,Date.now());return JSON.stringify([r.height,r.hours[12].t,r.hours[12].temp])})()"; live = json.loads(page(NEAR % "fetched(forecast.spot(39.70,-105.70))"))
check("a job is planned", APP in shell("dumpsys jobscheduler") and "KeepJob" in shell("dumpsys jobscheduler"))
page("document.querySelector('#trip .shut').click();document.getElementById('offopen').click()"); time.sleep(2); look("window")

# Export: the route's file goes to Android's share menu
PRESS = "(()=>{const b=[...document.querySelectorAll('#book button')].find(b=>b.textContent==='%s');b?.click();return !!b})()"
page("document.getElementById('rlist').click()"); page(PRESS % "Export", True); time.sleep(1); look("export"); page(PRESS % "With times", True); time.sleep(8); look("share")
check("the share menu opens", APP not in front(), front()); sent = shell(f"run-as {APP} cat cache/share/Berthoud.gpx")
check("the file has the route and its times", sent.count("<trkpt") > 20 and sent.count("<time>") > 20 and "Arrive" in sent and sent.strip().endswith("</gpx>"), sent[:300])
shell("input keyevent 4"); time.sleep(3); check("Back returns to the app", APP in front(), front()); page("document.getElementById('book').close()")

# The widgets: added with the button of a spot's full forecast, set up for the route's start, and tapped
def widget_ids(): return re.findall(r"id=(\d+)", (re.search(r"Widgets:(.*?)\n\s*\nHosts", shell("dumpsys appwidget"), re.S) or [""])[0]) or re.findall(r"\[\d+\] id=(\d+)", shell("dumpsys appwidget"))
def texts():
    shell("uiautomator dump /sdcard/u.xml"); return [t for t in re.findall(r'text="([^"]*)"', shell("cat /sdcard/u.xml")) if t]
def shows(ok, seconds=45):   # waits for the widget's forecast
    end = time.time() + seconds
    while True:
        got = texts()
        if ok(got) or time.time() > end: return got
        time.sleep(3)
page("openSpot(47.6062,-122.3321)"); check("a spot opens", until("!!document.querySelector('#detail .days')", 40)); look("full-forecast")
page("[...document.querySelectorAll('#detail button')].find(b=>b.textContent==='Add a home screen widget').click()", True); time.sleep(5); look("widget-offer")
check("the home screen offers the widget", tap("Add to home screen") or tap("Add automatically") or tap("Add")); time.sleep(8); look("widget-setup")
if "WidgetSetup" in front(): check("its spot is chosen in the setup", 'checked="true"' in shell("uiautomator dump /sdcard/u.xml; cat /sdcard/u.xml")); tap("Save"); time.sleep(12)
ids = widget_ids(); check("a widget is there", bool(ids), str(ids))
if APP in front(): page("document.getElementById('detail').close()")
weather = lambda got: any(re.fullmatch(r"-?\d+\u00b0", t) for t in got) and any("mph" in t for t in got)
shell("input keyevent 3"); time.sleep(3); got = shows(weather); look("widget"); print(shell("logcat -d -s HighRouteWidget AndroidRuntime"))
check("it shows the temperature and wind", weather(got), str(got))
for _ in ids[-1:]:
    shell(f"am start -n {APP}/.WidgetSetup -a android.appwidget.action.APPWIDGET_CONFIGURE --ei appWidgetId {ids[-1]}"); time.sleep(4); look("widget-setup-again"); had = texts()
    check("the setup offers the route and the location", "Route: Berthoud" in had and any(t.startswith("My location") for t in had), str(had))
    tap("Next 5 days"); tap("Route: Berthoud"); tap("Save"); time.sleep(3); shell("input keyevent 3"); time.sleep(3); byday = lambda got: "Berthoud" in got and sum(t in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun") for t in got) >= 3; got = shows(byday); look("widget-days")
    flat = " ".join(got).replace("&#10;", " ").replace("\n", " "); check("each day has its high and low", len(re.findall(r"(?:H )?-?\d+\u00b0 (?:L )?-?\d+\u00b0", flat)) >= 3, flat)
    check("it follows the route, by day", byday(got), str(got)); print(shell("logcat -d -s HighRouteWidget AndroidRuntime"))
    shell("cmd uimode night yes"); time.sleep(5); look("widget-night"); shell("cmd uimode night no"); time.sleep(3)
    def turn():   # to the widget's page: the launcher can start anew with its first one
        for _ in range(3):
            if "Berthoud" in texts(): break
            shell("input swipe 900 1100 150 1100 300"); time.sleep(2)
    turn(); tap("Berthoud"); time.sleep(8); look("widget-tapped"); check("a tap opens the spot's full forecast", APP in front() and until("document.getElementById('detail').open&&location.hash.startsWith('#spot=39.798')", 20), str(page("location.hash")))
    page("document.getElementById('detail').close()")
    try:   # made narrow with the home screen's own handles, for a picture of the small one
        shell("input keyevent 3"); time.sleep(3); turn(); full = texts(); box = [int(n) for n in re.search(r'resource-id="android:id/background"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', shell("cat /sdcard/u.xml")).groups()]; x, y = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
        for _ in range(3):   # the first touch only closes the tip about the settings
            shell(f"input swipe {x} {y} {x} {y} 1200"); time.sleep(2); shell(f"input swipe {box[2]} {y} {box[0] + (box[2] - box[0]) * 45 // 100} {y} 1500"); time.sleep(2); shell(f"input tap {x} 1500"); time.sleep(5); got = texts()
            if "Berthoud" in got and "Mon" not in got: break
        print("small:", got); look("widget-small")
    except Exception as no: print("no small widget:", no)
    check("the widget's job is planned", "WidgetJob" in shell("dumpsys jobscheduler"))
start(); time.sleep(2)

# The map widget: where the launcher puts it does not matter, so its picture is read from the app's own files
before = set(widget_ids()); check("the home screen can take a map", page("HighRouteApp.addMap(39.798,-105.777,'Berthoud Pass')", True) is True); time.sleep(5)
tap("Add to home screen") or tap("Add automatically") or tap("Add"); time.sleep(8); look("map-setup")
if "WidgetSetup" in front(): tap("Save"); time.sleep(3)
new = [i for i in widget_ids() if i not in before]; check("a map widget is there", bool(new), str(new))
def drawn(layer, seconds=150):   # waits for the picture of this layer
    end = time.time() + seconds
    while True:
        try: said = json.loads(shell(f"run-as {APP} cat no_backup/widget/map{new[-1]}.json"))
        except ValueError: said = {}
        if json.loads(said.get("look", "{}")).get("layer") == layer or time.time() > end: return said
        time.sleep(4)
if new:
    shell("input keyevent 3"); time.sleep(3); said = drawn("radar"); check("the map is drawn", "time" in said, str(said)); print(shell("logcat -d -s HighRouteWidget AndroidRuntime"))
    (out / "map-radar.jpg").write_bytes(adb("exec-out", f"run-as {APP} cat no_backup/widget/map{new[-1]}.jpg", raw=True))
    for _ in range(3):   # for a picture of it on the home screen
        if any(t.startswith(("Radar", "No radar")) for t in texts()): break
        shell("input swipe 900 1100 150 1100 300"); time.sleep(2)
    look("map-widget")
    shell(f"am start -n {APP}/.WidgetSetup -a android.appwidget.action.APPWIDGET_CONFIGURE --ei appWidgetId {new[-1]}"); time.sleep(4); look("map-setup-again")
    check("its setup offers the layers", tap("Rain and snow, next 24 hours") and tap("Save")); said = drawn("rain"); check("the next 24 hours are drawn", said.get("time", 0) > time.time() * 1000, str(said)); time.sleep(3); look("map-widget-rain")
    (out / "map-rain.jpg").write_bytes(adb("exec-out", f"run-as {APP} cat no_backup/widget/map{new[-1]}.jpg", raw=True))
    shell(f"am start -n {APP}/.Main -a android.intent.action.VIEW -d 'highroute://widget/{new[-1]}?map=39.7980,-105.7770,8,rain'"); time.sleep(5)
    check("a tapped map opens the same map", until("set.mode==='forecast'&&set.ahead==='rain'&&map.getZoom()===8&&Math.abs(map.getCenter().lng+105.777)<.05", 20), str(page("JSON.stringify([set.mode,set.ahead,map.getZoom(),map.getCenter()])"))); look("map-tapped")
    page("[...document.querySelectorAll('#mode button')][2].click()")   # back to the route, for what follows
start(); time.sleep(2)

# Without a connection
shell("cmd connectivity airplane-mode enable; svc wifi disable; svc data disable"); time.sleep(4)
shell(f"am force-stop {APP}"); start(); time.sleep(15); look("offline")
check("opens without a connection", page("document.querySelectorAll('#layers [data-k]').length") == 12 and page(f"{KEPT}.online") is False)
check("the route opens there too", page(OPEN) is True and until(READY, 40)); time.sleep(4); look("offline-route"); gone = page(WORDS)
said = page("document.querySelector('#trip .keeping').textContent"); check("it says what the forecast is from", "Forecast from" in str(said), str(said))
WATER = "Some hazards may be missing: water levels at stream crossings could not be loaded."   # not kept for offline use, and the page says so
check("nothing else of the route is missing", "could not be" not in page("document.getElementById('trip').textContent").replace(WATER, ""), page("document.getElementById('trip').textContent")[:600])
told = lambda s: [t.split(" Wind may have loaded")[0] for t in json.loads(s)[1:] if t and t != WATER and not t.startswith("Blowing snow possible")]   # our estimate depends on which service gave the forecast
check("the same hazards as with a connection", told(gone) == told(online), f"{online} {gone}")
page("document.getElementById('offopen').click()"); time.sleep(1); look("offline-window"); page("[...document.querySelectorAll('#offliner button')].find(b=>b.textContent==='Open').click()")
check("the kept spot opens", until("!!document.querySelector('#detail .days')", 20)); time.sleep(2); look("offline-spot"); said = str(page("document.getElementById('detail').textContent")); check("it says what it is from, and has its warnings", "Forecast from" in said and "worked out" not in said and "need a connection" not in said, said[:300])
page("document.getElementById('detail').close();shared.spotForecast(L.latLng(39.70,-105.70))"); check("a spot near the route has a forecast", until("!!document.querySelector('.spotf table')", 20)); time.sleep(2); look("offline-near"); said = str(page("document.querySelector('.spotf').textContent")); check("it says how far away that is from", "worked out from saved places nearby" in said, said[:300])
there = json.loads(page(NEAR % "shared.kept.nearby(39.70,-105.70)")); check("it is close to the live one", abs(there[0] - live[0]) < 200 and abs(there[2] - live[2]) < 7, f"{live} {there}"); page("map.closePopup();0")
page("shared.spotForecast(L.latLng(45,-100))"); check("a spot far away has none", until("/no saved forecast near/.test(document.querySelector('.spotf')?.textContent??'')", 20)); page("map.closePopup();map.setView([39.798,-105.777],13,{animate:false});0"); time.sleep(3)
check("with its contour lines", until("(()=>{const l=Object.values(map._layers).find(l=>l.getMaplibreMap);return !!l&&l.getMaplibreMap().queryRenderedFeatures({layers:['contour']}).length>5})()", 30))
check("the kept map is drawn", page("document.querySelectorAll('#map canvas.maplibregl-canvas').length") == 1)
got = page("""(async()=>{const work=`onmessage=async e=>postMessage(await Promise.all(e.data.map(u=>fetch(u).then(async r=>[r.status,(await r.arrayBuffer()).byteLength],()=>'fails'))))`,at=(z,x,y)=>`${z}/${x}/${y}`;
  const t=(z)=>{const n=2**z,r=39.798*Math.PI/180;return at(z,Math.floor((-105.777+180)/360*n),Math.floor((1-Math.asinh(Math.tan(r))/Math.PI)/2*n))};
  const w=new Worker(URL.createObjectURL(new Blob([work]))),urls=[`https://tiles.openfreemap.org/planet/another/${t(14)}.pbf`,`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${t(12)}.png`,'https://tiles.openfreemap.org/planet','https://tiles.openfreemap.org/planet/another/14/1/1.pbf'];
  return await new Promise((done,fail)=>{w.onmessage=e=>done(e.data);w.onerror=()=>fail(Error('worker'));w.postMessage(urls)})})()""")
check("the map's tiles open without a connection", isinstance(got, list) and all(v != "fails" and v[0] == 200 and v[1] > 50 for v in got[:3]) and got[3][0] == 504, str(got))
page("document.querySelector('#trip .shut').click();document.querySelectorAll('#mode button')[0].click()"); time.sleep(3); look("offline-conditions")

# Back again
shell("cmd connectivity airplane-mode disable; svc wifi enable; svc data enable")
check("it notices the connection", until("!document.body.classList.contains('away')", 60)); time.sleep(6); look("back")
check("the live base map is back", page("document.querySelectorAll('#map canvas.maplibregl-canvas').length") == 0)
page("document.getElementById('offopen').click()"); time.sleep(1)
page("(()=>{const b=[...document.querySelectorAll('#offliner button')].find(b=>b.textContent==='Delete offline data');b.click();b.click()})()"); time.sleep(5)
check("offline data can be deleted", list(json.loads(page("HighRouteApp.kept()"))["sets"]) == ["page"], shell(f"run-as {APP} ls no_backup/keep"))
shell("input keyevent 3"); time.sleep(2); shell("input swipe 500 1800 500 400"); time.sleep(3); look("icon")
crash = shell("logcat -b crash -d"); check("the app never crashed", APP not in crash, crash[:1500]); print("problems:", bad); sys.exit(bool(bad))
