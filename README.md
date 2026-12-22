# High Route

Mountain weather maps and a route forecast planner for the US and Canada, as a website (https://highroutewx.github.io/) and an Android app. Built so far: the conditions map (page.js, base.js (base maps) and features.js (roads, names and contour lines over pictures, from Snow Stake), weather.js, fronts.js, hazard.js and avalanche.js for avalanche danger and route hazards, borders.json), the forecast maps with the spot forecast (ahead.js, forecast.js) and its full page (detail.js), and the route planner (planner.js, trails.js, trip.js), all in index.html, and offline use in the Android app (offline.js, kept.js, android/). Tests: `node tests/test.js`. The rest is planned in [docs/plan.md](docs/plan.md).

Sister project of [Snow Stake](https://snowstake.github.io/ski/) (https://github.com/snowstake/snowstake.github.io), whose base maps, time slider, spot forecasts and some data it reuses.
