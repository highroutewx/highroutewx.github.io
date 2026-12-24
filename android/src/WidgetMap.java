package io.github.highroutewx.highroute;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.RemoteViews;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/** A map around one spot: radar, the rain and snow of the next 24 hours, or the temperature. The site's picture.html draws it, unseen; the last picture stays until there is a newer one */
public class WidgetMap extends Widget {
    static final ExecutorService DRAW = Executors.newSingleThreadExecutor();   // apart from the forecasts, which do not wait for the pictures
    static final int LIMIT = 75;   // seconds for one picture

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int widget, Bundle sizes) { super.onAppWidgetOptionsChanged(c, m, widget, sizes); new WidgetData(c).soon(); }

    static String layer(JSONObject choice) { String l = choice.optString("layer"); return l.equals("rain") || l.equals("temp") ? l : "radar"; }
    static int km(JSONObject choice) { int km = choice.optInt("km"); return km == 120 || km == 800 ? km : 300; }
    static int every(JSONObject choice) { int m = choice.optInt("every"); return m == 30 || m == 180 ? m : 60; }
    static File picture(WidgetData d, int widget) { return new File(d.root, "map" + widget + ".jpg"); }
    private static File words(WidgetData d, int widget) { return new File(d.root, "map" + widget + ".json"); }
    private static JSONObject said(WidgetData d, int widget) { try { return new JSONObject(Keep.read(words(d, widget))); } catch (IOException | JSONException none) { return new JSONObject(); } }
    static void forget(WidgetData d, int widget) { picture(d, widget).delete(); words(d, widget).delete(); }

    /** What the page has to draw. The address of the picture, so that another size, place or theme is seen as another picture */
    private static JSONObject wanted(WidgetData d, int widget, WidgetData.Place p, JSONObject choice) throws JSONException {
        Bundle o = AppWidgetManager.getInstance(d.app).getAppWidgetOptions(widget);
        int w = Math.max(110, Math.min(800, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 300))), h = Math.max(90, Math.min(800, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 240)));
        double scale = Math.min(d.app.getResources().getDisplayMetrics().density, 1000.0 / Math.max(w, h));   // Android limits the size of a widget's pictures
        return new JSONObject().put("lat", Math.round(p.lat * 1e4) / 1e4).put("lon", Math.round(p.lon * 1e4) / 1e4).put("w", w).put("h", h).put("scale", Math.round(scale * 100) / 100.0).put("km", km(choice)).put("layer", layer(choice))
            .put("night", night(d.app)).put("metric", d.metric()).put("route", choice.optString("kind").equals("route") ? choice.optString("id") : "");
    }
    private static boolean night(Context c) { return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }
    private static boolean metered(Context c) {
        ConnectivityManager m = c.getSystemService(ConnectivityManager.class); Network n = m.getActiveNetwork(); NetworkCapabilities a = n == null ? null : m.getNetworkCapabilities(n);
        return a == null || !Keep.free(a);
    }

    /** Draws the maps that are due, one after the other. False when one could not be drawn */
    static boolean refresh(WidgetData d) {
        boolean fine = true;
        for (int widget : WidgetData.maps(d.app)) try {
            JSONObject choice = d.choice(widget); WidgetData.Place p = d.where(choice);
            if (p == null || choice.optBoolean("wifi") && metered(d.app)) continue;
            JSONObject want = wanted(d, widget, p, choice), was = said(d, widget); String look = want.toString();
            boolean same = look.equals(was.optString("look")) && picture(d, widget).exists();
            long age = System.currentTimeMillis() - was.optLong("checked");
            if (same && age >= 0 && age < (every(choice) - 8) * WidgetData.MINUTE) continue;   // the job does not come at exact times
            Drawing got = new Drawing(); got.make(d.app, want.toString());
            if (got.trouble != null) { android.util.Log.w("HighRouteWidget", "map: " + got.trouble); fine = false; continue; }
            File part = new File(d.root, "map" + widget + ".part"); d.root.mkdirs();
            Files.write(part.toPath(), got.picture); Files.move(part.toPath(), picture(d, widget).toPath(), StandardCopyOption.REPLACE_EXISTING);
            Keep.write(words(d, widget), new JSONObject(got.words).put("look", look).put("checked", System.currentTimeMillis()).toString());
            show(d, widget);
        } catch (JSONException | IOException | RuntimeException e) { android.util.Log.w("HighRouteWidget", "map: " + e); fine = false; }
        return fine;
    }

    /** One picture, made by the site's own code in a page that nobody sees */
    static final class Drawing {
        final CountDownLatch over = new CountDownLatch(1);
        volatile byte[] picture; volatile String words, trouble = "took too long";
        WebView page;

        @JavascriptInterface public void done(String url, String text) {
            try {
                byte[] all = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT); BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(all, 0, all.length, o);
                if (o.outWidth < 50 || o.outWidth > 1100 || o.outHeight > 1100) throw new IllegalArgumentException("size");
                new JSONObject(text); words = text; picture = all; trouble = null;
            } catch (JSONException | RuntimeException e) { trouble = "no picture"; }
            over.countDown();
        }
        @JavascriptInterface public void failed(String why) { fail(why); }
        void fail(String why) { trouble = String.valueOf(why); over.countDown(); }

        void make(Context c, String what) {
            Handler main = new Handler(Looper.getMainLooper());
            main.post(() -> { try { open(c, Main.HOME + "picture.html#" + Uri.encode(what)); } catch (RuntimeException none) { fail("no WebView"); } });
            try { over.await(LIMIT, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            main.post(() -> { if (page != null) { page.stopLoading(); page.destroy(); page = null; } });
        }
        @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"}) private void open(Context c, String url) {
            page = new WebView(c);
            page.getSettings().setJavaScriptEnabled(true);
            page.getSettings().setDomStorageEnabled(true);   // the saved routes, for the line on the map
            page.getSettings().setAllowFileAccess(false); page.getSettings().setAllowContentAccess(false);
            page.addJavascriptInterface(this, "HighRoutePicture");
            page.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }   // it never goes anywhere else
                @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) fail("page " + e.getErrorCode()); }
                @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) fail("page " + e.getStatusCode()); }
                @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail e) { fail("stopped"); if (page == v) page = null; v.destroy(); return true; }
            });
            page.loadUrl(url);
        }
    }

    static void show(WidgetData d, int widget) {
        Context c = d.app; long now = System.currentTimeMillis(); JSONObject choice = d.choice(widget), said = said(d, widget); WidgetData.Place p = d.where(choice); boolean here = choice.optString("kind").equals("here");
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_map);
        Bitmap b = p == null ? null : BitmapFactory.decodeFile(picture(d, widget).getPath());
        v.setViewVisibility(R.id.map, b == null ? View.GONE : View.VISIBLE); if (b != null) v.setImageViewBitmap(R.id.map, b);
        v.setTextViewText(R.id.name, p == null ? "High Route" : p.name);
        List<Spot.Hour> hours = p == null ? null : d.forecast(p, now - Spot.HOUR);
        v.setTextViewText(R.id.temp, hours == null || hours.isEmpty() ? "" : Spot.temp(hours.get(0).temp, d.metric()));
        String what = p == null ? here ? "Open High Route to find your location" : "Tap to choose a place" : b == null ? choice.optBoolean("wifi") && metered(c) ? "The map comes when there is Wi\u2011Fi" : "No map yet" : words(c, said, now);
        v.setTextViewText(R.id.when, what);
        v.setContentDescription(android.R.id.background, (p == null ? "High Route" : "Map of " + p.name) + ". " + what);
        v.setOnClickPendingIntent(android.R.id.background, p == null && !here ? setup(c, widget) : open(c, widget, p, choice));
        AppWidgetManager.getInstance(c).updateAppWidget(widget, v);
    }
    /** What the picture shows and when. An old one says so by its time */
    private static String words(Context c, JSONObject said, long now) {
        String layer; try { layer = new JSONObject(said.optString("look")).optString("layer"); } catch (JSONException none) { layer = ""; }
        boolean clear = said.optBoolean("clear"); String t = moment(c, said.optLong("time"), now);
        return (layer.equals("rain") ? (clear ? "Dry until " : "Rain and snow until ") + t : layer.equals("temp") ? "Temperature, " + t : (said.optBoolean("blind") ? "No radar at this spot, " : clear ? "Radar: dry, " : "Radar, ") + t) + (said.optBoolean("unsure") ? ". Warnings not checked" : "");
    }
    /** Opens the app's map at the same place with the same layer, about as large */
    private static PendingIntent open(Context c, int widget, WidgetData.Place p, JSONObject choice) {
        String to = "highroute://widget/" + widget;
        if (p != null) to += "?map=" + String.format(Locale.US, "%.4f,%.4f,%d,%s", p.lat, p.lon, (int) Math.max(4, Math.min(11, Math.round(Math.log(40075 * Math.cos(Math.toRadians(p.lat)) / km(choice) * 360 / 256) / Math.log(2)))), layer(choice));
        return PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(to), c, Main.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
