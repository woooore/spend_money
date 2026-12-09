package com.woooore.spendmoney;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 안드로이드 결제 푸시 알림 / 문자(SMS) 자동 감지 서비스.
 * 앱이 꺼져 있어도 SharedPreferences 큐에 안전하게 저장하고,
 * 앱이 열려 있으면 PaymentAutoPlugin을 통해 즉시 JS로 전달합니다.
 */
public class PaymentNotificationService extends NotificationListenerService {
    public static final String PREF_NAME = "how_spend_money_pay_auto";
    public static final String KEY_QUEUE = "pending_notifications";

    private static final Set<String> PAYMENT_PACKAGES = new HashSet<>(Arrays.asList(
        // 국내 주요 카드사·페이·은행·문자 앱
        "kr.co.samsungcard.mpocket", "com.shcard.smartpay", "com.hyundaicard.appcard",
        "com.kbcard.cxh.appcard", "com.lcacApp", "com.wooricard.smartapp",
        "com.hanaskcard.paycla", "nh.smart.nhallonepay", "kvp.jjy.MispAndroid320",
        "viva.republica.toss", "com.kakaopay.app", "com.nhn.android.search",
        "com.samsung.android.spay", "com.kakaobank.channel", "com.shinhan.sbanking",
        "com.kbstar.kbbank", "com.wooribank.smart.npib", "com.kebhana.hanapush",
        "com.kbankwith.smartbank", "nh.smart.banking", "com.ibk.android.ionebank",
        "com.samsung.android.messaging", "com.google.android.apps.messaging"
    ));

    private static final Pattern PAY_KEYWORD = Pattern.compile("(승인|결제|출금|입금|이체|송금|받았|일시불|할부|체크카드|신용카드|취소)");
    private static final Pattern WON_PATTERN = Pattern.compile("[0-9,]+\\s*원");

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;

        Notification notif = sbn.getNotification();
        if (notif == null || notif.extras == null) return;
        Bundle extras = notif.extras;

        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (textCs == null) textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String body = textCs != null ? textCs.toString().trim() : "";
        String combined = (title + " " + body).trim();
        if (combined.isEmpty()) return;

        // 금액('원')과 결제 관련 키워드가 모두 포함된 알림만 필터링
        boolean looksLikePayment = WON_PATTERN.matcher(combined).find() && PAY_KEYWORD.matcher(combined).find();
        if (!looksLikePayment) return;
        // 알려진 결제/문자 앱이거나 제목/본문에 '카드/페이/은행/승인/입금/출금/이체'가 명시된 경우만 허용
        if (!PAYMENT_PACKAGES.contains(pkg) && !combined.matches(".*(카드|페이|은행|뱅크|승인|결제|입금|출금|이체|송금).*")) return;

        try {
            JSONObject item = new JSONObject();
            item.put("id", pkg + "_" + sbn.getPostTime() + "_" + combined.hashCode());
            item.put("pkg", pkg);
            item.put("title", title);
            item.put("body", body);
            item.put("timestamp", sbn.getPostTime());

            if (!PaymentAutoPlugin.emitIfActive(item)) {
                enqueue(item);
            }
        } catch (Exception ignored) {}
    }

    private synchronized void enqueue(JSONObject item) {
        try {
            SharedPreferences sp = getSharedPreferences(PREF_NAME, MODE_PRIVATE);
            JSONArray arr = new JSONArray(sp.getString(KEY_QUEUE, "[]"));
            // 중복 방지 (동일 id)
            String id = item.optString("id");
            for (int i = 0; i < arr.length(); i++) {
                if (id.equals(arr.getJSONObject(i).optString("id"))) return;
            }
            // 최대 100건 유지
            if (arr.length() >= 100) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - 99; i < arr.length(); i++) trimmed.put(arr.get(i));
                arr = trimmed;
            }
            arr.put(item);
            sp.edit().putString(KEY_QUEUE, arr.toString()).apply();
        } catch (Exception ignored) {}
    }
}
