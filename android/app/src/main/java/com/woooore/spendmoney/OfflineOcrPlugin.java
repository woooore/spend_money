package com.woooore.spendmoney;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

@CapacitorPlugin(name = "OfflineOcr")
public class OfflineOcrPlugin extends Plugin {
    @PluginMethod
    public void recognize(PluginCall call) {
        String b64 = call.getString("base64", "");
        if (b64 == null || b64.isEmpty()) {
            call.reject("이미지가 없습니다");
            return;
        }
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) {
                call.reject("이미지를 읽을 수 없습니다");
                return;
            }
            // 작은 영수증 이미지는 업스케일링해 ML Kit 한글/숫자 인식률 향상
            if (bmp.getWidth() > 0 && bmp.getWidth() < 1200) {
                float scale = 1600f / bmp.getWidth();
                Bitmap scaled = Bitmap.createScaledBitmap(
                    bmp,
                    Math.round(bmp.getWidth() * scale),
                    Math.round(bmp.getHeight() * scale),
                    true
                );
                if (scaled != bmp) {
                    bmp.recycle();
                    bmp = scaled;
                }
            }
            final Bitmap finalBmp = bmp;
            InputImage image = InputImage.fromBitmap(finalBmp, 0);
            TextRecognizer recognizer = TextRecognition.getClient(
                new KoreanTextRecognizerOptions.Builder().build()
            );
            recognizer.process(image)
                .addOnSuccessListener(visionText -> {
                    // 모든 줄(Line)을 평균 줄 높이 기반으로 위->아래, 왼->오른 정렬해 영수증 품목·금액을 같은 줄로 유지
                    List<Text.Line> lines = new ArrayList<>();
                    int totalH = 0, countH = 0;
                    for (Text.TextBlock block : visionText.getTextBlocks()) {
                        for (Text.Line ln : block.getLines()) {
                            lines.add(ln);
                            Rect r = ln.getBoundingBox();
                            if (r != null && r.height() > 0) {
                                totalH += r.height();
                                countH++;
                            }
                        }
                    }
                    final int rowTol = countH > 0 ? Math.max(18, Math.round((totalH / (float) countH) * 0.6f)) : 18;
                    Collections.sort(lines, new Comparator<Text.Line>() {
                        @Override
                        public int compare(Text.Line a, Text.Line b) {
                            Rect ra = a.getBoundingBox();
                            Rect rb = b.getBoundingBox();
                            int ya = ra != null ? ra.centerY() : 0;
                            int yb = rb != null ? rb.centerY() : 0;
                            if (Math.abs(ya - yb) > rowTol) return Integer.compare(ya, yb);
                            int xa = ra != null ? ra.left : 0;
                            int xb = rb != null ? rb.left : 0;
                            return Integer.compare(xa, xb);
                        }
                    });
                    StringBuilder sb = new StringBuilder();
                    List<Text.Line> curRow = new ArrayList<>();
                    int rowY = Integer.MIN_VALUE;
                    for (Text.Line line : lines) {
                        Rect r = line.getBoundingBox();
                        int y = r != null ? r.centerY() : 0;
                        if (rowY != Integer.MIN_VALUE && Math.abs(y - rowY) <= rowTol) {
                            curRow.add(line);
                        } else {
                            if (!curRow.isEmpty()) {
                                Collections.sort(curRow, (a, b) -> Integer.compare(
                                    a.getBoundingBox() != null ? a.getBoundingBox().left : 0,
                                    b.getBoundingBox() != null ? b.getBoundingBox().left : 0
                                ));
                                if (sb.length() > 0) sb.append("\n");
                                for (int i = 0; i < curRow.size(); i++) {
                                    if (i > 0) sb.append(" ");
                                    sb.append(curRow.get(i).getText());
                                }
                            }
                            curRow.clear();
                            curRow.add(line);
                            rowY = y;
                        }
                    }
                    if (!curRow.isEmpty()) {
                        Collections.sort(curRow, (a, b) -> Integer.compare(
                            a.getBoundingBox() != null ? a.getBoundingBox().left : 0,
                            b.getBoundingBox() != null ? b.getBoundingBox().left : 0
                        ));
                        if (sb.length() > 0) sb.append("\n");
                        for (int i = 0; i < curRow.size(); i++) {
                            if (i > 0) sb.append(" ");
                            sb.append(curRow.get(i).getText());
                        }
                    }
                    JSObject ret = new JSObject();
                    ret.put("text", sb.toString());
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> call.reject("OCR 실패: " + e.getMessage()))
                .addOnCompleteListener(t -> {
                    recognizer.close();
                    if (!finalBmp.isRecycled()) finalBmp.recycle();
                });
        } catch (Exception e) {
            call.reject("이미지 처리 오류: " + e.getMessage());
        }
    }
}
