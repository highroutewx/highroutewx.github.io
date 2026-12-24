package io.github.highroutewx.highroute;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;

/** The forecast of one spot, worked out as on the page (readSpot, daysOf and amount in forecast.js, detail.js and ahead.js). Nothing here touches Android */
final class Spot {
    static final long HOUR = 3600_000L;
    static final int RAIN = 0, MIX = 1, SNOW = 2, ICE = 3;   // the kinds, as in forecast.js
    static final int CLEAR = 0, PARTLY = 1, CLOUDY = 2, FOG = 3, WET = 4, MIXED = 5, SNOWY = 6, STORM = 7;   // the pictures

    /** An hour; its amounts fell in the hour before its time. water in mm, snow in cm, wind in knots, NaN where unknown */
    static final class Hour { long t; double temp, water, snow, wind, gust, from; int code, kind; boolean day; }
    /** Some hours together: what a column of the widget shows */
    static final class Part { long from; double low, high, temp, snow, rain; int sky; boolean day; }

    /** Each list has the hours of time (seconds): the blend's number, or the best model's where there is none. NaN where there is no number */
    static List<Hour> read(long[] time, double[] temp, double[] water, double[] snow, double[] code, double[] wind, double[] gust, double[] from, double[] day, long since) {
        List<Hour> out = new ArrayList<>();
        for (int i = 0; i < time.length; i++) {
            if (time[i] * 1000 < since - HOUR || Double.isNaN(temp[i])) continue;
            Hour h = new Hour();
            h.t = time[i] * 1000; h.temp = temp[i]; h.code = Double.isNaN(code[i]) ? -1 : (int) code[i];
            h.water = or0(water[i]); h.wind = wind[i]; h.gust = gust[i]; h.from = from[i]; h.day = !(day[i] == 0);
            boolean icy = h.code == 56 || h.code == 57 || h.code == 66 || h.code == 67, cold = !icy && (h.temp <= 30 || h.temp <= 33 && h.water < .9);
            h.snow = Math.max(or0(snow[i]), cold ? h.water * .7 : 0);
            double melted = Math.min(h.water, h.snow / .7);   // the service counts 7 cm of snow for 10 mm of water
            h.kind = icy ? ICE : h.water < .05 ? (h.snow > 0 ? SNOW : RAIN) : melted / h.water >= .8 ? SNOW : melted / h.water >= .2 ? MIX : RAIN;
            out.add(h);
        }
        return out;
    }
    private static double or0(double v) { return Double.isNaN(v) ? 0 : v; }

    static int picture(Hour h) {
        int c = h.code;
        if (c >= 95) return STORM;
        if (c >= 50) return h.kind == ICE || h.kind == MIX ? MIXED : c >= 71 && c <= 77 || c == 85 || c == 86 || h.kind == SNOW && h.water >= .05 ? SNOWY : WET;
        return c >= 45 ? FOG : c == 3 ? CLOUDY : c == 2 ? PARTLY : c < 0 ? CLOUDY : CLEAR;
    }

    /** The next hours in steps, from the present hour */
    static List<Part> steps(List<Hour> all, int hours, int most) {
        List<Part> out = new ArrayList<>();
        for (int i = 0; i + hours < all.size() && out.size() < most; i += hours) out.add(part(all.get(i), all.subList(i + 1, i + 1 + hours)));
        return out;
    }

    /** Calendar days: an amount belongs to the hour before its time, and a last bit of today of up to 2 hours is left out */
    static List<Part> days(List<Hour> all, int most, TimeZone zone) {
        List<Part> out = new ArrayList<>();
        Calendar c = Calendar.getInstance(zone);
        for (int i = 0, j; i < all.size() && out.size() < most; i = j) {
            int day = dayOf(c, all.get(i));
            for (j = i + 1; j < all.size() && dayOf(c, all.get(j)) == day; j++) { }
            if (j - i > 2) out.add(part(null, all.subList(i, j)));
        }
        return out;
    }
    /** The highest and lowest of a whole calendar day, with its hours that are over. Null where there are none */
    static double[] range(List<Hour> all, long t, TimeZone zone) {
        Calendar c = Calendar.getInstance(zone);
        Hour at = new Hour(); at.t = t;
        int day = dayOf(c, at);
        double low = Double.MAX_VALUE, high = -Double.MAX_VALUE;
        for (Hour h : all) if (dayOf(c, h) == day) { low = Math.min(low, h.temp); high = Math.max(high, h.temp); }
        return low > high ? null : new double[]{high, low};
    }
    private static int dayOf(Calendar c, Hour h) { c.setTimeInMillis(h.t - 1); return c.get(Calendar.YEAR) * 1000 + c.get(Calendar.DAY_OF_YEAR); }

    private static Part part(Hour first, List<Hour> hours) {
        Part p = new Part();
        p.from = first == null ? hours.get(0).t - HOUR : first.t;
        p.low = Double.MAX_VALUE; p.high = -Double.MAX_VALUE; p.temp = (first == null ? hours.get(0) : first).temp;
        Hour wettest = hours.get(0), storm = null;
        List<Hour> light = new ArrayList<>();
        for (Hour h : hours) {
            p.low = Math.min(p.low, h.temp); p.high = Math.max(p.high, h.temp);
            p.snow += h.snow;
            p.rain += Math.max(0, h.water - (h.kind == SNOW ? h.water : Math.min(h.water, h.snow / .7)));
            if (h.water > wettest.water) wettest = h;
            if (h.code >= 95) storm = h;
            if (h.day) light.add(h);
        }
        // A picture of what falls, if that is worth showing; else the usual sky, by day where there is one
        boolean wet = p.rain >= (first == null ? .5 : .2) || p.snow >= (first == null ? .5 : .1);
        int[] skies = (light.isEmpty() || first != null ? hours : light).stream().filter(h -> h.code < 50).mapToInt(Spot::picture).sorted().toArray();
        p.sky = storm != null ? STORM : wet && wettest.code >= 50 ? picture(wettest) : wet ? (p.snow / .7 > p.rain * 4 ? SNOWY : p.snow > .1 ? MIXED : WET) : skies.length > 0 ? skies[skies.length / 2] : picture(wettest);
        p.day = first == null || first.day;
        return p;
    }

    // ---- In the reader's units
    static String temp(double f, boolean metric) { return Math.round(metric ? (f - 32) / 1.8 : f) + "\u00b0"; }
    static long wind(double knots, boolean metric) { return Math.round(knots * (metric ? 1.852 : 1.15078)); }
    static final String[] COMPASS = {"N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"};
    static String compass(double d) { return COMPASS[(int) (Math.round(d / 22.5) % 16)]; }

    /** Snow in cm or rain in mm. Nothing where the page says 0 */
    static String amount(double v, boolean snow, boolean cm) {
        double n = cm ? v : snow ? v / 2.54 : v / 25.4;
        if (n < (cm ? .1 : .01)) return "";
        String unit = cm ? snow ? " cm" : " mm" : "\"";
        if (n < (snow || cm ? 1 : .1)) return "<" + (snow || cm ? "1" : ".1") + unit;
        return (snow || cm ? String.valueOf(Math.round(n)) : String.format(java.util.Locale.US, "%.1f", n)) + unit;
    }

    static final Object[][] WORDS = {{0, "Clear"}, {1, "Mostly clear"}, {2, "Partly cloudy"}, {3, "Cloudy"}, {45, "Fog"}, {48, "Freezing fog"}, {51, "Light drizzle"}, {53, "Drizzle"}, {55, "Heavy drizzle"},
        {56, "Freezing drizzle"}, {57, "Freezing drizzle"}, {61, "Light rain"}, {63, "Rain"}, {65, "Heavy rain"}, {66, "Freezing rain"}, {67, "Heavy freezing rain"}, {71, "Light snow"}, {73, "Snow"}, {75, "Heavy snow"},
        {77, "Snow grains"}, {80, "Light showers"}, {81, "Showers"}, {82, "Heavy showers"}, {85, "Snow showers"}, {86, "Heavy snow showers"}, {95, "Thunderstorms"}, {96, "Thunderstorms with hail"}, {99, "Thunderstorms with hail"}};
    static String words(int code) { for (Object[] w : WORDS) if ((int) w[0] == code) return (String) w[1]; return ""; }

    // ---- Avalanche zones: rings of [lon, lat]
    static boolean inside(double[][] ring, double x, double y) {
        boolean on = false;
        for (int i = 0, j = ring.length - 1; i < ring.length; j = i++)
            if (ring[i][1] > y != ring[j][1] > y && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) on = !on;
        return on;
    }
}
