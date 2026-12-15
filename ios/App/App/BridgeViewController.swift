import UIKit
import Capacitor
import Vision
import ImageIO

class BridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(NativeSpeechPlugin())
        bridge?.registerPluginInstance(OfflineOcrPlugin())
    }
}

@objc(OfflineOcrPlugin)
public class OfflineOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OfflineOcrPlugin"
    public let jsName = "OfflineOcr"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)
    ]

    private func cgOrientation(from uiOrientation: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch uiOrientation {
        case .up: return .up
        case .upMirrored: return .upMirrored
        case .down: return .down
        case .downMirrored: return .downMirrored
        case .left: return .left
        case .leftMirrored: return .leftMirrored
        case .right: return .right
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }

    @objc func recognize(_ call: CAPPluginCall) {
        var b64 = call.getString("base64") ?? ""
        if let comma = b64.firstIndex(of: ","), b64.hasPrefix("data:") {
            b64 = String(b64[b64.index(after: comma)...])
        }
        guard !b64.isEmpty,
              let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
              let uiImage = UIImage(data: data),
              let cgImage = uiImage.cgImage else {
            call.reject("이미지를 읽을 수 없습니다")
            return
        }

        let orientation = cgOrientation(from: uiImage.imageOrientation)
        DispatchQueue.global(qos: .userInitiated).async {
            let request = VNRecognizeTextRequest { req, err in
                if let err = err {
                    call.reject("OCR 실패: \(err.localizedDescription)")
                    return
                }
                guard let observations = req.results as? [VNRecognizedTextObservation] else {
                    call.resolve(["text": ""])
                    return
                }

                struct LineItem {
                    let text: String
                    let topY: CGFloat
                    let minX: CGFloat
                    let height: CGFloat
                }

                var items: [LineItem] = []
                for obs in observations {
                    guard let best = obs.topCandidates(1).first else { continue }
                    let box = obs.boundingBox
                    items.append(LineItem(
                        text: best.string,
                        topY: 1.0 - box.midY,
                        minX: box.minX,
                        height: box.height
                    ))
                }

                let avgH = items.isEmpty ? 0.02 : (items.reduce(0) { $0 + $1.height } / CGFloat(items.count))
                let rowTol = max(0.012, avgH * 0.6)

                items.sort { a, b in
                    if abs(a.topY - b.topY) > rowTol { return a.topY < b.topY }
                    return a.minX < b.minX
                }

                var lines: [String] = []
                var curRow: [LineItem] = []
                var rowY: CGFloat = -1

                for it in items {
                    if rowY >= 0 && abs(it.topY - rowY) <= rowTol {
                        curRow.append(it)
                    } else {
                        if !curRow.isEmpty {
                            curRow.sort { $0.minX < $1.minX }
                            lines.append(curRow.map { $0.text }.joined(separator: " "))
                        }
                        curRow = [it]
                        rowY = it.topY
                    }
                }
                if !curRow.isEmpty {
                    curRow.sort { $0.minX < $1.minX }
                    lines.append(curRow.map { $0.text }.joined(separator: " "))
                }

                call.resolve(["text": lines.joined(separator: "\n")])
            }

            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.recognitionLanguages = ["ko-KR", "en-US"]
            if #available(iOS 16.0, *) {
                request.automaticallyDetectsLanguage = true
            }
            request.minimumTextHeight = 0.008

            let handler = VNImageRequestHandler(cgImage: cgImage, orientation: orientation, options: [:])
            do {
                try handler.perform([request])
            } catch {
                call.reject("이미지 분석 오류: \(error.localizedDescription)")
            }
        }
    }
}
