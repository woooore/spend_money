import Foundation
import UIKit
import Capacitor
import Speech
import AVFoundation

@objc(NativeSpeechPlugin)
public class NativeSpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeSpeechPlugin"
    public let jsName = "NativeSpeech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]

    private var speechRecognizer: SFSpeechRecognizer?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private let audioEngine = AVAudioEngine()
    private var latestText = ""
    private var isListening = false

    @objc func available(_ call: CAPPluginCall) {
        let rec = SFSpeechRecognizer(locale: Locale(identifier: "ko-KR"))
        call.resolve(["available": rec?.isAvailable ?? false])
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url, options: [:]) { ok in
                    call.resolve(["opened": ok])
                }
            } else {
                call.resolve(["opened": false])
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        let lang = call.getString("lang") ?? "ko-KR"
        SFSpeechRecognizer.requestAuthorization { [weak self] authStatus in
            guard let self = self else { return }
            if authStatus != .authorized {
                call.reject("설정에서 '말콕' 음성 인식 권한을 허용해 주세요")
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { [weak self] granted in
                guard let self = self else { return }
                if !granted {
                    call.reject("설정에서 '말콕' 마이크 권한을 허용해 주세요")
                    return
                }
                DispatchQueue.main.async {
                    self.beginRecognition(lang: lang, call: call)
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.teardown(emitFinalSegment: true)
            call.resolve()
        }
    }

    private func beginRecognition(lang: String, call: CAPPluginCall) {
        teardown(emitFinalSegment: false)
        latestText = ""

        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: lang))
        guard let recognizer = recognizer, recognizer.isAvailable else {
            call.reject("현재 기기에서 음성 인식을 사용할 수 없어요")
            return
        }
        speechRecognizer = recognizer

        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            recognitionRequest = request

            let inputNode = audioEngine.inputNode
            let recordingFormat = inputNode.outputFormat(forBus: 0)
            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { [weak self] buffer, _ in
                self?.recognitionRequest?.append(buffer)
            }

            audioEngine.prepare()
            try audioEngine.start()
            isListening = true
            notifyListeners("state", data: ["status": "listening"])

            recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                guard let self = self else { return }
                if let result = result {
                    let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty {
                        self.latestText = text
                        if result.isFinal {
                            self.notifyListeners("segment", data: ["text": text])
                            self.latestText = ""
                        } else {
                            self.notifyListeners("partial", data: ["text": text])
                        }
                    }
                    if result.isFinal {
                        self.teardown(emitFinalSegment: false)
                    }
                }
                if let error = error, self.isListening {
                    if !self.latestText.isEmpty {
                        self.notifyListeners("segment", data: ["text": self.latestText])
                        self.latestText = ""
                    } else {
                        self.notifyListeners("speechError", data: ["message": error.localizedDescription])
                    }
                    self.teardown(emitFinalSegment: false)
                }
            }

            call.resolve(["ok": true])
        } catch {
            teardown(emitFinalSegment: false)
            call.reject("마이크를 시작할 수 없어요: \(error.localizedDescription)")
        }
    }

    private func teardown(emitFinalSegment: Bool) {
        isListening = false
        if emitFinalSegment && !latestText.isEmpty {
            notifyListeners("segment", data: ["text": latestText])
            latestText = ""
        }
        if audioEngine.isRunning {
            audioEngine.stop()
            audioEngine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        notifyListeners("state", data: ["status": "stopped"])
    }
}
