package io.github.highroutewx.highroute;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What the widgets show: the places and units, which the page hands over, what was chosen for each widget, and for each spot its last forecast, warnings and avalanche danger */
final class WidgetData {
    static final int EVERY = 11, SOON = 12;   // the jobs' numbers
    static final long MINUTE = 60_000L, HOUR = Spot.HOUR;
    static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    static final String[] DANGER = {"", "Low", "Moderate", "Considerable", "High", "Extreme"};

    static final class Place { String name; double lat, lon; String key() { return String.format(Locale.US, "%.3f,%.3f", lat, lon); } }
    static final class Warning { String title; int hard; long until; }

    final Context app;
    final SharedPreferences kept;
    final File root;

    WidgetData(Context any) {
        app = any.getApplicationContext();
        kept = app.getSharedPreferences("widget", Context.MODE_PRIVATE);
        root = new File(app.getNoBackupFilesDir(), "widget");
    }

    static int[] all(Context c) {
        return join(spots(c), maps(c));
    }
    static int[] spots(Context c) { return join(of(c, Widget.class), of(c, WidgetSmall.class)); }
    static int[] maps(Context c) { return of(c, WidgetMap.class); }
    private static int[] of(Context c, Class<?> kind) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, kind)); }
    private static int[] join(int[] a, int[] b) { int[] out = java.util.Arrays.copyOf(a, a.length + b.length); System.arraycopy(b, 0, out, a.length, b.length); return out; }

    // ---- From the page: {"metric","cm","routes":[{"id","name","lat","lon"}],"spots":[{"name","lat","lon"}]}
    private JSONObject json(String name) { try { return new JSONObject(kept.getString(name, "{}")); } catch (JSONException e) { return new JSONObject(); } }
    JSONObject page() { return json("page"); }
    boolean metric() { return page().optBoolean("metric", !Locale.getDefault().getCountry().equals("US")); }
    boolean cm() { return page().optBoolean("cm", !Locale.getDefault().getCountry().equals("US")); }

    // ---- What was chosen: {"kind":"spot", "route" or "here","id","name","lat","lon","days":true}, and for a map also "layer","km","every" (minutes),"wifi"
    JSONObject choice(int widget) { return json("w" + widget); }
    void choose(int widget, JSONObject choice) { kept.edit().putString("w" + widget, choice.toString()).apply(); }
    void forget(int widget) { kept.edit().remove("w" + widget).apply(); WidgetMap.forget(this, widget); }

    static Place place(JSONObject o) {
        if (o == null) return null;
        Place p = new Place();
        p.lat = o.optDouble("lat"); p.lon = o.optDouble("lon"); p.name = o.optString("name");
        return Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180 ? p : null;   // also false for NaN
    }
    /** The place of a widget now. A route is followed to where it starts today, or stays where it was when it is gone */
    Place where(JSONObject choice) {
        String kind = choice.optString("kind");
        if (kind.equals("here")) { Place p = place(json("here")); if (p != null) p.name = "My location"; return p; }
        JSONArray routes = page().optJSONArray("routes");
        if (kind.equals("route")) for (int i = 0; routes != null && i < routes.length(); i++) {
            JSONObject r = routes.optJSONObject(i);
            if (r != null && r.optString("id").equals(choice.optString("id"))) { Place p = place(r); if (p != null) return p; }
        }
        return place(choice);
    }

    // ---- Where the reader is: only noted while the app is open, and to about a kilometer
    boolean follows() { for (int w : all(app)) if (choice(w).optString("kind").equals("here")) return true; return false; }
    boolean mayLocate() { return app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED; }
    void locate(Runnable then) {
        if (!mayLocate()) { then.run(); return; }
        LocationManager m = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
        try {
            Location best = null;
            for (String p : m.getProviders(true)) { Location l = m.getLastKnownLocation(p); if (l != null && (best == null || l.getTime() > best.getTime())) best = l; }
            if (best != null) here(best);
            then.run();   // with what is known, and again if a newer location comes
            if (best != null && System.currentTimeMillis() - best.getTime() < HOUR || !m.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) return;
            m.requestSingleUpdate(LocationManager.NETWORK_PROVIDER, new android.location.LocationListener() {
                @Override public void onLocationChanged(Location l) { here(l); then.run(); }
                @Override public void onProviderDisabled(String p) { }
                @Override public void onProviderEnabled(String p) { }
                @Override public void onStatusChanged(String p, int s, android.os.Bundle b) { }
            }, android.os.Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException none) { then.run(); }
    }
    private void here(Location l) {
        try { kept.edit().putString("here", new JSONObject().put("lat", Math.round(l.getLatitude() * 100) / 100.0).put("lon", Math.round(l.getLongitude() * 100) / 100.0).toString()).apply(); } catch (JSONException never) { }
    }

    // ---- What was kept of a spot
    File file(Place p, String what) { return new File(root, p.key() + "." + what); }

    List<Spot.Hour> forecast(Place p, long since) {
        try {
            JSONObject h = new JSONObject(Keep.read(file(p, "forecast"))).getJSONObject("hourly");
            JSONArray t = h.getJSONArray("time");
            long[] time = new long[t.length()];
            for (int i = 0; i < time.length; i++) time[i] = t.getLong(i);
            double[][] v = new double[ASKED.length][];
            for (int k = 0; k < v.length; k++) v[k] = numbers(h, ASKED[k], time.length);
            return Spot.read(time, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], since);
        } catch (IOException | JSONException | RuntimeException none) { return Collections.emptyList(); }
    }
    private static final String[] ASKED = {"temperature_2m", "precipitation", "snowfall", "weather_code", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "is_day"};
    private static double[] numbers(JSONObject h, String name, int count) {
        double[] out = new double[count];
        JSONArray[] from = {h.optJSONArray(name + "_ncep_nbm_conus"), h.optJSONArray(name + "_best_match"), h.optJSONArray(name)};
        for (int i = 0; i < count; i++) { out[i] = Double.NaN; for (JSONArray a : from) if (a != null && Double.isNaN(out[i])) out[i] = a.optDouble(i); }
        return out;
    }

    private static boolean north(Place p) { return p.lat > 41.6; }   // Canada begins there: farther south its service is not asked
    /** The warnings now, the worst first; null when they are not known. That must never look like "no warnings" */
    List<Warning> warnings(Place p, long now) {
        File us = file(p, "us"), canada = file(p, "canada");
        if (now - us.lastModified() > 3 * HOUR || north(p) && now - canada.lastModified() > 3 * HOUR) return null;
        Map<String, Warning> out = new HashMap<>();
        try {
            JSONArray a = new JSONObject(Keep.read(us)).getJSONArray("features"), b = north(p) ? new JSONObject(Keep.read(canada)).getJSONArray("features") : new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject q = a.getJSONObject(i).getJSONObject("properties");
                int hard = java.util.Arrays.asList("", "Minor", "Moderate", "Severe", "Extreme").indexOf(text(q, "severity"));
                add(out, text(q, "event"), Math.max(0, hard), time(q, "ends", "expires"), now);
            }
            for (int i = 0; i < b.length(); i++) {
                JSONObject q = b.getJSONObject(i).getJSONObject("properties");
                long gone = time(q, "expiration_datetime"), until = time(q, "event_end_datetime", "expiration_datetime");
                if (gone > 0 && gone < now || text(q, "status_en").toLowerCase(Locale.US).matches(".*(ended|cancel).*")) continue;
                int hard = java.util.Arrays.asList("", "", "yellow", "orange", "red").lastIndexOf(text(q, "risk_colour_en").toLowerCase(Locale.US)); String type = text(q, "alert_type"), name = text(q, "alert_name_en");
                if (hard < 2) hard = type.equals("warning") ? 3 : type.equals("watch") ? 2 : 1;
                add(out, name.isEmpty() ? "Alert" : name.substring(0, 1).toUpperCase(Locale.US) + name.substring(1), hard, until, now);
            }
        } catch (IOException | JSONException e) { return null; }
        List<Warning> list = new ArrayList<>(out.values());
        Collections.sort(list, (x, y) -> x.hard != y.hard ? y.hard - x.hard : x.title.compareTo(y.title));
        return list;
    }
    private static void add(Map<String, Warning> to, String title, int hard, long until, long now) {
        if (title.isEmpty() || until > 0 && until <= now) return;
        Warning w = to.get(title);
        if (w == null) { w = new Warning(); w.title = title; to.put(title, w); }
        w.hard = Math.max(w.hard, hard); w.until = Math.max(w.until, until);
    }
    private static String text(JSONObject o, String name) { return o.isNull(name) ? "" : o.optString(name); }
    private static long time(JSONObject o, String... names) {
        for (String n : names) { String s = text(o, n); if (!s.isEmpty()) try { return (s.matches(".*(Z|[+-]\\d\\d:?\\d\\d)$") ? OffsetDateTime.parse(s).toInstant() : Instant.parse(s + "Z")).toEpochMilli(); } catch (RuntimeException odd) { } }
        return 0;
    }

    /** 1 to 5, or 0 where no rating is in effect */
    int danger(Place p, long now) {
        try { JSONObject d = new JSONObject(Keep.read(file(p, "danger"))); return now >= d.optLong("from") - HOUR && now < d.optLong("until") ? d.optInt("level") : 0; } catch (IOException | JSONException none) { return 0; }
    }

    // ---- Getting it

    /** Android runs it about every half hour, when there is a connection, for as long as there is a widget */
    void schedule() {
        JobScheduler jobs = (JobScheduler) app.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (all(app).length == 0) { jobs.cancel(EVERY); return; }
        if (jobs.getPendingJob(EVERY) == null)
            jobs.schedule(new JobInfo.Builder(EVERY, new ComponentName(app, WidgetJob.class)).setPeriodic(30 * MINUTE).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }

    /** Now, as a job of its own: since version 15 Android takes the connection from an app that has just left the screen, but not from its jobs */
    void soon() {
        if (all(app).length == 0) return;
        JobInfo.Builder job = new JobInfo.Builder(SOON, new ComponentName(app, WidgetJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        if (android.os.Build.VERSION.SDK_INT >= 31) job.setExpedited(true);
        ((JobScheduler) app.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(job.build());
    }

    /** Gets what is old by now for all spots on widgets, and draws the widgets. False when something could not be had */
    synchronized boolean refresh() {
        Map<String, Place> want = new HashMap<>();
        for (int w : all(app)) { Place p = where(choice(w)); if (p != null) want.put(p.key(), p); }
        java.util.Set<String> spots = new java.util.HashSet<>();   // a map shows no avalanche danger, and has its own outlines of the warnings
        for (int w : spots(app)) { Place p = where(choice(w)); if (p != null) spots.add(p.key()); }
        boolean fine = true;
        List<Place> rated = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (Place p : want.values()) {
            String at = String.format(Locale.US, "%.4f,%.4f", p.lat, p.lon);
            if (old(p, "forecast", 50, now)) fine &= (get(file(p, "forecast"), "https://api.open-meteo.com/v1/forecast?latitude=" + at.replace(",", "&longitude=") + "&hourly=" + String.join(",", ASKED)
                + "&past_days=1&forecast_days=7&models=ncep_nbm_conus,best_match&timeformat=unixtime&wind_speed_unit=kn&temperature_unit=fahrenheit", "hourly") || backup(p, at));
            if (!spots.contains(p.key())) continue;
            if (old(p, "us", 20, now)) fine &= get(file(p, "us"), "https://api.weather.gov/alerts/active?point=" + at, "features");
            if (north(p) && old(p, "canada", 20, now)) fine &= get(file(p, "canada"), "https://api.weather.gc.ca/collections/weather-alerts/items?f=json&lang=en&limit=50&skipGeometry=true&bbox="
                + String.format(Locale.US, "%.4f,%.4f,%.4f,%.4f", p.lon - 5e-4, p.lat - 5e-4, p.lon + 5e-4, p.lat + 5e-4), "features");
            if (old(p, "danger", ratedEvery(p), now)) rated.add(p);
        }
        if (!rated.isEmpty()) { Widget.draw(app); fine &= rate(rated); }   // the danger comes as a large file: the weather does not wait for it
        File[] there = root.listFiles();
        if (there != null) for (File f : there) if (!f.getName().startsWith("map") && !want.containsKey(f.getName().replaceAll("\\.[a-z]+$", ""))) f.delete();
        Widget.draw(app);
        return fine;
    }
    private boolean old(Place p, String what, int minutes, long now) { long age = now - file(p, what).lastModified(); return age > minutes * MINUTE || age < 0; }

    /** Minutes: a spot outside all zones is looked up again after a week, one without a rating (as in summer) after 12 hours */
    private int ratedEvery(Place p) { try { JSONObject d = new JSONObject(Keep.read(file(p, "danger"))); return !d.has("level") ? 7 * 1440 : d.optInt("level") == 0 ? 720 : 240; } catch (IOException | JSONException none) { return 0; } }
    /** The avalanche danger of all zones comes as one file (about 120 KB), of which only these spots' ratings are kept */
    private boolean rate(List<Place> places) {
        try {
            JSONArray zones = new JSONObject(ask("https://api.avalanche.org/v2/public/products/map-layer")).getJSONArray("features");
            Map<Place, JSONObject> found = new HashMap<>();
            for (int i = 0; i < zones.length(); i++) {
                JSONObject z = zones.getJSONObject(i), g = z.optJSONObject("geometry"), q = z.optJSONObject("properties");
                if (g == null || q == null) continue;
                JSONArray c = g.getJSONArray("coordinates"), shapes = g.optString("type").equals("Polygon") ? new JSONArray().put(c) : c;
                for (int k = 0; k < shapes.length(); k++) {
                    JSONArray rings = shapes.getJSONArray(k);
                    for (Place p : places) {
                        if (found.containsKey(p) || !Spot.inside(ring(rings.getJSONArray(0)), p.lon, p.lat)) continue;
                        boolean hole = false;
                        for (int r = 1; r < rings.length(); r++) hole |= Spot.inside(ring(rings.getJSONArray(r)), p.lon, p.lat);
                        if (hole) continue;
                        int level = q.optInt("danger_level"); long until = time(q, "end_date");
                        found.put(p, new JSONObject().put("level", level >= 1 && level <= 5 ? level : 0).put("from", time(q, "start_date")).put("until", until == 0 ? Long.MAX_VALUE : until));
                    }
                }
            }
            for (Place p : places) Keep.write(file(p, "danger"), found.containsKey(p) ? found.get(p).toString() : "{}");
            return true;
        } catch (IOException | JSONException e) { android.util.Log.w("HighRouteWidget", "danger: " + e); return false; }
    }
    private static double[][] ring(JSONArray a) throws JSONException {
        double[][] out = new double[a.length()][];
        for (int i = 0; i < out.length; i++) out[i] = new double[]{a.getJSONArray(i).getDouble(0), a.getJSONArray(i).getDouble(1)};
        return out;
    }

    /** Where Open-Meteo refuses, as when an internet connection asked too much in a day: the National Weather Service, in the US */
    private boolean backup(Place p, String at) {
        try {
            String to = new JSONObject(ask("https://api.weather.gov/points/" + at)).getJSONObject("properties").getString("forecastGridData");
            if (!to.startsWith("https://api.weather.gov/gridpoints/")) return false;
            Keep.write(file(p, "forecast"), Backup.read(ask(to), p.lat, p.lon));
            return true;
        } catch (IOException | JSONException | RuntimeException none) { android.util.Log.w("HighRouteWidget", "backup: " + none.getClass().getSimpleName()); return false; }
    }
    private boolean get(File to, String url, String must) {
        try {
            String text = ask(url);
            new JSONObject(text).get(must);   // not such as the sign-in page of a network
            Keep.write(to, text);
            return true;
        } catch (IOException | JSONException e) { android.util.Log.w("HighRouteWidget", to.getName().replaceAll(".*\\.", "") + ": " + e.getClass().getSimpleName()); return false; }
    }
    private static String ask(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20_000); c.setReadTimeout(40_000); c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "HighRoute-Android");
        try {
            int code = c.getResponseCode();
            if (url.startsWith("https://api.weather.gov/alerts/") && (code == 400 || code == 404)) return "{\"features\":[]}";   // a place outside the US
            if (code != 200) throw new IOException(url + " " + code);
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] some = new byte[8192];
                for (int n; (n = in.read(some)) > 0; ) { all.write(some, 0, n); if (all.size() > 6_000_000) throw new IOException("too large"); }
            }
            return new String(all.toByteArray(), StandardCharsets.UTF_8);
        } finally { c.disconnect(); }
    }
}
