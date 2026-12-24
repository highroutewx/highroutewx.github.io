package io.github.highroutewx.highroute;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.format.DateFormat;
import android.text.style.StyleSpan;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONObject;

/** One spot on the home screen: the weather now and whether a warning is in effect; where there is room, also the avalanche danger and the next 24 hours or 5 days */
public class Widget extends AppWidgetProvider {
    static final String PINNED = "io.github.highroutewx.highroute.PINNED";
    static final int[][] PICTURES = {{R.drawable.w_clear, R.drawable.w_night}, {R.drawable.w_partly, R.drawable.w_partly_night}, {R.drawable.w_cloudy, R.drawable.w_cloudy}, {R.drawable.w_fog, R.drawable.w_fog},
        {R.drawable.w_wet, R.drawable.w_wet}, {R.drawable.w_mixed, R.drawable.w_mixed}, {R.drawable.w_snowy, R.drawable.w_snowy}, {R.drawable.w_storm, R.drawable.w_storm}};

    /** Added with the page's button: the launcher says which widget it became */
    @Override public void onReceive(Context c, Intent i) {
        int widget = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!PINNED.equals(i.getAction())) { super.onReceive(c, i); return; }
        WidgetData d = new WidgetData(c);
        if (widget == AppWidgetManager.INVALID_APPWIDGET_ID || d.choice(widget).length() > 0) return;
        try { d.choose(widget, new JSONObject(i.getStringExtra("choice"))); } catch (org.json.JSONException | NullPointerException odd) { return; }
        work(() -> { d.schedule(); draw(d.app); d.soon(); });
    }
    private void work(Runnable what) { PendingResult wait = goAsync(); WidgetData.WORK.execute(() -> { try { what.run(); } finally { wait.finish(); } }); }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] widgets) { work(() -> { new WidgetData(c).schedule(); draw(c); }); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int widget, Bundle sizes) { work(() -> draw(c)); }
    @Override public void onDeleted(Context c, int[] widgets) { WidgetData d = new WidgetData(c); for (int w : widgets) d.forget(w); }
    @Override public void onDisabled(Context c) { new WidgetData(c).schedule(); }

    static void draw(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        WidgetData data = new WidgetData(c);
        long now = System.currentTimeMillis();
        for (int w : WidgetData.maps(c)) WidgetMap.show(data, w);
        for (int w : WidgetData.spots(c)) {
            Bundle o = m.getAppWidgetOptions(w);
            Shown s = new Shown(data, w, now);
            ArrayList<SizeF> sizes = Build.VERSION.SDK_INT >= 31 ? o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES) : null;
            if (sizes != null && !sizes.isEmpty() && sizes.size() <= 8) {
                Map<SizeF, RemoteViews> each = new HashMap<>();
                for (SizeF z : sizes) each.put(z, views(c, s, z.getWidth(), z.getHeight()));
                m.updateAppWidget(w, new RemoteViews(each));
            } else m.updateAppWidget(w, new RemoteViews(   // sideways, upright
                views(c, s, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 300), o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)),
                views(c, s, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 300), o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110))));
        }
    }

    /** All that a widget says, before its size matters */
    static final class Shown {
        final int widget; final long now, updated; final JSONObject choice; final WidgetData.Place place; final boolean metric, cm;
        final List<Spot.Hour> hours, whole; final List<WidgetData.Warning> warnings; final int danger;
        Shown(WidgetData d, int widget, long now) {
            this.widget = widget; this.now = now; choice = d.choice(widget); place = d.where(choice); metric = d.metric(); cm = d.cm();
            whole = place == null ? new ArrayList<>() : d.forecast(place, now - 25 * Spot.HOUR);
            hours = new ArrayList<>(whole); hours.removeIf(h -> h.t < now - Spot.HOUR);   // whole: also the hours of today that are over
            warnings = place == null ? null : d.warnings(place, now);
            danger = place == null ? 0 : d.danger(place, now);
            updated = place == null ? 0 : d.file(place, "forecast").lastModified();
        }
    }

    static RemoteViews views(Context c, Shown s, float width, float height) {
        float text = Math.max(1, c.getResources().getConfiguration().fontScale);
        boolean medium = width >= 220 * text && height >= 102 * text;
        RemoteViews v = new RemoteViews(c.getPackageName(), medium ? R.layout.widget_medium : R.layout.widget_small);
        // The launcher keeps the views of the last time, so all that comes and goes is set each time
        for (int id : new int[]{R.id.icon, R.id.temp, R.id.wind, R.id.name}) v.setViewVisibility(id, View.VISIBLE);
        for (int id : medium ? new int[]{R.id.badge, R.id.note, R.id.alert, R.id.danger} : new int[]{R.id.badge, R.id.note, R.id.range, R.id.today}) v.setViewVisibility(id, View.GONE);
        if (medium) v.setViewVisibility(R.id.steps, View.VISIBLE);
        tint(c, v, R.id.note, "setTextColor", R.color.soft);
        if (s.place == null || s.hours.isEmpty()) {
            for (int id : new int[]{R.id.icon, R.id.temp, R.id.wind}) v.setViewVisibility(id, View.GONE);
            boolean here = s.choice.optString("kind").equals("here");
            v.setTextViewText(R.id.name, s.place == null ? "High Route" : s.place.name);
            v.setTextViewText(R.id.note, s.place != null ? "No forecast yet" : here ? "Open High Route to find your location" : "Tap to choose a place");
            v.setViewVisibility(R.id.note, View.VISIBLE);
            if (medium) { v.setViewVisibility(R.id.steps, View.GONE); v.setTextViewText(R.id.updated, ""); }
            v.setOnClickPendingIntent(android.R.id.background, s.place == null && !here ? setup(c, s.widget) : open(c, s));
            return v;
        }
        v.setOnClickPendingIntent(android.R.id.background, open(c, s));
        Spot.Hour h = s.hours.get(0);
        String unit = s.metric ? " km/h" : " mph", sky = Spot.words(h.code);
        String wind = Double.isNaN(h.wind) ? "" : (Double.isNaN(h.from) ? "Wind " : Spot.compass(h.from) + " ") + Spot.wind(h.wind, s.metric) + (Double.isNaN(h.gust) ? "" : ", gusts " + Spot.wind(h.gust, s.metric)) + unit;
        boolean old = s.now - s.updated > 3 * Spot.HOUR;   // without a connection the last forecast stays, and says when it is from
        v.setTextViewText(R.id.name, old && !medium ? "From " + moment(c, s.updated, s.now) + ": " + s.place.name : s.place.name);
        v.setImageViewResource(R.id.icon, PICTURES[Spot.picture(h)][h.day ? 0 : 1]);
        v.setTextViewText(R.id.temp, Spot.temp(h.temp, s.metric));
        WidgetData.Warning worst = s.warnings == null || s.warnings.isEmpty() ? null : s.warnings.get(0);
        String alert = s.warnings == null ? "Warnings could not be checked" : worst == null ? "" : worst.title + (worst.until > 0 ? " until " + moment(c, worst.until, s.now) : "") + (s.warnings.size() > 1 ? ", " + (s.warnings.size() - 1) + " more" : "");
        int color = worst == null ? R.color.soft : worst.hard >= 3 ? R.color.bad : worst.hard == 2 ? R.color.high : R.color.mild;
        double[] day = Spot.range(s.whole, s.now, TimeZone.getDefault());
        v.setContentDescription(android.R.id.background, String.join(". ", s.place.name, Spot.temp(h.temp, s.metric) + " " + sky, day == null ? "" : "High " + Spot.temp(day[0], s.metric) + ", low " + Spot.temp(day[1], s.metric), wind, alert));

        if (!medium) {
            boolean narrow = width < 150 * text;   // a badge says only that there is a warning; the words are where there is room
            v.setViewVisibility(R.id.name, height >= 74 * text || old ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.wind, height >= (old ? 74 : 59) * text ? View.VISIBLE : View.GONE);
            v.setTextViewText(R.id.wind, narrow && !Double.isNaN(h.wind) ? (Double.isNaN(h.from) ? "Wind " : Spot.compass(h.from) + " ") + Spot.wind(h.wind, s.metric) + unit : wind);
            badge(c, v, worst, color, s.warnings == null);
            // The day's high and low: beside the temperature, or in a line of their own, or where there is neither room in place of the wind
            if (day != null) {
                String high = "H " + Spot.temp(day[0], s.metric), least = "L " + Spot.temp(day[1], s.metric);
                boolean beside = width >= 24 + 38 + 92 * text + (worst != null || s.warnings == null ? 24 : 0), line = !beside && height >= 90 * text;
                v.setTextViewText(R.id.range, high + "\n" + least); v.setTextViewText(R.id.today, high + "  " + least);
                v.setViewVisibility(R.id.range, beside ? View.VISIBLE : View.GONE);
                v.setViewVisibility(R.id.today, beside ? View.GONE : View.VISIBLE);
                if (!beside && !line) v.setViewVisibility(R.id.wind, View.GONE);
            }
            if (!alert.isEmpty()) { v.setTextViewText(R.id.note, alert); tint(c, v, R.id.note, "setTextColor", color); v.setViewVisibility(R.id.note, height >= 122 * text ? View.VISIBLE : View.GONE); }
            return v;
        }

        v.setTextViewText(R.id.wind, sky.isEmpty() ? wind : wind.isEmpty() ? sky : sky + ", " + wind);
        v.setTextViewText(R.id.updated, width >= 280 * text || old ? moment(c, s.updated, s.now) : "");
        float room = height - 16 - (38 + 6 + 66) * text;   // left after the weather now and the columns
        boolean said = !alert.isEmpty() && room >= 14 * text;
        if (said) { v.setTextViewText(R.id.alert, alert); tint(c, v, R.id.alert, "setTextColor", color); v.setViewVisibility(R.id.alert, View.VISIBLE); room -= 19 * text; }
        else badge(c, v, worst, color, s.warnings == null);
        if (s.danger > 0 && room >= 14 * text) {
            v.setTextViewText(R.id.danger, "Avalanche danger: " + s.danger + " " + WidgetData.DANGER[s.danger]);
            tint(c, v, R.id.danger, "setTextColor", s.danger >= 4 ? R.color.bad : s.danger == 3 ? R.color.high : s.danger == 2 ? R.color.mild : R.color.soft);
            v.setViewVisibility(R.id.danger, View.VISIBLE);
            room -= 19 * text;
        }
        boolean days = s.choice.optBoolean("days"), low = height < 127 * text;
        int most = Math.max(3, (int) ((width - 28) / ((days ? 48 : 40) * text)));
        v.removeAllViews(R.id.steps);
        for (Spot.Part p : days ? Spot.days(s.hours, Math.min(5, most), TimeZone.getDefault()) : Spot.steps(s.hours, 3, Math.min(8, most))) {
            RemoteViews one = new RemoteViews(c.getPackageName(), R.layout.widget_step);
            boolean snowy = p.snow >= .1 && p.snow / .7 >= p.rain;
            String fell = Spot.amount(snowy ? p.snow : p.rain, snowy, s.cm);
            one.setTextViewText(R.id.when, days ? DateFormat.format("EEE", new Date(p.from)) : hour(c, p.from));
            one.setImageViewResource(R.id.icon, PICTURES[p.sky][days || p.day ? 0 : 1]);
            one.setTextViewText(R.id.temp, days ? range(c, s, p, room >= 16 * text) : Spot.temp(p.temp, s.metric));
            one.setTextViewText(R.id.amount, fell);
            tint(c, one, R.id.amount, "setTextColor", p.sky == Spot.MIXED ? R.color.mix : snowy ? R.color.snow : R.color.rain);
            if (low) one.setViewVisibility(R.id.icon, View.GONE);
            v.addView(R.id.steps, one);
        }
        return v;
    }

    /** A day's high, bold, and low: named, one above the other, where there is room for a second line */
    private static CharSequence range(Context c, Shown s, Spot.Part p, boolean tall) {
        double[] day = Spot.range(s.whole, p.from + Spot.HOUR, TimeZone.getDefault());
        String high = Spot.temp(day == null ? p.high : day[0], s.metric), low = Spot.temp(day == null ? p.low : day[1], s.metric);
        SpannableString all = new SpannableString(tall ? "H " + high + "\nL " + low : high + " " + low);
        all.setSpan(new StyleSpan(Typeface.BOLD), 0, all.length() - low.length() - (tall ? 3 : 1), 0);
        return all;
    }

    /** Follows the phone's light and dark theme by itself where Android can, else from the next update on */
    private static void tint(Context c, RemoteViews v, int id, String how, int color) { if (Build.VERSION.SDK_INT >= 31) v.setColor(id, how, color); else v.setInt(id, how, c.getColor(color)); }
    private static void badge(Context c, RemoteViews v, WidgetData.Warning worst, int color, boolean unknown) {
        if (worst == null && !unknown) return;
        v.setImageViewResource(R.id.badge, unknown ? R.drawable.w_unknown : R.drawable.w_warning);
        tint(c, v, R.id.badge, "setColorFilter", color);
        v.setViewVisibility(R.id.badge, View.VISIBLE);
    }

    static String hour(Context c, long t) { return DateFormat.format(DateFormat.is24HourFormat(c) ? "H:mm" : "h a", new Date(t)).toString(); }
    static String moment(Context c, long t, long now) {
        String time = DateFormat.format(DateFormat.is24HourFormat(c) ? "H:mm" : "h:mm a", new Date(t)).toString();
        return Math.abs(t - now) < 20 * Spot.HOUR ? time : DateFormat.format("EEE", new Date(t)) + (t > now ? " " + time : "");
    }

    static PendingIntent setup(Context c, int widget) {
        return PendingIntent.getActivity(c, widget, new Intent(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE, null, c, WidgetSetup.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    /** Opens the app with the spot's full forecast. The address keeps the intents apart and says where to go */
    static PendingIntent open(Context c, Shown s) {
        Uri to = Uri.parse("highroute://widget/" + s.widget + (s.place == null ? "" : "?spot=" + String.format(java.util.Locale.US, "%.4f,%.4f", s.place.lat, s.place.lon)));
        return PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, to, c, Main.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
