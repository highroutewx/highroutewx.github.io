package io.github.highroutewx.highroute;

import android.Manifest;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Asks which spot a widget follows, when it is added and later from the widget's own menu */
public class WidgetSetup extends Activity {
    static final int HOURS = 10_000, DAYS = 10_001, LAYER = 10_010, AREA = 10_020, EVERY = 10_030, WIFI = 10_040;   // apart from the places' numbers, as Android keeps the choices by number when the phone is turned
    static final String[] LAYERS = {"radar", "rain", "temp"};
    static final int[] KM = {120, 300, 800}, MINUTES = {30, 60, 180};
    int widget;
    WidgetData data;
    LinearLayout box;
    final List<JSONObject> places = new ArrayList<>();
    JSONObject chosen;   // waiting for Android to ask about the location

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        widget = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget));
        if (widget == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        data = new WidgetData(this);
        ScrollView all = new ScrollView(this);
        LinearLayout whole = new LinearLayout(this);   // the places scroll, Save stays at the bottom
        whole.setOrientation(LinearLayout.VERTICAL);
        whole.setFitsSystemWindows(true);
        whole.addView(all, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        box.setPadding(pad, dp(6), pad, pad);
        all.addView(box);
        setContentView(whole);

        JSONObject was = data.choice(widget);
        try { if (was.length() == 0 && System.currentTimeMillis() - data.kept.getLong("wantedAt", 0) < 10 * WidgetData.MINUTE) was = new JSONObject(data.kept.getString("wanted", "{}")); } catch (JSONException none) { }
        boolean map = false; for (int w : WidgetData.maps(this)) map |= w == widget;
        RadioGroup when = null, layer = null, area = null, every = null; CheckBox wifi = null;
        if (map) {
            layer = group("Map", false); radio(layer, LAYER, "Radar"); radio(layer, LAYER + 1, "Rain and snow, next 24 hours"); radio(layer, LAYER + 2, "Temperature");
            layer.check(LAYER + java.util.Arrays.asList(LAYERS).indexOf(WidgetMap.layer(was)));
            area = group("Area", true); radio(area, AREA, "Near"); radio(area, AREA + 1, "Region"); radio(area, AREA + 2, "Wide");
            area.check(AREA + (WidgetMap.km(was) == 120 ? 0 : WidgetMap.km(was) == 300 ? 1 : 2));
            every = group("New map every", true); radio(every, EVERY, "30 min"); radio(every, EVERY + 1, "hour"); radio(every, EVERY + 2, "3 hours");
            every.check(EVERY + (WidgetMap.every(was) == 30 ? 0 : WidgetMap.every(was) == 60 ? 1 : 2));
            wifi = new CheckBox(this); wifi.setId(WIFI); wifi.setText("Only on Wi\u2011Fi"); wifi.setMinHeight(dp(48)); wifi.setChecked(was.optBoolean("wifi")); box.addView(wifi);
        } else {
            when = group("Where there is room", true); radio(when, HOURS, "Next 24 hours"); radio(when, DAYS, "Next 5 days");
            when.check(was.optBoolean("days") ? DAYS : HOURS);
        }
        RadioGroup where = group("Place", false), days = when, layers = layer, areas = area, times = every; CheckBox free = wifi;
        try { offer(where, new JSONObject().put("kind", "here"), "My location (updated when you open the app)", was); } catch (JSONException never) { }
        JSONArray spots = list("spots"), routes = list("routes");
        boolean there = false;
        for (int i = 0; i < spots.length(); i++) there |= offer(where, spots.optJSONObject(i), "spot", spots.optJSONObject(i).optString("name"), was);
        for (int i = 0; i < routes.length(); i++) there |= offer(where, routes.optJSONObject(i), "route", "Route: " + routes.optJSONObject(i).optString("name"), was);
        if (!there && !was.optString("kind").isEmpty() && !was.optString("kind").equals("here")) offer(where, was, was.optString("name"), was);   // chosen earlier, and no longer in the lists
        if (where.getCheckedRadioButtonId() < 0) where.check(places.size() > 1 ? 1 : 0);
        text("For another place, open its forecast in High Route: press and hold on the map, then tap the name of the place.", 14);

        LinearLayout below = new LinearLayout(this);
        below.setPadding(pad, dp(6), pad, dp(10));
        whole.addView(below);
        Button save = new Button(this);
        save.setText("Save"); save.setAllCaps(false);
        save.setOnClickListener(v -> {
            try { chosen = new JSONObject(places.get(where.getCheckedRadioButtonId()).toString());
                if (days != null) chosen.put("days", days.getCheckedRadioButtonId() == DAYS);
                else chosen.put("layer", LAYERS[layers.getCheckedRadioButtonId() - LAYER]).put("km", KM[areas.getCheckedRadioButtonId() - AREA]).put("every", MINUTES[times.getCheckedRadioButtonId() - EVERY]).put("wifi", free.isChecked()); } catch (JSONException never) { return; }
            if (chosen.optString("kind").equals("here") && !data.mayLocate()) requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION}, 1); else done();
        });
        below.addView(save, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
    }

    @Override public void onRequestPermissionsResult(int what, String[] names, int[] results) {
        super.onRequestPermissionsResult(what, names, results);
        if (data.mayLocate()) done(); else Toast.makeText(this, "Without your location, choose another place.", Toast.LENGTH_LONG).show();
    }

    void done() {
        if (chosen == null) return;
        data.choose(widget, chosen);
        WidgetData d = data;
        Runnable then = () -> WidgetData.WORK.execute(() -> { d.schedule(); Widget.draw(d.app); d.soon(); });
        if (chosen.optString("kind").equals("here")) d.locate(then); else then.run();
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget));
        finish();
    }

    JSONArray list(String name) {   // only what has a place
        JSONArray a = data.page().optJSONArray(name), out = new JSONArray();
        for (int i = 0; a != null && i < a.length(); i++) if (WidgetData.place(a.optJSONObject(i)) != null) out.put(a.optJSONObject(i));
        return out;
    }
    boolean offer(RadioGroup g, JSONObject place, String kind, String label, JSONObject was) {
        try { return offer(g, new JSONObject(place.toString()).put("kind", kind), label, was); } catch (JSONException never) { return false; }
    }
    /** Adds a choice, and says whether it is the one of before */
    boolean offer(RadioGroup g, JSONObject o, String label, JSONObject was) {
        String kind = o.optString("kind");
        boolean same = kind.equals(was.optString("kind")) && (kind.equals("here") || (kind.equals("route") ? o.optString("id").equals(was.optString("id"))
            : Math.abs(o.optDouble("lat") - was.optDouble("lat")) < 5e-4 && Math.abs(o.optDouble("lon") - was.optDouble("lon")) < 5e-4));
        places.add(o);
        radio(g, places.size() - 1, label);
        if (same) g.check(places.size() - 1);
        return same;
    }

    int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    void text(String s, int size) { TextView t = new TextView(this); t.setText(s); t.setTextSize(size); t.setPadding(0, dp(10), 0, dp(4)); box.addView(t); }
    RadioGroup group(String name, boolean across) {
        text(name, 14);
        RadioGroup g = new RadioGroup(this);
        g.setOrientation(across ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        box.addView(g);
        return g;
    }
    void radio(RadioGroup g, int id, String label) { RadioButton b = new RadioButton(this); b.setId(id); b.setText(label); b.setMinHeight(dp(48)); b.setPadding(0, 0, dp(16), 0); g.addView(b); }
}
