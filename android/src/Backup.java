package io.github.highroutewx.highroute;

import java.time.Duration;
import java.time.OffsetDateTime;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The National Weather Service's forecast in Open-Meteo's form, for a widget whose question that service refuses. The same as in backup.js, with which it must agree */
final class Backup {
    private static final String[] FALLS = {"thunderstorms", "freezing_rain", "sleet", "freezing_drizzle", "snow_showers", "snow", "rain_showers", "rain", "drizzle"};
    private static final int[][] CODES = {{95, 95, 95}, {66, 66, 67}, {66, 66, 67}, {56, 56, 57}, {85, 85, 86}, {71, 73, 75}, {80, 81, 82}, {61, 63, 65}, {51, 53, 55}};

    static String read(String answer, double lat, double lon) throws JSONException {
        JSONObject p = new JSONObject(answer).getJSONObject("properties");
        JSONArray temps = values(p, "temperature");
        if (temps.length() == 0) throw new JSONException("no forecast");
        long from = -Math.floorDiv(-span(temps, 0)[0], Spot.HOUR) * Spot.HOUR;
        int n = (int) Math.min(400, Math.round((span(temps, temps.length() - 1)[1] - from) / (double) Spot.HOUR));
        double[] temp = at(p, "temperature", from, n), sky = at(p, "skyCover", from, n), wind = at(p, "windSpeed", from, n), gust = at(p, "windGust", from, n), side = at(p, "windDirection", from, n);
        double[] water = sum(p, "quantitativePrecipitation", from, n), snow = sum(p, "snowfallAmount", from, n);
        JSONArray[] words = new JSONArray[n];
        JSONArray w = values(p, "weather");
        for (int k = 0; k < w.length(); k++) { long[] s = span(w, k); for (int i = first(s[0], from); i < n && from + i * Spot.HOUR < s[1]; i++) words[i] = w.getJSONObject(k).optJSONArray("value"); }
        JSONArray time = new JSONArray(), day = new JSONArray(), code = new JSONArray();
        for (int i = 0; i < n; i++) {
            long t = from + i * Spot.HOUR;
            snow[i] /= 10; temp[i] = temp[i] * 1.8 + 32; wind[i] /= 1.852; gust[i] /= 1.852;
            time.put(t / 1000); day.put(sunny(t, lat, lon) ? 1 : 0);
            int c = code(words[i], sky[i], water[i], snow[i]);
            code.put(c < 0 ? JSONObject.NULL : (Object) c);
        }
        return new JSONObject().put("hourly", new JSONObject().put("time", time).put("temperature_2m", list(temp)).put("precipitation", list(water)).put("snowfall", list(snow)).put("weather_code", code)
            .put("wind_speed_10m", list(wind)).put("wind_gusts_10m", list(gust)).put("wind_direction_10m", list(side)).put("is_day", day)).toString();
    }
    private static JSONArray values(JSONObject p, String name) { JSONObject o = p.optJSONObject(name); JSONArray a = o == null ? null : o.optJSONArray("values"); return a == null ? new JSONArray() : a; }
    private static long[] span(JSONArray list, int k) throws JSONException {
        String[] s = list.getJSONObject(k).getString("validTime").split("/");
        long a = OffsetDateTime.parse(s[0]).toInstant().toEpochMilli();
        return new long[]{a, a + Duration.parse(s[1]).toMillis()};
    }
    private static int first(long a, long from) { return (int) Math.max(0, -Math.floorDiv(-(a - from), Spot.HOUR)); }
    private static double[] at(JSONObject p, String name, long from, int n) throws JSONException {
        double[] out = new double[n];
        java.util.Arrays.fill(out, Double.NaN);
        JSONArray l = values(p, name);
        for (int k = 0; k < l.length(); k++) {
            if (l.getJSONObject(k).isNull("value")) continue;
            long[] s = span(l, k);
            for (int i = first(s[0], from); i < n && from + i * Spot.HOUR < s[1]; i++) out[i] = l.getJSONObject(k).getDouble("value");
        }
        return out;
    }
    /** An amount belongs to the hour before its time */
    private static double[] sum(JSONObject p, String name, long from, int n) throws JSONException {
        double[] out = new double[n];
        JSONArray l = values(p, name);
        for (int k = 0; k < l.length(); k++) {
            if (l.getJSONObject(k).isNull("value")) continue;
            long[] s = span(l, k);
            double each = l.getJSONObject(k).getDouble("value") / Math.max(1, (s[1] - s[0]) / (double) Spot.HOUR);
            for (int i = (int) Math.max(0, Math.round((s[0] - from) / (double) Spot.HOUR) + 1); i < n && from + i * Spot.HOUR <= s[1]; i++) out[i] += each;
        }
        return out;
    }
    private static JSONArray list(double[] v) throws JSONException { JSONArray a = new JSONArray(); for (double d : v) a.put(Double.isNaN(d) ? JSONObject.NULL : (Object) d); return a; }

    private static int code(JSONArray list, double sky, double water, double snow) {
        int best = -1, hard = 0; boolean fog = false;
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject w = list.optJSONObject(i);
            if (w == null) continue;
            String name = w.optString("weather"), much = w.optString("intensity"), cover = w.optString("coverage");
            fog |= name.contains("fog");
            int k = java.util.Arrays.asList(FALLS).indexOf(name);
            if (k < 0 || cover.matches(".*(chance|isolated|scattered).*") && water < .05 && snow <= 0 || best >= 0 && k >= best) continue;
            best = k; hard = much.contains("light") ? 0 : much.contains("heavy") ? 2 : 1;
        }
        if (best >= 0) return CODES[best][hard];
        if (snow > 0) return snow >= 1.5 ? 75 : snow >= .5 ? 73 : 71;
        if (water >= .1) return water >= 4 ? 65 : water >= 1.5 ? 63 : 61;
        return fog ? 45 : Double.isNaN(sky) ? -1 : sky >= 88 ? 3 : sky >= 45 ? 2 : sky >= 13 ? 1 : 0;
    }

    /** Whether the sun is up, to a few minutes */
    static boolean sunny(long t, double lat, double lon) {
        double d = t / 86400000.0 - 10957.5, g = Math.toRadians(357.529 + .98560028 * d), l = Math.toRadians(280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)), e = Math.toRadians(23.439);
        double up = Math.asin(Math.sin(e) * Math.sin(l)), side = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), turn = Math.toRadians((18.697374558 + 24.06570982441908 * d) * 15 + lon) - side, a = Math.toRadians(lat);
        return Math.sin(a) * Math.sin(up) + Math.cos(a) * Math.cos(up) * Math.cos(turn) > -.0145;
    }
}
