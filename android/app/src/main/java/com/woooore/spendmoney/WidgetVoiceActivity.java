package com.woooore.spendmoney;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.util.ArrayList;

/**
 * 홈 화면 위젯에서 '🎤 음성 기록'을 눌렀을 때 앱 전체를 열지 않고
 * 배경화면 위에 투명 미니 카드만 띄워 즉시 음성인식 → 자동 저장 후 홈으로 복귀하는 액티비티.
 */
public class WidgetVoiceActivity extends AppCompatActivity {
    private static final int REQ_MIC = 7701;
    private SpeechRecognizer recognizer;
    private TextView tvTitle, tvTranscript, tvStatus;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String latestText = "";
    private boolean finished = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_widget_voice);

        tvTitle = findViewById(R.id.wvTitle);
        tvTranscript = findViewById(R.id.wvTranscript);
        tvStatus = findViewById(R.id.wvStatus);

        findViewById(R.id.wvBackdrop).setOnClickListener(v -> cancelAndClose());
        findViewById(R.id.wvCancel).setOnClickListener(v -> cancelAndClose());
        findViewById(R.id.wvSaveNow).setOnClickListener(v -> {
            if (!latestText.trim().isEmpty()) {
                saveAndClose(latestText.trim());
            } else {
                Toast.makeText(this, "아직 인식된 내용이 없어요. 말씀해 주세요!", Toast.LENGTH_SHORT).show();
            }
        });

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{ Manifest.permission.RECORD_AUDIO }, REQ_MIC);
        } else {
            startVoice();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            startVoice();
        } else {
            Toast.makeText(this, "음성 기록을 위해 마이크 권한을 허용해 주세요", Toast.LENGTH_SHORT).show();
            finish();
        }
    }

    private void startVoice() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Toast.makeText(this, "이 기기에서 음성인식을 사용할 수 없어요", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        destroyRecognizer();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2200L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L);

        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {
                tvTitle.setText("🔴 말콕 · 듣고 있어요...");
            }
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {
                if (!finished) tvStatus.setText("인식 마무리 중...");
            }
            @Override public void onError(int error) {
                if (finished) return;
                if (!latestText.trim().isEmpty()) {
                    saveAndClose(latestText.trim());
                } else {
                    tvTitle.setText("🎤 음성이 들리지 않았어요");
                    tvStatus.setText("잠시 후 닫힙니다");
                    handler.postDelayed(() -> finish(), 900);
                }
            }
            @Override public void onResults(Bundle results) {
                if (finished) return;
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String text = (list != null && !list.isEmpty()) ? list.get(0) : latestText;
                if (text != null && !text.trim().isEmpty()) {
                    saveAndClose(text.trim());
                } else {
                    cancelAndClose();
                }
            }
            @Override public void onPartialResults(Bundle partialResults) {
                if (finished) return;
                ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty() && list.get(0) != null && !list.get(0).trim().isEmpty()) {
                    latestText = list.get(0).trim();
                    tvTranscript.setText("“" + latestText + "”");
                }
            }
            @Override public void onEvent(int eventType, Bundle params) {}
        });

        recognizer.startListening(intent);
    }

    private void saveAndClose(String text) {
        if (finished) return;
        finished = true;
        destroyRecognizer();
        long now = System.currentTimeMillis();
        // 앱이 메모리에 살아있으면 즉시 파싱·저장·서버동기화, 꺼져 있으면 큐에 저장해 다음 실행 시 즉시 반영
        boolean liveSent = WidgetBridgePlugin.dispatchLiveVoiceIfReady(text, now);
        if (!liveSent) {
            WidgetBridgePlugin.enqueueVoice(this, text, now);
        }
        tvTitle.setText("✅ 말콕 자동 저장 완료!");
        tvTranscript.setText("“" + text + "”");
        tvStatus.setText(liveSent ? "가계부에 바로 기록되었어요" : "말콕 가계부에 자동 저장 예약되었어요");
        Toast.makeText(this, "✅ 말콕 저장: " + text, Toast.LENGTH_SHORT).show();
        handler.postDelayed(this::finish, 650);
    }

    private void cancelAndClose() {
        if (finished) return;
        finished = true;
        destroyRecognizer();
        finish();
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try { recognizer.cancel(); recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        destroyRecognizer();
        super.onDestroy();
    }
}
