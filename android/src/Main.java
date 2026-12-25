package io.github.highroutewx.highroute;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows the High Route page over the whole screen. Everything else is in the page itself. */
public class Main extends Activity {
    static final String HOME = "https://highroutewx.github.io/";
    static final int OPEN = 2, PLACE = 3;
    WebView page;
    Keep keep;                      // the copies for when there is no connection
    ValueCallback<Uri[]> choosing;  // the page waiting for a file
    boolean full;   // the map fills the whole screen, without the phone's bars
    boolean under;  // the page has the map under the status bar
    volatile int top, left, right;  // room the camera needs on each side then, in the page's pixels
    GeolocationPermissions.Callback asking;   // the page waiting to know where it is
    boolean failed;

    static boolean ours(Uri to) {
        return to.toString().startsWith(HOME);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        keep = Keep.in(this);
        page = new WebView(this);
        page.setBackgroundColor(getColor(R.color.night));
        WebSettings s = page.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        page.addJavascriptInterface(new Bridge(), "HighRouteApp");
        page.setWebViewClient(new Client());
        page.setWebChromeClient(new Chrome());
        FrameLayout frame = new FrameLayout(this);
        frame.addView(page);
        // The map goes up to every edge, and the page itself keeps its buttons clear of the camera, see room().
        // Anything else stays clear of the bars, the camera and the keyboard
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams w = getWindow().getAttributes();
            w.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(w);
        }
        frame.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                boolean whole = full || under;
                v.setPadding(whole ? 0 : i.left, whole ? 0 : i.top, whole ? 0 : i.right, i.bottom);
                if (whole) room(i.top, i.left, i.right); else room(0, 0, 0);
                return WindowInsets.CONSUMED;
            }
            boolean camera = Build.VERSION.SDK_INT >= 28 && in.getDisplayCutout() != null;
            int above = Math.max(camera ? in.getDisplayCutout().getSafeInsetTop() : 0, in.getSystemWindowInsetTop());
            int before = Math.max(camera ? in.getDisplayCutout().getSafeInsetLeft() : 0, in.getSystemWindowInsetLeft());
            int after = Math.max(camera ? in.getDisplayCutout().getSafeInsetRight() : 0, in.getSystemWindowInsetRight());
            boolean whole = full || under;
            v.setPadding(whole ? 0 : before, whole ? 0 : above, whole ? 0 : after, in.getSystemWindowInsetBottom());
            if (whole) room(above, before, after); else room(0, 0, 0);
            return in.consumeSystemWindowInsets();
        });
        setContentView(frame);
        setBars();
        String to = to(getIntent());
        if (state == null || page.restoreState(state) == null) page.loadUrl(HOME + (to == null ? "" : "#" + to));
    }

    /** A tapped widget opens its spot's full forecast, or the map of the widget. The page has an address for each */
    static String to(Intent i) {
        Uri to = i == null ? null : i.getData();
        if (to == null || !"highroute".equals(to.getScheme()) || !to.isHierarchical()) return null;
        String place = "-?\\d{1,2}\\.\\d{1,4},-?\\d{1,3}\\.\\d{1,4}", spot = to.getQueryParameter("spot"), map = to.getQueryParameter("map");
        return spot != null && spot.matches(place) ? "spot=" + spot : map != null && map.matches(place + ",\\d{1,2},(radar|rain|temp)") ? "map=" + map : null;
    }
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String to = to(i);
        if (to == null) return;
        if (failed || page.getUrl() == null || !page.getUrl().startsWith(HOME)) { page.loadUrl(HOME + "#" + to); return; }
        String call = to.startsWith("map=") ? "openMap" : "openSpot", with = to.substring(to.indexOf('=') + 1).replaceAll("([a-z]+)$", "'$1'");
        page.evaluateJavascript("globalThis." + call + "?" + call + "(" + with + "):location.hash='" + to + "'", null);
    }

    /** Tells the page how far its buttons have to stay from the edges. */
    void room(int above, int before, int after) {
        float d = getResources().getDisplayMetrics().density;
        int t = (int) Math.ceil(above / d), l = (int) Math.ceil(before / d), r = (int) Math.ceil(after / d);
        if (t == top && l == left && r == right) return;
        top = t; left = l; right = r;
        page.evaluateJavascript("globalThis.cameraRoom?.(" + t + "," + l + "," + r + ")", null);
    }

    /** The status bar lies over the map, in full screen it is hidden. The navigation bar is hidden in both, and a swipe from the edge shows it for a moment. */
    void setBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (full) bars.hide(WindowInsets.Type.statusBars()); else bars.show(WindowInsets.Type.statusBars());
            if (full || under) bars.hide(WindowInsets.Type.navigationBars()); else bars.show(WindowInsets.Type.navigationBars());
        } else getWindow().getDecorView().setSystemUiVisibility((full || under ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION : 0) | (full ? View.SYSTEM_UI_FLAG_FULLSCREEN : 0) | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        getWindow().getDecorView().requestApplyInsets();
    }

    /** They can come back with the keyboard or another window */
    @Override public void onWindowFocusChanged(boolean here) { super.onWindowFocusChanged(here); if (here && (full || under)) setBars(); }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        page.saveState(state);
    }

    @Override protected void onPause() { super.onPause(); page.onPause(); }
    @Override protected void onResume() { super.onResume(); page.onResume(); keep.resume(); widgets(); }

    /** Widgets at the reader's location learn where that is while the app is open; all are brought up to date */
    void widgets() {
        WidgetData d = new WidgetData(this);
        if (WidgetData.all(this).length == 0) return;
        Runnable then = () -> WidgetData.WORK.execute(() -> { d.schedule(); d.soon(); });
        if (d.follows()) d.locate(then); else then.run();
    }
    @Override protected void onDestroy() { super.onDestroy(); page.destroy(); }

    /** Back closes an open window of the page first, then leaves full screen, then goes back in it, then leaves the app. */
    @Override public void onBackPressed() {
        page.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop();d?.close();if(!d&&document.body.classList.contains('bare')){document.getElementById('bare').click();return true}return !!d})()", closed -> {
            if ("true".equals(closed)) return;
            if (page.canGoBack()) page.goBack(); else moveTaskToBack(true);
        });
    }

    class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return keep.answer(request.getUrl(), request.getMethod()); }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri to = request.getUrl();
            if (ours(to)) return false;
            String scheme = to.getScheme();
            if ("https".equals(scheme) || "http".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, to)); }
                catch (RuntimeException none) { say("No app can open that link."); }
            }
            return true;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            failed = true; full = under = false; setBars();
            view.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='margin:0;height:100vh;display:grid;place-content:center;"
                + "gap:20px;background:#07130f;color:#ecfaf3;font:17px/1.5 sans-serif;text-align:center'><div>High Route could not load.<br>Check your connection.</div>"
                + "<a style='color:#04130c;background:#3fdc97;padding:12px;border-radius:12px;text-decoration:none;font-weight:bold' href='" + HOME + "'>Try again</a>", "text/html", "utf-8", null);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (url == null || !url.startsWith(HOME)) return;
            if (failed) { failed = false; view.clearHistory(); }
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }

    class Chrome extends WebChromeClient {
        /** The button that shows where you are. Android asks the first time */
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback answer) {
            if (!HOME.equals(origin.endsWith("/") ? origin : origin + "/")) { answer.invoke(origin, false, false); return; }
            if (may(Manifest.permission.ACCESS_COARSE_LOCATION)) { answer.invoke(origin, true, false); return; }
            if (asking != null) asking.invoke(origin, false, false);
            asking = answer;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, PLACE);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result, FileChooserParams params) {
            if (choosing != null) choosing.onReceiveValue(null);
            choosing = result;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try { startActivityForResult(pick, OPEN); }
            catch (RuntimeException none) { choosing = null; say("No app can open files."); return false; }
            return true;
        }
    }

    /** What the page can ask of the app. Only the page itself is ever shown here, see ours(). */
    class Bridge {
        /** Of the app itself, so that the page can say when there is a newer one */
        @JavascriptInterface public int version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (PackageManager.NameNotFoundException never) { return 0; }
        }
        /** The files to keep for offline use, see Keep. False when it cannot be done */
        @JavascriptInterface public boolean keep(String plan) {
            try { keep.plan(plan); return true; } catch (JSONException | IOException e) { return false; }
        }
        @JavascriptInterface public String kept() {
            keep.resume();
            try { return keep.state().toString(); } catch (JSONException e) { return "{}"; }
        }
        /** Downloads parts of the base map, or deletes them; only when the reader asks */
        @JavascriptInterface public boolean keepMap(String sets) {
            runOnUiThread(Main.this::askNotes);
            try { keep.map(sets); return true; } catch (JSONException | IOException e) { return false; }
        }
        @JavascriptInterface public void dropMap(String start) { keep.unmap(start); }
        /** Without the phone's bars. Versions that have top() leave the room for the camera to it */
        @JavascriptInterface public void full(boolean on) { runOnUiThread(() -> { if (on != full) { full = on; setBars(); } }); }
        /** Versions that have this show the status bar over the map, once the page says that it keeps its buttons clear of it */
        @JavascriptInterface public void under() { runOnUiThread(() -> { if (!under) { under = true; setBars(); } }); }
        @JavascriptInterface public int top() { return top; }
        @JavascriptInterface public int left() { return left; }
        @JavascriptInterface public int right() { return right; }
        /** Downloads now, whatever the connection */
        @JavascriptInterface public void keepNow() { runOnUiThread(Main.this::askNotes); keep.begin(true); }
        /** Opens the share menu with an exported route */
        @JavascriptInterface public boolean share(String name, String text) {
            Uri at;
            try { at = Share.put(Main.this, name, text); } catch (IOException e) { return false; }
            Intent send = new Intent(Intent.ACTION_SEND).setType(Share.TYPE).putExtra(Intent.EXTRA_STREAM, at).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(null, at));
            runOnUiThread(() -> { try { startActivity(Intent.createChooser(send, null)); } catch (RuntimeException none) { say("No app can take the file."); } });
            return true;
        }
        /** For the widgets: the units, the routes' starts and the spots looked at last, see WidgetData */
        @JavascriptInterface public void widgets(String page) {
            if (page == null || page.length() > 60_000) return;
            WidgetData d = new WidgetData(Main.this);
            try { new JSONObject(page); } catch (JSONException e) { return; }
            if (page.equals(d.kept.getString("page", ""))) return;
            d.kept.edit().putString("page", page).apply();
            WidgetData.WORK.execute(() -> { Widget.draw(d.app); d.soon(); });
        }
        /** Asks the launcher to add a widget for a spot. False when it cannot */
        @JavascriptInterface public boolean addWidget(double lat, double lon, String name) { return add(Widget.class, lat, lon, name); }
        /** The same for a map. Versions that have this have the map widget */
        @JavascriptInterface public boolean addMap(double lat, double lon, String name) { return add(WidgetMap.class, lat, lon, name); }
        private boolean add(Class<?> kind, double lat, double lon, String name) {
            AppWidgetManager m = getSystemService(AppWidgetManager.class);
            if (!m.isRequestPinAppWidgetSupported() || !(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) return false;
            String choice;
            try { choice = new JSONObject().put("kind", "spot").put("name", name).put("lat", lat).put("lon", lon).toString(); } catch (JSONException e) { return false; }
            new WidgetData(Main.this).kept.edit().putString("wanted", choice).putLong("wantedAt", System.currentTimeMillis()).apply();   // in case the launcher opens the setup itself
            Intent then = new Intent(Widget.PINNED, null, Main.this, kind).putExtra("choice", choice);
            PendingIntent done = PendingIntent.getBroadcast(Main.this, 0, then, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));   // the launcher adds the widget's number
            return m.requestPinAppWidget(new ComponentName(Main.this, kind), null, done);
        }
        /** Ends a download, and leaves what was there before. Versions that have this go on with the screen off */
        @JavascriptInterface public void stopMap(String start) { keep.unask(start); }
    }

    boolean may(String what) { return checkSelfPermission(what) == PackageManager.PERMISSION_GRANTED; }

    @Override public void onRequestPermissionsResult(int what, String[] names, int[] results) {
        super.onRequestPermissionsResult(what, names, results);
        if (what != PLACE || asking == null) return;
        asking.invoke(HOME, may(Manifest.permission.ACCESS_COARSE_LOCATION), false);
        asking = null;
    }

    /** Asked once, with the first large download: its progress shows as a notification. It downloads without that too */
    void askNotes() {
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED || getPreferences(MODE_PRIVATE).getBoolean("notes", false)) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean("notes", true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 0);
    }

    @Override protected void onActivityResult(int what, int result, Intent data) {
        Uri at = result == RESULT_OK && data != null ? data.getData() : null;
        if (what != OPEN || choosing == null) return;
        choosing.onReceiveValue(at == null ? null : new Uri[]{at});
        choosing = null;
    }

    void say(String text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }
}
