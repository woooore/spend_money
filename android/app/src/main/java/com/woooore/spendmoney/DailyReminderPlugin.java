package com.woooore.spendmoney;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "DailyReminder",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class DailyReminderPlugin extends Plugin {
    private int pendingHour = 21;
    private int pendingMinute = 0;

    @PluginMethod
    public void schedule(PluginCall call) {
        int hour = call.getInt("hour", 21);
        int minute = call.getInt("minute", 0);
        pendingHour = Math.max(0, Math.min(23, hour));
        pendingMinute = Math.max(0, Math.min(59, minute));

        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotifPerm");
            return;
        }
        applySchedule(call, pendingHour, pendingMinute);
    }

    @PermissionCallback
    private void onNotifPerm(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            applySchedule(call, pendingHour, pendingMinute);
        } else {
            call.reject("알림 권한이 허용되지 않았어요");
        }
    }

    private void applySchedule(PluginCall call, int hour, int minute) {
        Context ctx = getContext();
        SharedPreferences sp = ctx.getSharedPreferences(DailyReminderReceiver.PREF_NAME, Context.MODE_PRIVATE);
        sp.edit()
            .putBoolean(DailyReminderReceiver.KEY_ENABLED, true)
            .putInt(DailyReminderReceiver.KEY_HOUR, hour)
            .putInt(DailyReminderReceiver.KEY_MINUTE, minute)
            .apply();
        DailyReminderReceiver.scheduleNext(ctx, hour, minute);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("hour", hour);
        ret.put("minute", minute);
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
}
