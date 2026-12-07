package com.woooore.spendmoney;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {
    private static final String PREFS = "malkok_widget_prefs";
    private static final String KEY_VOICES = "pending_voices";
    private static final String KEY_ACTION = "pending_action";
    private static WidgetBridgePlugin instance;

    @Override
    public void load() {
        super.load();
        instance = this;
    }

    public static synchronized void enqueueVoice(Context ctx, String text, long recordedAt) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(sp.getString(KEY_VOICES, "[]"));
            JSONObject item = new JSONObject();
            item.put("text", text);
            item.put("recordedAt", recordedAt);
            arr.put(item);
            sp.edit().putString(KEY_VOICES, arr.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static synchronized void setPendingAction(Context ctx, String action) {
        if (action == null || action.isEmpty()) return;
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_ACTION, action).apply();
    }

    public static boolean dispatchLiveVoiceIfReady(String text, long recordedAt) {
        WidgetBridgePlugin p = instance;
        if (p == null) return false;
        try {
            JSObject ev = new JSObject();
            ev.put("text", text);
            ev.put("recordedAt", recordedAt);
            p.notifyListeners("widgetVoice", ev);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static void dispatchLiveAction(Context ctx, String action) {
        if (action == null || action.isEmpty()) return;
        WidgetBridgePlugin p = instance;
        if (p != null) {
            try {
                JSObject ev = new JSObject();
                ev.put("action", action);
                p.notifyListeners("widgetAction", ev);
                return;
            } catch (Exception ignored) {}
        }
        setPendingAction(ctx, action);
    }

    @PluginMethod
    public void consumePending(PluginCall call) {
        try {
            SharedPreferences sp = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = sp.getString(KEY_VOICES, "[]");
            String action = sp.getString(KEY_ACTION, "");
            sp.edit().remove(KEY_VOICES).remove(KEY_ACTION).apply();

            JSArray voices = new JSArray(raw);
            JSObject ret = new JSObject();
            ret.put("action", action);
            ret.put("voices", voices);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("action", "");
            ret.put("voices", new JSArray());
            call.resolve(ret);
        }
    }
}
