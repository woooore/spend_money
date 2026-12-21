import UIKit
import Capacitor
import Vision
import ImageIO
import UserNotifications
import LocalAuthentication
import AppIntents

class BridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(NativeSpeechPlugin())
        bridge?.registerPluginInstance(OfflineOcrPlugin())
        bridge?.registerPluginInstance(DailyReminderPlugin())
        bridge?.registerPluginInstance(BiometricLockPlugin())
        bridge?.registerPluginInstance(PaymentAutoPlugin())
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

@objc(DailyReminderPlugin)
public class DailyReminderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DailyReminderPlugin"
    public let jsName = "DailyReminder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "testNow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleRecurring", returnType: CAPPluginReturnPromise)
    ]

    private func ensurePermission(_ done: @escaping (Bool) -> Void) {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
                done(true)
            } else if settings.authorizationStatus == .notDetermined {
                center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                    done(granted)
                }
            } else {
                done(false)
            }
        }
    }

    @objc func schedule(_ call: CAPPluginCall) {
        let times = call.getArray("times", String.self) ?? []
        ensurePermission { granted in
            if !granted {
                call.reject("알림 권한이 허용되지 않았어요")
                return
            }
            let center = UNUserNotificationCenter.current()
            let ids = (0..<10).map { "malkok_daily_\($0)" }
            center.removePendingNotificationRequests(withIdentifiers: ids)
            for (idx, t) in times.prefix(10).enumerated() {
                let parts = t.split(separator: ":")
                guard parts.count >= 2, let h = Int(parts[0]), let m = Int(parts[1]) else { continue }
                let content = UNMutableNotificationContent()
                content.title = "말콕 · 오늘 가계부 작성하셨나요?"
                content.body = "오늘 쓴 지출을 음성으로 3초 만에 기록해 보세요!"
                content.sound = .default
                var dc = DateComponents()
                dc.hour = max(0, min(23, h))
                dc.minute = max(0, min(59, m))
                let trigger = UNCalendarNotificationTrigger(dateMatching: dc, repeats: true)
                let req = UNNotificationRequest(identifier: "malkok_daily_\(idx)", content: content, trigger: trigger)
                center.add(req, withCompletionHandler: nil)
            }
            call.resolve(["ok": true, "count": times.count])
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        let ids = (0..<10).map { "malkok_daily_\($0)" }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
        call.resolve(["ok": true])
    }

    @objc func testNow(_ call: CAPPluginCall) {
        ensurePermission { granted in
            if !granted {
                call.reject("알림 권한이 필요해요")
                return
            }
            let content = UNMutableNotificationContent()
            content.title = "말콕 · 알림 테스트"
            content.body = "매일 알림 및 고정비 알림이 정상적으로 동작해요!"
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
            let req = UNNotificationRequest(identifier: "malkok_test_now", content: content, trigger: trigger)
            UNUserNotificationCenter.current().add(req) { _ in call.resolve() }
        }
    }

    @objc func scheduleRecurring(_ call: CAPPluginCall) {
        let items = call.getArray("items", JSObject.self) ?? []
        ensurePermission { granted in
            if !granted {
                call.resolve(["ok": false, "count": 0])
                return
            }
            let center = UNUserNotificationCenter.current()
            center.getPendingNotificationRequests { pending in
                let oldIds = pending.map { $0.identifier }.filter { $0.hasPrefix("malkok_rec_") }
                if !oldIds.isEmpty {
                    center.removePendingNotificationRequests(withIdentifiers: oldIds)
                }
                for (idx, it) in items.prefix(30).enumerated() {
                    let day = max(1, min(28, (it["day"] as? Int) ?? 1))
                    let title = (it["title"] as? String) ?? "🔁 고정비 지출 자동 기록"
                    let body = (it["body"] as? String) ?? "고정비가 오늘 자동으로 기록됐어요."
                    let content = UNMutableNotificationContent()
                    content.title = title
                    content.body = body
                    content.sound = .default
                    var dc = DateComponents()
                    dc.day = day
                    dc.hour = 9
                    dc.minute = 0
                    let trigger = UNCalendarNotificationTrigger(dateMatching: dc, repeats: true)
                    let req = UNNotificationRequest(identifier: "malkok_rec_\(idx)", content: content, trigger: trigger)
                    center.add(req, withCompletionHandler: nil)
                }
                call.resolve(["ok": true, "count": items.count])
            }
        }
    }
}

@objc(BiometricLockPlugin)
public class BiometricLockPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BiometricLockPlugin"
    public let jsName = "BiometricLock"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise)
    ]

    @objc func isAvailable(_ call: CAPPluginCall) {
        let ctx = LAContext()
        var err: NSError?
        let ok = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &err)
        call.resolve(["available": ok])
    }

    @objc func authenticate(_ call: CAPPluginCall) {
        let reason = call.getString("subtitle") ?? call.getString("title") ?? "Face ID / Touch ID로 인증해 주세요"
        let fallback = call.getString("negativeText") ?? "PIN 번호로 입력"
        DispatchQueue.main.async {
            let ctx = LAContext()
            ctx.localizedFallbackTitle = fallback
            var err: NSError?
            guard ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &err) else {
                call.resolve([
                    "authenticated": false,
                    "fallbackToPin": true,
                    "reason": err?.localizedDescription ?? "Face ID/지문 인식을 사용할 수 없어요"
                ])
                return
            }
            ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { success, evalErr in
                if success {
                    call.resolve(["authenticated": true])
                } else {
                    call.resolve([
                        "authenticated": false,
                        "fallbackToPin": true,
                        "reason": evalErr?.localizedDescription ?? "PIN 번호로 입력해 주세요"
                    ])
                }
            }
        }
    }
}

extension Notification.Name {
    static let malkokPaymentReceived = Notification.Name("malkokPaymentReceived")
}

public enum PaymentAutoStore {
    private static let storageKey = "malkok_pending_payments_v1"
    private static let lock = NSLock()

    @discardableResult
    public static func enqueue(title: String, body: String) -> [String: Any]? {
        let cleanBody = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanBody.isEmpty else { return nil }
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let item: [String: Any] = [
            "id": "ios_\(ts)_\(Int.random(in: 1000...9999))",
            "title": cleanTitle.isEmpty ? "아이폰 자동기록" : cleanTitle,
            "body": cleanBody,
            "timestamp": ts
        ]
        lock.lock()
        var list = (UserDefaults.standard.array(forKey: storageKey) as? [[String: Any]]) ?? []
        list.append(item)
        if list.count > 100 {
            list = Array(list.suffix(100))
        }
        UserDefaults.standard.set(list, forKey: storageKey)
        lock.unlock()

        DispatchQueue.main.async {
            NotificationCenter.default.post(name: .malkokPaymentReceived, object: nil, userInfo: item)
        }
        return item
    }

    public static func drain() -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        let list = (UserDefaults.standard.array(forKey: storageKey) as? [[String: Any]]) ?? []
        UserDefaults.standard.removeObject(forKey: storageKey)
        return list
    }

    public static func removeById(_ id: String) {
        lock.lock()
        defer { lock.unlock() }
        var list = (UserDefaults.standard.array(forKey: storageKey) as? [[String: Any]]) ?? []
        list.removeAll { ($0["id"] as? String) == id }
        UserDefaults.standard.set(list, forKey: storageKey)
    }

    @discardableResult
    public static func handleIncomingURL(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "malkok" else { return false }
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        let q = comps.queryItems ?? []
        func val(_ name: String) -> String {
            return q.first(where: { $0.name == name })?.value ?? ""
        }
        let title = val("title").isEmpty ? (val("card").isEmpty ? "아이폰 단축어" : val("card")) : val("title")
        var body = val("text").isEmpty ? val("body") : val("text")
        if body.isEmpty {
            let merchant = val("merchant")
            let amount = val("amount")
            if !amount.isEmpty {
                body = "\(merchant.isEmpty ? "결제" : merchant) \(amount)원 승인"
            }
        }
        guard !body.isEmpty else { return false }
        enqueue(title: title, body: body)
        return true
    }
}

@available(iOS 16.0, *)
struct RecordPaymentIntent: AppIntent {
    static var title: LocalizedStringResource = "말콕에 결제 문자·알림 자동 기록"
    static var description = IntentDescription("수신한 카드·은행 결제 문자나 Apple Pay 거래 내역을 말콕 가계부에 자동으로 기록합니다.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "결제 문자 또는 거래 내용")
    var text: String

    @Parameter(title: "카드사 또는 발신자 (선택)", default: "")
    var sender: String?

    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        _ = PaymentAutoStore.enqueue(title: sender ?? "단축어 자동기록", body: text)
        return .result(value: "말콕 자동 기록 대기열에 저장했습니다.")
    }
}

@available(iOS 16.0, *)
struct MalkokShortcutsProvider: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: RecordPaymentIntent(),
            phrases: [
                "\(.applicationName)에 결제 내역 기록",
                "\(.applicationName) 자동 기록"
            ],
            shortTitle: "결제 내역 자동 기록",
            systemImageName: "creditcard.fill"
        )
    }
}

@objc(PaymentAutoPlugin)
public class PaymentAutoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PaymentAutoPlugin"
    public let jsName = "PaymentAuto"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainPending", returnType: CAPPluginReturnPromise)
    ]

    private var observer: NSObjectProtocol?

    override public func load() {
        super.load()
        observer = NotificationCenter.default.addObserver(
            forName: .malkokPaymentReceived,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard let self = self, let info = note.userInfo as? [String: Any] else { return }
            if let itemId = info["id"] as? String {
                PaymentAutoStore.removeById(itemId)
            }
            var jsObj = JSObject()
            for (k, v) in info {
                if let s = v as? String { jsObj[k] = s }
                else if let n = v as? Int64 { jsObj[k] = Double(n) }
                else if let n = v as? Int { jsObj[k] = n }
            }
            self.notifyListeners("paymentNotification", data: jsObj)
        }
    }

    deinit {
        if let obs = observer {
            NotificationCenter.default.removeObserver(obs)
        }
    }

    @objc func isEnabled(_ call: CAPPluginCall) {
        call.resolve(["enabled": true, "mode": "ios_shortcuts"])
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: "shortcuts://") {
                UIApplication.shared.open(url, options: [:]) { ok in
                    call.resolve(["opened": ok])
                }
            } else {
                call.resolve(["opened": false])
            }
        }
    }

    @objc func drainPending(_ call: CAPPluginCall) {
        let raw = PaymentAutoStore.drain()
        var arr: [JSObject] = []
        for item in raw {
            var jsObj = JSObject()
            for (k, v) in item {
                if let s = v as? String { jsObj[k] = s }
                else if let n = v as? Int64 { jsObj[k] = Double(n) }
                else if let n = v as? Int { jsObj[k] = n }
            }
            arr.append(jsObj)
        }
        call.resolve(["items": arr])
    }
}
