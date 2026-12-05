package com.woooore.spendmoney;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 안드로이드 지문/얼굴 생체인증 플러그인 (BiometricPrompt).
 * 생체인증 3회 실패 또는 취소/PIN 버튼 선택 시 자동으로 PIN 입력 화면으로 전환할 수 있도록 결과를 반환합니다.
 */
@CapacitorPlugin(name = "BiometricLock")
public class BiometricLockPlugin extends Plugin {
    private static final int MAX_FAILS = 3;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BiometricManager bm = BiometricManager.from(getContext());
        int can = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK);
        JSObject ret = new JSObject();
        ret.put("available", can == BiometricManager.BIOMETRIC_SUCCESS);
        ret.put("code", can);
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        FragmentActivity activity = getActivity();
        if (activity == null) {
            call.reject("액티비티를 찾을 수 없어요");
            return;
        }
        String title = call.getString("title", "말콕 잠금 해제");
        String subtitle = call.getString("subtitle", "등록된 지문 또는 얼굴로 인증해 주세요");
        String negative = call.getString("negativeText", "PIN 번호로 입력");
        int maxFails = Math.max(1, call.getInt("maxFails", MAX_FAILS));

        activity.runOnUiThread(() -> {
            Executor executor = ContextCompat.getMainExecutor(activity);
            AtomicBoolean settled = new AtomicBoolean(false);
            AtomicInteger failCount = new AtomicInteger(0);
            final BiometricPrompt[] promptHolder = new BiometricPrompt[1];

            BiometricPrompt.AuthenticationCallback cb = new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    if (!settled.compareAndSet(false, true)) return;
                    JSObject ret = new JSObject();
                    ret.put("authenticated", true);
                    call.resolve(ret);
                }

                @Override
                public void onAuthenticationFailed() {
                    int fails = failCount.incrementAndGet();
                    if (fails >= maxFails && settled.compareAndSet(false, true)) {
                        if (promptHolder[0] != null) promptHolder[0].cancelAuthentication();
                        JSObject ret = new JSObject();
                        ret.put("authenticated", false);
                        ret.put("fallbackToPin", true);
                        ret.put("failCount", fails);
                        ret.put("reason", "생체인증 " + fails + "회 실패 · PIN 번호로 입력해 주세요");
                        call.resolve(ret);
                    }
                }

                @Override
                public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                    if (!settled.compareAndSet(false, true)) return;
                    JSObject ret = new JSObject();
                    ret.put("authenticated", false);
                    ret.put("fallbackToPin", true);
                    ret.put("errorCode", errorCode);
                    ret.put("failCount", failCount.get());
                    ret.put("reason", errString != null ? errString.toString() : "PIN 번호로 입력해 주세요");
                    call.resolve(ret);
                }
            };

            BiometricPrompt prompt = new BiometricPrompt(activity, executor, cb);
            promptHolder[0] = prompt;

            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText(negative)
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK)
                .build();

            prompt.authenticate(info);
        });
    }
}
