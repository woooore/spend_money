package com.woooore.spendmoney;

import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OfflineOcrPlugin.class);
        registerPlugin(NativeSpeechPlugin.class);
        registerPlugin(PaymentAutoPlugin.class);
        registerPlugin(DailyReminderPlugin.class);
        registerPlugin(GalleryPickerPlugin.class);
        registerPlugin(BiometricLockPlugin.class);
        super.onCreate(savedInstanceState);

        // 안드로이드 상태바·하단 내비게이션 바 + 키보드(IME) 높이를 함께 반영해 입력창/모달이 키보드에 가려지지 않도록 처리
        View root = findViewById(android.R.id.content);
        if (root != null) {
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }
}
