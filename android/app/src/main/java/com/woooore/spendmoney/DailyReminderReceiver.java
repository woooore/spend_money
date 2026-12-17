package com.woooore.spendmoney;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

/**
 * 매일 지정한 여러 시간(최대 5개)에 "오늘 가계부 작성하셨나요?" 푸시 알림을 띄우는 리시버.
 */
public class DailyReminderReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "daily_ledger_reminder";
    public static final String PREF_NAME = "how_spend_money_reminder";
    public static final String KEY_ENABLED = "enabled";
    public static final String KEY_TIMES = "times_json";
    public static final String KEY_RECURRING = "recurring_json";
    private static final int LEGACY_REQ_CODE = 9021;
    private static final int REQ_BASE = 9100;
    private static final int REQ_REC_BASE = 9200;
    private static final int MAX_SLOTS = 10;
    private static final int MAX_REC_SLOTS = 30;

    @Override
    public void onReceive(Context context, Intent intent) {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        boolean enabled = sp.getBoolean(KEY_ENABLED, false);

        if (Intent.ACTION_BOOT_COMPLETED.equals(intent != null ? intent.getAction() : null)) {
            if (enabled) scheduleAll(context, loadTimes(sp));
            scheduleAllRecurring(context, sp.getString(KEY_RECURRING, "[]"));
            return;
        }
        String kind = intent != null ? intent.getStringExtra("kind") : null;
        if ("recurring".equals(kind)) {
            int rSlot = intent.getIntExtra("slot", 0);
            int day = intent.getIntExtra("day", 1);
            String title = intent.getStringExtra("title");
            String body = intent.getStringExtra("body");
            showCustomNotification(context, title != null ? title : "🔁 고정비 지출 자동 기록", body != null ? body : "고정비가 오늘 기록됐어요.", REQ_REC_BASE + rSlot);
            scheduleRecurringSlot(context, rSlot, day, title, body, true);
            return;
        }
        if (!enabled) return;

        showNotification(context);
        int slot = intent != null ? intent.getIntExtra("slot", 0) : 0;
        int hour = intent != null ? intent.getIntExtra("hour", 21) : 21;
        int minute = intent != null ? intent.getIntExtra("minute", 0) : 0;
        // 내일 같은 시간으로 자동 재예약
        scheduleSlot(context, slot, hour, minute);
    }

    public static List<String> loadTimes(SharedPreferences sp) {
        List<String> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(sp.getString(KEY_TIMES, "[\"21:00\"]"));
            for (int i = 0; i < arr.length(); i++) {
                String s = arr.optString(i, "").trim();
                if (s.contains(":")) out.add(s);
            }
        } catch (Exception ignored) {}
        if (out.isEmpty()) out.add("21:00");
        return out;
    }

    public static void showNotification(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "매일 가계부 작성 알림",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            ch.setDescription("매일 가계부 작성을 알려드립니다.");
            nm.createNotificationChannel(ch);
        }

        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            context, LEGACY_REQ_CODE + 1, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("말콕 · 오늘 가계부 작성하셨나요?")
            .setContentText("오늘 쓴 지출을 음성으로 3초 만에 기록해 보세요!")
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);

        nm.notify(LEGACY_REQ_CODE, b.build());
    }

    public static void showCustomNotification(Context context, String title, String body, int notifId) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "매일 가계부 및 고정비 알림", NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(ch);
        }
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(context, notifId, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        nm.notify(notifId, b.build());
    }

    public static void scheduleAllRecurring(Context context, String jsonStr) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        for (int s = 0; s < MAX_REC_SLOTS; s++) {
            Intent i = new Intent(context, DailyReminderReceiver.class);
            am.cancel(PendingIntent.getBroadcast(context, REQ_REC_BASE + s, i, flags));
        }
        try {
            JSONArray arr = new JSONArray(jsonStr != null ? jsonStr : "[]");
            for (int i = 0; i < Math.min(arr.length(), MAX_REC_SLOTS); i++) {
                org.json.JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                int day = Math.max(1, Math.min(31, o.optInt("day", 1)));
                String title = o.optString("title", "🔁 고정비 지출 자동 기록");
                String body = o.optString("body", "고정비가 오늘 자동으로 기록됐어요.");
                scheduleRecurringSlot(context, i, day, title, body, false);
            }
        } catch (Exception ignored) {}
    }

    public static void scheduleRecurringSlot(Context context, int slot, int day, String title, String body, boolean nextMonth) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar cal = Calendar.getInstance();
        if (nextMonth) cal.add(Calendar.MONTH, 1);
        int maxD = cal.getActualMaximum(Calendar.DAY_OF_MONTH);
        cal.set(Calendar.DAY_OF_MONTH, Math.min(day, maxD));
        cal.set(Calendar.HOUR_OF_DAY, 9);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (!nextMonth && cal.getTimeInMillis() <= System.currentTimeMillis() + 5000L) {
            cal.add(Calendar.MONTH, 1);
            int nextMax = cal.getActualMaximum(Calendar.DAY_OF_MONTH);
            cal.set(Calendar.DAY_OF_MONTH, Math.min(day, nextMax));
        }
        Intent i = new Intent(context, DailyReminderReceiver.class);
        i.putExtra("kind", "recurring");
        i.putExtra("slot", slot);
        i.putExtra("day", day);
        i.putExtra("title", title);
        i.putExtra("body", body);
        PendingIntent pi = PendingIntent.getBroadcast(context, REQ_REC_BASE + slot, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
        }
    }

    public static void scheduleAll(Context context, List<String> times) {
        cancel(context);
        if (times == null) return;
        int idx = 0;
        for (String t : times) {
            if (idx >= MAX_SLOTS) break;
            String[] parts = t.split(":");
            if (parts.length < 2) continue;
            try {
                int h = Math.max(0, Math.min(23, Integer.parseInt(parts[0].trim())));
                int m = Math.max(0, Math.min(59, Integer.parseInt(parts[1].trim())));
                scheduleSlot(context, idx, h, m);
                idx++;
            } catch (Exception ignored) {}
        }
    }

    public static void scheduleSlot(Context context, int slot, int hour, int minute) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis() + 5000L) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }

        Intent i = new Intent(context, DailyReminderReceiver.class);
        i.putExtra("slot", slot);
        i.putExtra("hour", hour);
        i.putExtra("minute", minute);
        PendingIntent pi = PendingIntent.getBroadcast(
            context, REQ_BASE + slot, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        am.cancel(pi);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
        }
    }

    public static void cancel(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent legacy = new Intent(context, DailyReminderReceiver.class);
        am.cancel(PendingIntent.getBroadcast(context, LEGACY_REQ_CODE, legacy, flags));
        for (int s = 0; s < MAX_SLOTS; s++) {
            Intent i = new Intent(context, DailyReminderReceiver.class);
            am.cancel(PendingIntent.getBroadcast(context, REQ_BASE + s, i, flags));
        }
    }
}
