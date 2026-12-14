import Foundation
import AVFoundation
import Speech

final class VoiceInterpreter: NSObject {
    static let shared = VoiceInterpreter()
    private(set) var isRunning = false
    var onUpdate: (([String: Any]) -> Void)?

    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var restartWork: DispatchWorkItem?
    private let synthesizer = AVSpeechSynthesizer()
    private var stopping = false
    private var lastFinal = ""
    private var lastFinalAt = Date.distantPast

    private override init() {
        super.init()
    }

    func start() -> Bool {
        let partner = AssistantPrefs.partnerLang()
        guard let rec = SFSpeechRecognizer(locale: Locale(identifier: LanguageUtil.speechLocale(partner))) else {
            return false
        }
        recognizer = rec
        stopping = false
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .default, options: [.duckOthers, .defaultToSpeaker, .allowBluetooth])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            let engine = AVAudioEngine()
            audioEngine = engine
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                self?.recognitionRequest?.append(buffer)
            }
            engine.prepare()
            try engine.start()
        } catch {
            teardownAudio()
            return false
        }
        isRunning = true
        emit(["type": "started"])
        startRecognition()
        return true
    }

    func stop() {
        stopping = true
        restartWork?.cancel()
        restartWork = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        teardownAudio()
        synthesizer.stopSpeaking(at: .immediate)
        if isRunning {
            isRunning = false
            emit(["type": "stopped"])
        }
    }

    private func startRecognition() {
        guard !stopping, let recognizer = recognizer else { return }
        recognitionTask?.cancel()
        recognitionTask = nil
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition {
            request.requiresOnDeviceRecognition = true
        }
        recognitionRequest = request
        recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self = self, !self.stopping else { return }
            if let result = result {
                let text = result.bestTranscription.formattedString
                self.emit(["type": "partial", "original": text])
                if result.isFinal {
                    self.handleFinal(text)
                }
            }
            if error != nil || (result?.isFinal ?? false) {
                self.scheduleRestart()
            }
        }
    }

    private func scheduleRestart() {
        if stopping { return }
        restartWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self = self, !self.stopping else { return }
            self.startRecognition()
        }
        restartWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: work)
    }

    private func handleFinal(_ raw: String) {
        let heard = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !heard.isEmpty else { return }
        let now = Date()
        if heard == lastFinal && now.timeIntervalSince(lastFinalAt) < 3 { return }
        lastFinal = heard
        lastFinalAt = now
        DispatchQueue.main.async { [weak self] in
            guard let self = self, !self.stopping else { return }
            self.emit(["type": "partial", "original": heard, "translated": ""])
            let partner = AssistantPrefs.partnerLang()
            let myLang = AssistantPrefs.myLang()
            TranslationHelper.translate(text: heard, source: partner, target: myLang) { translated, _, error in
                DispatchQueue.main.async {
                    ChatLog.add(time: Date(), pkg: "voice", text: heard, fromMe: false)
                    var payload: [String: Any] = [
                        "type": "final",
                        "original": heard,
                        "translated": translated ?? ""
                    ]
                    if let error = error { payload["error"] = error }
                    self.emit(payload)
                    if let translated = translated, !translated.isEmpty, translated != heard, AssistantPrefs.tts() {
                        self.speak(translated)
                    }
                }
            }
        }
    }

    private func speak(_ text: String) {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: LanguageUtil.speechLocale(AssistantPrefs.myLang()))
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synthesizer.stopSpeaking(at: .immediate)
        synthesizer.speak(utterance)
    }

    private func teardownAudio() {
        if let engine = audioEngine {
            if engine.isRunning { engine.stop() }
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func emit(_ data: [String: Any]) {
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in
                self?.emit(data)
            }
            return
        }
        onUpdate?(data)
    }
}
