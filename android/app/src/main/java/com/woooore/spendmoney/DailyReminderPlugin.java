package com.woooore.spendmoney;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "DailyReminder",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class DailyReminderPlugin extends Plugin {
    private List<String> pendingTimes = new ArrayList<>();

    @PluginMethod
    public void schedule(PluginCall call) {
        List<String> list = new ArrayList<>();
        JSArray arr = call.getArray("times");
        if (arr != null && arr.length() > 0) {
            for (int i = 0; i < arr.length(); i++) {
                String t = arr.optString(i, "").trim();
                if (t.contains(":")) list.add(t);
            }
        }
        if (list.isEmpty()) {
            int h = Math.max(0, Math.min(23, call.getInt("hour", 21)));
            int m = Math.max(0, Math.min(59, call.getInt("minute", 0)));
            list.add(String.format("%02d:%02d", h, m));
        }
        pendingTimes = list;

        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotifPerm");
            return;
        }
        applySchedule(call, pendingTimes);
    }

    @PermissionCallback
    private void onNotifPerm(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            applySchedule(call, pendingTimes);
        } else {
            call.reject("알림 권한이 허용되지 않았어요");
        }
    }

    private void applySchedule(PluginCall call, List<String> times) {
        Context ctx = getContext();
        SharedPreferences sp = ctx.getSharedPreferences(DailyReminderReceiver.PREF_NAME, Context.MODE_PRIVATE);
        JSONArray json = new JSONArray(times);
        sp.edit()
            .putBoolean(DailyReminderReceiver.KEY_ENABLED, true)
            .putString(DailyReminderReceiver.KEY_TIMES, json.toString())
            .apply();
        DailyReminderReceiver.scheduleAll(ctx, times);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", times.size());
        call.resolve(ret);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences sp = ctx.getSharedPreferences(DailyReminderReceiver.PREF_NAME, Context.MODE_PRIVATE);
        sp.edit().putBoolean(DailyReminderReceiver.KEY_ENABLED, false).apply();
        DailyReminderReceiver.cancel(ctx);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testNow(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onTestPerm");
            return;
        }
        DailyReminderReceiver.showNotification(getContext());
        call.resolve();
    }

    @PermissionCallback
    private void onTestPerm(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            DailyReminderReceiver.showNotification(getContext());
            call.resolve();
        } else {
            call.reject("알림 권한이 필요해요");
        }
    }

    @PluginMethod
    public void scheduleRecurring(PluginCall call) {
        JSArray arr = call.getArray("items");
        String jsonStr = arr != null ? arr.toString() : "[]";
        Context ctx = getContext();
        SharedPreferences sp = ctx.getSharedPreferences(DailyReminderReceiver.PREF_NAME, Context.MODE_PRIVATE);
        sp.edit().putString(DailyReminderReceiver.KEY_RECURRING, jsonStr).apply();
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        DailyReminderReceiver.scheduleAllRecurring(ctx, jsonStr);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", arr != null ? arr.length() : 0);
        call.resolve(ret);
    }
}
