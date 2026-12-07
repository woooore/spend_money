package com.woooore.spendmoney;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public class MalkokWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_malkok);

            // 1) 로고 클릭: 말콕 메인 열기
            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openPi = PendingIntent.getActivity(context, 1001, openIntent, flags);
            views.setOnClickPendingIntent(R.id.widgetLogo, openPi);

            // 2) 🎤 음성 기록: 투명 미니 오버레이로 즉시 음성인식 → 자동 저장 후 홈 복귀
            Intent voiceIntent = new Intent(context, WidgetVoiceActivity.class);
            voiceIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
            PendingIntent voicePi = PendingIntent.getActivity(context, 1002, voiceIntent, flags);
            views.setOnClickPendingIntent(R.id.widgetBtnVoice, voicePi);

            // 3) + 직접입력: 말콕 열면서 바로 내역 입력 모달 오픈
            Intent manualIntent = new Intent(context, MainActivity.class);
            manualIntent.setAction("com.woooore.spendmoney.WIDGET_MANUAL");
            manualIntent.putExtra("widget_action", "manual");
            manualIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent manualPi = PendingIntent.getActivity(context, 1003, manualIntent, flags);
            views.setOnClickPendingIntent(R.id.widgetBtnManual, manualPi);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }
}
