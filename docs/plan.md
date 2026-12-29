# High Route: plan

Agreed in December 2026. Stages 1 to 4 built, with the sources below. Canadian avalanche forecasts are only linked so far.

## Decisions

- Name High Route. Symbol: the Snow Stake mountain, in green.
- Covers the US and Canada.
- A website and an Android app, built like Snow Stake's: the app shows the website full screen. Offline use, if added, is for the app only (see Snow Stake's docs/offline-app-plan.md).
- Its own GitHub organization, highroutewx: the site is https://highroutewx.github.io/. It can read Snow Stake's published files directly (GitHub Pages allows any site to read them).
- Built in four stages, each usable on its own:
  1. Conditions map: radar, warnings, stations, lightning
  2. Forecast overlays and the spot forecast
  3. Route planner
  4. Hazard flags, including avalanche

## The two tools, as the user described them

### 1. Weather map
Snow Stake's base maps, without ski runs.

Forecast mode:
- Overlays for precipitation (separate color scales for rain, snow and mix), wind (with direction indicators), temperature, lightning probability and hail probability, with Snow Stake's style of time selection.
- Convective outlooks.

Conditions mode:
- Current temperature; lightning risk with strikes; areas of hail.
- Radar loop with the usual time and playback controls.
- Recent rain and snowfall (snowfall from Snow Stake's existing layer).
- NWS (and Canadian) warnings: clicking a warning area shows its text in a popup.
- Weather stations: temperature, wind and current conditions; clicking a station shows more.

In either mode:
- Avalanche forecasts: clicking shows a small popup with the danger by elevation band and the top two or three problems of the day with their danger roses.
- Right click or Ctrl+click (long press on phones): a spot forecast like Snow Stake's, adding rain, mix, lightning and hail.

### 2. Route planner
- Draw a route (with an option to snap to roads and trails; its points show and move only while Draw is on, with small ones halfway between them to drag) or import one (KML, GPX, GeoJSON).
- Waypoints with arrival and departure times (departure only at the start, arrival only at the end).
- Forecast along the route: the traveler moves along the line and waits at each waypoint from arrival to departure. Pace from the terrain and a travel type (hike, ski and so on), scaled so each leg fits between one departure and the next arrival.
- A detailed forecast of the trip as planned.
- Shift the whole route's start time, moving every arrival and departure with it; edit each waypoint's times.
- During a trip the forecast, graphs and hazards cover the rest of it, with a line at now. "I'm here" finds the traveler on the route (asking which pass, where the route goes by more than once) and moves the times ahead; a stay of 4 hours or more takes up the difference. The plan itself stays, and the position is kept on that device only.
- Highlight periods of high hazard, in the plots and on the map:
  - Lightning: in very open terrain, on a ridge or summit, or above treeline, while lightning risk is elevated.
  - Blizzard: in that kind of terrain during significant wind combined with snowfall.
  - Flood: along a waterway, or at the bottom of a narrow canyon or drainage, during or right after heavy rain.
  - Avalanche: see below.

## Data sources (to confirm, with their terms, before each stage)

| Feature | US | Canada |
|---|---|---|
| Rain, snow, mix forecasts | NBM and HRRR precipitation type | HRDPS (2.5 km, 48 h), then GDPS |
| Wind, temperature | NBM | HRDPS, GDPS |
| Lightning probability | NBM thunderstorm probability | HRDPS/GDPS where available |
| Sky cover | NBM `sky`, %, to 11 days | RDPS, then GDPS `TotalCloudCover` |
| Hail probability, convective outlooks | Storm Prediction Center outlooks (days 1–3) | No hail product; ECCC thunderstorm outlooks cover only parts of the country |
| Radar loop | NOAA MRMS, or NOAA's ready-made map services | ECCC radar composite (GeoMet) |
| Lightning strikes | GOES Geostationary Lightning Mapper (NOAA, on AWS open data) | Same; ECCC also has a lightning layer |
| Areas of hail now | MRMS hail size (MESH) | None, except near the border |
| Recent rain | MRMS rainfall totals | ECCC precipitation analysis (CaPA) |
| Recent snow | Snow Stake's layer | Snow Stake's layer |
| Warnings with text | api.weather.gov alerts | ECCC alerts |
| Stations | api.weather.gov, Iowa Environmental Mesonet | ECCC surface observations |
| Avalanche forecasts and danger roses | avalanche.org (terms to check) | Avalanche Canada (terms to check) |
| Tree cover (above treeline / open) | NLCD tree canopy or ESA WorldCover | ESA WorldCover |
| Terrain (slope, ridges, canyons, pace) | Terrain Tiles on AWS open data (as Snow Stake) | Same |
| Snap to trails | A routing service such as OpenRouteService (free key) on OpenStreetMap data | Same |

Where US and Canadian data meet, blend them at the border, as Snow Stake does between its two forecast grids. Where Canada has no product (hail), the map says so.

### Stage 1 as built (sources checked December 22, 2026)

The page reads every service directly; there is no server or scheduled job of our own.

| Part | Source | Notes |
|---|---|---|
| Radar loop, by type or rate | ECCC GeoMet, North American composite (`Radar_1km_SfcPrecipType`, `RADAR_1KM_RRAI`; the shades come from `RADAR_1KM_RRAI` for rain and `RADAR_1KM_RSNO` for the rest; the page smooths the 1 km squares) | US and Canada in one; every 6 minutes, 3 hours back; 11 pictures per loop. Areas without radar are shaded |
| Warning areas | NOAA `watch_warn_adv` map service; ECCC `Current-Alerts` (marked experimental by ECCC) | Each country's own colors. NOAA's sometimes takes over 7 seconds: the page says it is loading |
| Warning texts | api.weather.gov and api.weather.gc.ca, at the point tapped | If one country fails, the popup says so |
| Stations | Iowa Environmental Mesonet, per state or province | Airports from zoom 6, road stations from 7, remote (mountain, river) from 8. Public domain, credit appreciated. NOAA's own station map service was tried and left out: it had no Colorado stations |
| SNOTEL | Snow Stake's hourly `gauges.json`; the last week of a site from the USDA (AWDB) | From zoom 6, US only: British Columbia's snow data cannot be read by a web page |
| Stream gauges | NOAA's river gauge map service for the list (its other list allows 10 requests in 5 minutes), National Water Prediction Service for the graphs; Water Survey of Canada through GeoMet | From zoom 8, Forecasts and flood stages in the US only, where NOAA has them |
| Lightning | NOAA nowCOAST strike density | Every 15 minutes, US and Canada. A density, not single strikes: drawn by the page as a glow with bolts |

| Satellite loop | NASA GIBS, GOES West and East GeoColor (`GOES-West_ABI_GeoColor`, `GOES-East_ABI_GeoColor`) | US and Canada; every 10 minutes with gaps, about 50 minutes behind. The satellite nearer to the middle of the view. Infrared (`Band13_Clean_Infrared`) is turned from NASA's colors back into cloud top temperatures and redrawn, clear above -22 °C. Shares the radar's player; the radar's times lead when both are on |
| Recent rain | NOAA MRMS `MultiSensor_QPE` (radar, gauges and a model, 1 km, to 55° north; first pass for 3 and 6 hours, second for 12 and 24), times the rain share of ECCC's HRDPS (2.5 km, north of about 39°) or RDPS (10 km) | 3, 6, 12 or 24 hours, without snow. Farther north the models' own rain |
| Recent snow | Snow Stake's published squares (`past-1day` to `past-3day`) | 24, 48 or 72 hours |
| Recent hail | NOAA MRMS `MESH_Max_60min`, `MESH_Max_360min` and `MESH_Max_1440min` (3 and 12 hours are put together from several), public files on AWS, read by the page | Lower 48 states. Estimated from radar: high peaks can show false hail |
| State and province lines | Natural Earth 1:10m (`borders.json`, made by `tests/borders.py`) | Terrain map only, below zoom 10 |

### Stage 2 as built (sources checked December 22, 2026)

Also without a server or storage: NOAA publishes its blend as GeoTIFFs in small tiles, of which the page reads those in view.

| Part | Source | Notes |
|---|---|---|
| Rain and snow, wind, temperature, thunderstorm chance | NOAA National Blend of Models, 2.5 km (`noaa-nbm-pds` on AWS: lower 48 with Canada to about 54° north, and Alaska) | Runs of 0, 6, 12 and 18 UTC, used once complete (about 1.5 hours later). Hourly to 36 hours after the run, then every 6 hours to 11 days; thunderstorms to 8 days |
| The same, farther north | ECCC GeoMet as plain numbers (WCS): RDPS 10 km to 84 hours, then GDPS 15 km to 10 days | Blended over the last 40 cells (100 km) inside the edge of NOAA's grid. Thunderstorms to 6 days |
| Rain or snow | Snowfall, ice and temperature of the same blend | Its amounts of snow are rounded, so small ones go by temperature. Checked against the blend's own chances of rain and snow |
| Fronts, highs and lows (also on the conditions map) | Weather Prediction Center's coded charts, through api.weather.gov (product type COD: ASUS02 for now, FSUS02 for the forecast) | North America. Now every 3 hours, to a tenth of a degree; forecasts to 48 hours, in whole degrees. The map takes the chart within 6.5 hours of its time. Drawn by fronts.js |
| Hail and storm outlooks | Storm Prediction Center, NOAA map service | Hail days 1 and 2; day 3 is any severe storm; storms days 1 to 8. Lower 48 only |
| Spot forecast | Open-Meteo (CC BY 4.0; free for sites without ads or subscriptions, 10,000 calls a day for each visitor's address) | The blend to 11 days in its area, other models after and elsewhere. It receives the coordinates tapped. The full forecast (detail.js) has its own address, `#spot=lat,lon` |

Differences from the plan above: the map reaches 11 days, not 15 (the spot forecast reaches 15); R2 storage was not needed.

Left for later: avalanche forecasts, roads and names over the satellite pictures, and the Android app.

### Stage 3 as built (December 22, 2026)

Everything runs in the page: no server, no account, no key.

| Part | How | Notes |
|---|---|---|
| Snap to roads and trails | Our own (trails.js): OpenFreeMap's zoom 14 tiles, joined into a network on the device; shortest way, preferring small roads and trails | Compared with Valhalla's shortest route on 7 hikes and one town: within 38 m, most within a few meters. A road or trail counts within 18 pixels of the tap (6 m to 1.2 km), kept with each point; a leg with an end away from any is a straight line, without a message. At most 160 tiles for one leg (about 20 km straight). The outside services tried (BRouter, Valhalla) are not used |
| Import | GPX, KML, GeoJSON, read on the device, to 20 MB | Markers within 150 m of the line are offered as stops |
| Export | GPX, from the list of routes: the line with heights, stops as waypoints, with the planned times or without | The website saves the file; the Android app opens the share menu (Share.java) |
| Heights | Terrain Tiles, zoom 13 (12 for routes over 60 km), smoothed over about 200 m | |
| Pace | Munter's rule by type of travel, with slow, normal and fast | An edited arrival fixes that leg's time; later stops move along |
| Forecast on the way | Open-Meteo, up to 24 places in one request, each at the route's height; loaded only while the times and forecast are open | 15 days, lightning about 8 |
| Saved routes | The browser's storage | The same on several devices with a sync code (sync.js, syncing.js, worker/sync.js) |

Not built: trip packages.

### Stage 4 as built (December 22, 2026)

| Part | How | Notes |
|---|---|---|
| Avalanche danger, US | avalanche.org's public API: `products/map-layer` for the zones (documented), `product` and `avalanche-center` for danger by elevation, problems and the names of the bands (not documented, may change: then only the highest danger shows) | No license or limits are stated; their README asks that others do not change the meaning, that ratings expire on time and that zones link to the center. Times are UTC. Forecasts past their end are not shown |
| Avalanche danger, Canada | Only a link to avalanche.ca | Avalanche Canada's API needs an account, a key and terms that show after signing in. An address without a key also answers, but is not used until its terms are known. A key could not be kept secret in the page: it would need a Worker |
| Steep slopes, ridges, narrow valleys | Terrain Tiles, zoom 13 (12 over 60 km) (hazard.js) | Steep: 30 to 62 degrees. Checked at Little Cottonwood, Tuckerman, Zion, Denver and others |
| Where avalanches run to | Terrain Tiles, zoom 12 (runout.js) | From each slope of 30 to 62 degrees the snow is led down the terrain as in Flow-Py, up to 3 km from the route. Stopping angle by destructive size: 32, 28, 24, 21 and 18 degrees for D1 to D5. The largest avalanche a path can have covers its whole run-out (21 degrees, 18 on the largest paths), also where that is a D2: estimated from the area of the slopes that run out to a place (D2 at 5,600 m2, ten times more for each size). With it, an avalanche of a path's own largest size reaches, of the low ground of the mapped paths, 57% instead of 47% on the smallest (up to D2.25, with a D2), 94% instead of 89% at about D2.5, 98% instead of 95% at about D3, with at most 1% more spots marked outside. Sizes and red only ever reach farther by this; yellow stays as far as D5 would run, as cutting it lost as much as choosing a steeper angle. Red: the forecast's problem, level and size reach the place. Yellow: only others. Gray: no forecast. Checked with over 950 mapped paths (CAIC, Utah, WSDOT), ground in the lowest quarter of each: 81% at 24 degrees, 91% at 21, 94% at 18. The check before (seen at 22 degrees within 900 m) had 78%, and 72% on paths with a drop of over 600 m |
| Open ground | Impact Observatory/Esri 10 m land cover (image service, CC BY 4.0) | Open: under 15% trees within 90 m. ESA WorldCover on AWS cannot be read from a page |
| Streams | OpenFreeMap zoom 13, within 30 m | |
| Stream crossings (water.js) | Where the route's line crosses a stream of OpenFreeMap's zoom 14 without a bridge there; roads count as bridged unless marked as a ford. High water from NOAA's National Water Model (maps.water.noaa.gov: now, 18 hours, 10 days), with its start, end and highest flow for each stream | Many trail crossings have no mark at all: they count as unbridged and say "no bridge on the map". A crossing belongs to a stream of the model with the same name within 150 m, or within 40 m in the same direction without another name. Off trails and roads (none within 15 m, or within 40 m in the same direction, as recorded tracks lie beside the trail) also every stream with 50 cubic feet a second or more in that month by the EPA's NHDPlus estimates (watersgeo.epa.gov, `qe_01` to `qe_12`, for every stream; its `comid` is the model's `feature_id`), or a river of the map where there is no estimate: in gray (`perhaps`), and in color where a gauge on the river of that name within 5 km, or the model (`ana_anomaly`, which lacks many streams with ordinary flow), has 50 or more now and the crossing is within a day. Off them, lakes and rivers with 50 m of water or more on the line (OpenFreeMap's `water` areas, since many reservoirs and lakes have no river line) and rivers that usually carry 500 or more are always in color. Flows under 10 cubic feet a second are left out: the model's high water of a rivulet can be a trickle. Lower 48 states. Not in the offline files of the Android app yet |
| Warnings | The two weather services, at up to 8 places on the route | All that overlap the trip, with their text |

Levels: cold from a wind chill of -18 °F (dangerous from -35), heat from a heat index of 95 °F (dangerous from 105), both by the NWS formulas and drawn on the temperature plot; lightning from 15% (high from 40%); blizzard from 25 kt gusts with 0.5 cm of snow an hour (35 kt and 1 cm); flood from 7.5 mm in an hour or 25 mm in 6 hours (20 and 50), in narrow valleys from 4 and 12 mm or a 30% chance of storms. Avalanche slopes match the rose of each problem (direction and height); within 100 ft of where two bands meet, both count. Bands by tree line have no heights: a slope with 60% trees or more is not above it, for an open one the highest danger that fits counts. The Utah center shares only one level through avalanche.org; its rose needs a token of its own (utahavalanchecenter.org/api-access), which could not be kept secret in the page. Routes to 200 km. "No avalanche forecast" is marked from November to May.

## Blowing snow (drift.js)

- The National Weather Service's word goes where it has a forecast (backup.js, after the main forecast): "Blowing snow", or "Blowing snow possible" where it gives only a chance. "Low visibility" from a mile or less.
- Elsewhere and after its 7 days an estimate, always "possible": 33 °F or colder, 2.5 cm or more of snow in 48 hours without thaw or rain since, and a mean wind 3 mph over what moves snow on average (17 mph at 20 °F to 22 mph at 32 °F, Li and Pomeroy 1997). The forecast is the mean of squares of 2.5 km and more: on a ridge or summit those 3 mph are left out, and the estimate also counts where the service is silent. That allowance is our own judgment, not a measured one.
- On routes: none among trees (under 50% open), the estimate only in open terrain or on a ridge; where whiteout or blizzard is listed, that alone.
- "Wind may have loaded these slopes.": added to the avalanche rows where a slope that is not all in the trees has blowing snow, by the rule for ridges, at that time or in the 24 hours before. It never changes a danger level, and does not name directions.
- The forecast is asked for with the 3 days before it. The National Weather Service as a backup has no past: then only the snow it still forecasts counts.
- The service's answers are kept in the page for 2 days, for use without a connection.

## Storage and servers

- Hourly forecast maps for many layers would be many GB: more than GitHub Pages' 1 GB per site. Plan: use NOAA's and ECCC's ready-made map services where their fixed colors are acceptable (radar, warnings, outlooks, lightning, hail), and build our own layers only where our style matters (rain/snow/mix colors), stored on Cloudflare R2 (10 GB free).
- No Worker is needed for a routing key: snapping is our own (see stage 3). The sync code will need one. It runs on High Route's own Cloudflare account, made in December 2026, separate from Snow Stake's (check Cloudflare's terms that start January 15, 2027). R2 storage needs a payment card on file before it can be turned on, even within its free 10 GB: stage 2 did not need it.

## Snow depth layer

Conditions, Snow depth: Snow Stake's `tiles/depth/` (SNODAS) from 24.1 to 53.96° north and 126.2 to 62.3° west; beyond it ECCC's `CaLDAS-NSRPS_2.5km_SnowDepth` and, where that has none, `GDPS_15km_SnowDepth`, through GeoMet WCS, in the same colors. One of recent precipitation and snow depth shows at a time.

## Avalanche hazard on routes

Worth doing, framed carefully:
- From the terrain data, find stretches of the route on slopes of 30° or steeper, or directly below them (like CalTopo's slope shading).
- Flag the stretches that are on or below steep slopes at the elevations and aspects named in that day's avalanche problems, when danger is Moderate or higher, as "exposure to forecast avalanche problems".
- Each stretch uses the forecast for the day it is traveled: today's forecast for today, and the next day's where the center publishes one (often only a danger level, with fewer details than today's).
- Days with no forecast (usually from the third day on, a day the center does not publish, or outside its season) are marked on the plot and the map as "Avalanche terrain, no forecast for this day", never as low hazard.
- A forecast is replaced by the next one when the center publishes it (typically early morning); the trip forecast says which forecast each day used.
- Only where 8 in or more of snow lies on that part of the route or on the steep slopes within 900 m above it, also outside the zones of the avalanche centers and in any season (then gray). Depth: Snow Stake's `values/depth/` (SNODAS, 1 km, daily), Open-Meteo's `snow_depth` beyond it, plus what fell since that analysis (`past-…`), plus Snow Stake's forecast totals (`1day` to `gefs-15day`) until the traveler is there, spread over the hours as in the route's forecast, less melt; without those files, the route forecast's own snow. Where no depth is known, the slope counts (without a forecast only from November to May).
- Never imply that unflagged parts are safe: terrain data at 10–30 m misses small terrain traps, and forecasts cover whole regions. Always point to the avalanche center's forecast.

Also flag any flash flood or blizzard warning the route passes through: simpler and more reliable than the terrain-based flags alone.

## Sun and snow along a route

- Sun exposure (`sun.js`): night, twilight (sun up to 6° below the horizon), shade or sun for where the traveler is at each moment. The terrain is followed toward the sun for 30 km in the elevation tiles (zoom 13 or 12 close by, 12 to 3 km, 10 beyond, saved with the route for offline use). Trees are not counted, as the user wants. Without the terrain (routes over 200 km, or while it loads) it says daylight.
- Snow depth (`hazard.pack`), only where half an inch or more is expected on the route: the depth used for avalanches at that sample, then hour by hour the forecast's new snow (Snow Stake's totals), settling as in FSM (Essery, 2015), melt by degree-days that grow from December to June, and rain. Not in it: wind, aspect and shade.
- The Android app shows the status bar over the map (`HighRouteApp.under()`), white on a shadow that fades into the map; full screen hides it. Earlier versions of the app keep it hidden always.

## How far each forecast reaches

The forecast time slider runs to 15 days, like Snow Stake's. Products end earlier where their sources do:

| Product | Reach | Source |
|---|---|---|
| Precipitation amount, rain/snow/mix | 15 days | NBM to about 11 days, then GEFS (Canada: GDPS, then GEPS) |
| Temperature, wind | 15 days | Same |
| Lightning probability | about 10–11 days | NBM thunderstorm probability, in longer steps after the first days |
| Hail probability | 3 days | SPC outlooks, days 1–3 |
| Convective outlooks | 8 days | SPC: days 1–3 in detail, days 4–8 general severe risk |
| Avalanche | 1–2 days | Avalanche centers |

Past a product's reach, its layer greys out with a note (such as "Hail outlook covers 3 days only") and the spot forecast and trip plots end that product there with the same note. Days 8–15 are marked as a rough guide, as in Snow Stake. Estimating lightning or hail further out from ensemble storm ingredients is left out unless decided otherwise.

## Offline use (Android app)

Built in December 2026 (offline.js, kept.js, android/): **Save for offline** in a route's forecast downloads its map strip (user-started, as OpenFreeMap asks), and from then on the app renews its forecast, avalanche forecasts and warnings every few hours; the window behind the download button lists the saved routes and downloads the base map of whole states and provinces. Also kept: up to 30 spots (**Save for offline** in a spot's forecast: forecast, air quality, warnings, avalanche forecast), and for each kept route a grid of at most 36 places up to 20 km around it (less for long routes; 10 days, renewed every 11 hours; offline.js `area`). Without a connection a spot without a forecast of its own gets one from the three nearest kept places within 12 km, brought to its own height (`nearest`, `blend`), and the page says how far away and how old they are. Differences from the plan below: the forecast is the one along the route (up to 24 places, every hour for 15 days), not a strip 5 km wide, so moving a route needs a connection for a new forecast along it, while its times can change offline. Not built: forecast maps, outlooks and spot forecasts for regions; last values of warnings, stations and lightning on the conditions map.

The app is built and tried on an emulator by .github/workflows/android.yml. With the secrets ANDROID_KEY (the signing key, base64) and ANDROID_KEY_PASSWORD it publishes a release that phones can update; without them, a trial version.

The plan:


Core: trip packages. For each saved route, the app keeps (a few MB each):
- the route, its waypoints and times;
- the base map and terrain for a strip about 5 km wide around the route (within OpenFreeMap's limit per download; see Snow Stake's docs/offline-app-plan.md for its rules);
- the forecast along that strip for every hour of the 15 days: precipitation and type, temperature, wind, lightning and hail;
- the avalanche forecasts and danger roses for the days covered;
- the hazard flags.

Packages refresh in the background before the trip, on Wi-Fi or any connection as the user chooses. Because the forecast is stored for the whole strip and period, shifting the start time or editing waypoint times works offline and reworks the trip forecast and hazard flags. Drawing a new route snapped to trails needs a connection; offline, straight lines only.

Optional, as in Snow Stake's offline plan:
- Map regions: our own forecast layers (precipitation and type, temperature, wind, lightning probability) for chosen regions, with Wi-Fi-only and once- or twice-a-day settings, plus the base map and terrain. Convective and hail outlooks are small and can be kept too.
- Spot forecasts for saved places.

Importing a route works offline: the file (for example a GeoJSON exported from CalTopo on the phone, or KML or GPX) is read on the phone. Lines become the route; CalTopo markers are offered as waypoints. Where the route lies inside downloaded map regions, its trip forecast, pace and hazard flags are worked out offline from that stored data. Elsewhere it is saved and shown with what the file holds, and its trip package downloads at the next connection (the app says so).

Live items show their last values offline, with their time ("Warnings as of 6:40 AM"): warnings, stations, lightning strikes. The radar loop is not available offline.

## Air quality, smoke and full screen

Built in December 2026 (air.js): **Air** in Conditions and Forecast, with AQI or Smoke. Measured now: the EPA's AirNow areas. Forecast map: fine particles and ozone of Environment Canada's RAQDPS, 3 days, turned into the US index here; smoke is the same model's wildfire plume over the whole height of the air. Spots and routes: Open-Meteo's air quality (CAMS), 5 days, with the EPA's NowCast for fine particles. Routes are flagged from an index of 101. On phones a button hides everything but the map; the app hides the phone's bars too (`HighRouteApp.full`). An app without `full` does not know the air quality address either, so the page leaves it out of the saved route there. On touch screens the spot forecast opens with a long press only. The names of the colors are folded under Legend.

## Home screen widget (Android app)

Built after stage 2, once the spot forecast exists.

- Small (2×1): current temperature, wind with direction, a conditions icon, and a badge when an NWS or Canadian warning covers the spot.
- Medium (4×2): the same, plus a simple forecast: the next 24 hours in 3-hour steps, or 5 days. Each step shows temperature and precipitation colored by type (rain, snow, mix), with a lightning symbol for thunderstorm risk.
- Each widget follows one spot, chosen when it is added: the current location, a saved place, or the start of a saved route. Several widgets can follow different spots.
- Tapping it opens High Route at that spot's full forecast.
- Conditions refresh about every 30 minutes (Android's shortest widget interval), the forecast after each new forecast run; a few KB each time.
- Without a connection it keeps the last values and shows their time.
- Android only: part of the app; the website has no widget.

## Large map widget (Android app)

Built in December 2026 (android/src/WidgetMap.java, picture.html, picture.js).
- 4x3, resizable: a map around the chosen spot with one layer: radar now, rain and snow of the next 24 hours by type, or the temperature. Warnings as outlines, as their areas in color hide the layer; the spot marked, and the line of a saved route. Tapping opens the map at the same place and layer (#map=lat,lon,zoom,layer).
- The app opens picture.html in a WebView that is not shown, from a job, and gets a JPEG and what it shows. So the drawing is the page's own code and changes without a new version of the app. One picture may take 75 seconds: Canada's server is slow at times.
- Background: shaded terrain from the elevation tiles, kept in the cache "widget-ground", and borders (not OpenFreeMap roads and names, whose rules expect user-started downloads).
- 100-500 KB per picture. For that maps/make.js also makes the 24 hours as one small map per region and quarter of the day; without them the page reads NOAA's own files (1-5 MB).
- Own settings: area (120, 300 or 800 km), every 30 minutes, hour or 3 hours, and only on Wi-Fi. Without a connection it keeps the last picture with its time.
- Says "Warnings not checked" and "No radar at this spot": neither may look like "nothing there".
- To try later: a short radar loop of the last 3-4 frames.

## When Open-Meteo refuses

Open-Meteo allows 10,000 calls a day for each internet connection. When it fails, backup.js (and android/src/Backup.java for the widgets) asks the National Weather Service: US only, about 7 days, and the page says so.

## Sync code for routes

Like Snow Stake's sync code (see sync.js and worker/sync.js in snowstake/snowstake.github.io): no accounts; a random code keeps routes, waypoints and times the same on every device that has it.
- Encrypted on the device with the code before sending: the server never sees the code or the routes.
- Its own sync Worker and D1 database on High Route's Cloudflare account, accepting only High Route's address.
- Routes are larger than Snow Stake's lists: store each route separately under the code, with a size limit per route (about 1 MB) and per code, rather than Snow Stake's 32 KB for a whole list.
- Built, with the Worker "highroute-sync" and its D1 database (bound as DB) made in December 2026; its address is in syncing.js. After a change to worker/sync.js, put the code into the Worker by hand. tests/sync.mjs tests it; tests/devices.mjs serves the page with a test service.
- Merging works per route: each route keeps when it was last edited. Routes added or deleted on one device are added or deleted on the others. If the same route was edited on two devices before they synced, the newer edit wins and the other is kept as a copy named "(other device)", so nothing is lost.
- The same controls as Snow Stake: create a code, join with merge or replace, a link to join (the code leaves the address at once), start a new code, delete with confirmation.
- Possible extra: a share link for one route, read-only, for a partner on the trip.

## Faster forecast loops, and motorized trails

Built in December 2026. **Small maps** (maps/make.js, .github/workflows/site.yml): for each run of NOAA's blend, 4 times a day, the forecast in cells 3 times as wide for the map zoomed out, and Environment Canada's models for all of North America in 18 km cells of the page's projection for every zoom, as its server takes seconds for each picture. One byte a number, 4 steps to a file, published with the site and not kept in the history. Without them the page reads NOAA's and Canada's own files. While a loop plays, the next 8 steps are made ready, 3 at a time; tiles are unpacked beside the page (unpack.js).

**Motorized trails** (trails.js, base.js): trails that mostly run along one that the Forest Service's motor vehicle use maps or the USGS's national trails mark as open to motor vehicles, and all dirt roads, are drawn as long dashes with dots between, in the same ink as the other trails. Those that OpenStreetMap marks as private or closed to the public are gray, and from zoom 14 their label says "Avery Mine Road (no access)". US only; the data does not cover all land, so the others are just "other trails".

## Stream gauges by river size, closer zoom, Return

Built in December 2026. rivers.json lists the gauges by the land that drains to them (tests/rivers.py makes it, about once a year): the largest rivers show at every zoom, smaller ones from zoom 6, 7, 8 and 9, the rest from 10, and gauges in flood from 8. Graphs of the water begin at 0. Where a gauge gives the water's height above the sea, tests/zeros.py puts its zero into rivers.json (US: NOAA's report and the USGS; Canada: the lowest level on record), and heights and flood stages are given from there; the few without one keep a graph near their values. Run rivers.py, then zeros.py. The map zooms in to 18; the base maps are enlarged beyond 16 (17 for the terrain map). USGS's sharper photos (USGSNAIPPlus) did not answer when tried. Return ends a route by going back the same way.

## Times of a route

Built in December 2026. A route's times (start, stops, hazards, plots, exported notes) are in the time zone where it starts (zone.js), named beside the start where that differs from the device's. The zone comes from Open-Meteo, or the National Weather Service where that fails, and is kept on the device, so that it is there without a connection; until it is known, times are the device's, and the page says so. A route over a zone's border keeps the zone of its start. The forecast of a single spot, the map's time bar and the Android widgets still use the device's time zone.

## Slope angle

Built in December 2026 (slope.js, base.js). A switch in the map button, off at first, for all three tabs, from zoom 12. Drawn on the device from the Terrain Tiles at zoom 13 (12 without a connection, or where 13 fails), with nearly CalTopo's seven colors from 27 degrees on. At half strength while the route tab is open, whose hazards use the same yellow and red. The key is above the scale, on phones under the header. In the app it is there without a connection where the terrain along a route was downloaded to zoom 12.

## Runout on the map

Built in December 2026 (reaches.js, base.js). For each place the smallest avalanche, D1 to D5 by the size where it starts, that gets there from any slope of 30 to 62 degrees: runout.js from every steep cell of a zoom 12 square with 3 km around it, on the device, in up to two workers, nearest to the middle of the map first. 1 to 4 seconds a square on a computer; not timed on a phone. Neighboring squares agree at their border. Against the route model (runout.reach) at 135 random places at Berthoud Pass, the Tetons and Mount Baker, 129 were within one size. A square with missing terrain stays empty, with a note, as its runout would look too short. Large slabs: a run ends where its snow is spread too thin, and with the snow of one cell every run in a wide bowl ended at once, in a straight line (seen below Peak 1 in the Tenmile Range, where the cleared trees go on). So the snow may spread up to four times thinner, by how much ground within 100 m of the start is as steep and faces the same way (runout.rooms); what only that reaches counts as D4 or D5, here and on routes. On 184 mapped paths with a drop of 700 m or more it covers 98.9% of the low ends instead of 96.3%, and marks more outside them (1.20 instead of 0.77 of their area). The map covers 1 to 2 points more, and a square takes 1.5 to 1.7 times as long. Terrain only: no snow, trees or likelihood. Slope angle and runout take turns: switching one on switches the other off.
