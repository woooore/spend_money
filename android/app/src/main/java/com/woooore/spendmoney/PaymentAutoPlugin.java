package com.woooore.spendmoney;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.text.TextUtils;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "PaymentAuto")
public class PaymentAutoPlugin extends Plugin {
    private static volatile PaymentAutoPlugin activeInstance;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) activeInstance = null;
        super.handleOnDestroy();
    }

    public static boolean emitIfActive(JSONObject item) {
        PaymentAutoPlugin inst = activeInstance;
        if (inst == null) return false;
        try {
            JSObject data = JSObject.fromJSONObject(item);
            inst.notifyListeners("paymentNotification", data, true);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isListenerEnabled(Context ctx) {
        String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
        if (TextUtils.isEmpty(flat)) return false;
        ComponentName cn = new ComponentName(ctx, PaymentNotificationService.class);
        return flat.contains(cn.flattenToString()) || flat.contains(ctx.getPackageName());
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", isListenerEnabled(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("알림 접근 설정을 열 수 없어요: " + e.getMessage());
        }
    }

    @PluginMethod
    public void drainPending(PluginCall call) {
        try {
            SharedPreferences sp = getContext().getSharedPreferences(PaymentNotificationService.PREF_NAME, Context.MODE_PRIVATE);
            String raw = sp.getString(PaymentNotificationService.KEY_QUEUE, "[]");
            sp.edit().putString(PaymentNotificationService.KEY_QUEUE, "[]").apply();
            JSONArray arr = new JSONArray(raw);
            JSArray out = new JSArray();
            for (int i = 0; i < arr.length(); i++) {
                out.put(JSObject.fromJSONObject(arr.getJSONObject(i)));
            }
            JSObject ret = new JSObject();
            ret.put("items", out);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("대기 알림 로드 실패: " + e.getMessage());
        }
    }
}
