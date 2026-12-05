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

        // 안드로이드 상단 상태바 및 하단 시스템 내비게이션(홈/백 버튼) 위로 화면이 정확히 배치되도록 여백 적용
        View root = findViewById(android.R.id.content);
        if (root != null) {
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }
}
