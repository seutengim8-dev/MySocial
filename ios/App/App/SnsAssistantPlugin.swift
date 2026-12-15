import Foundation
import UIKit
import AVFoundation
import Speech
import UserNotifications
import Capacitor

@objc(SnsAssistantPlugin)
public class SnsAssistantPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SnsAssistantPlugin"
    public let jsName = "SnsAssistant"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAccessibilitySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openOverlaySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "translate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startVoiceInterpreter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopVoiceInterpreter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSharedText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSharedText", returnType: CAPPluginReturnPromise)
    ]

    private static var sharedText: String?
    private static let sharedLock = NSLock()

    @objc public static func setSharedText(_ text: String) {
        sharedLock.lock()
        sharedText = text
        sharedLock.unlock()
    }

    private static func takeSharedText() -> String {
        sharedLock.lock()
        defer { sharedLock.unlock() }
        return sharedText ?? ""
    }

    private static func clearShared() {
        sharedLock.lock()
        sharedText = nil
        sharedLock.unlock()
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        let mic = AVAudioSession.sharedInstance().recordPermission == .granted
        let voice = VoiceInterpreter.shared.isRunning
        let bundle = Bundle.main
        let versionName = bundle.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        let versionCode = bundle.infoDictionary?["CFBundleVersion"] as? String ?? ""
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let notif = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            DispatchQueue.main.async {
                call.resolve([
                    "native": true,
                    "platform": "ios",
                    "accessibility": false,
                    "overlay": false,
                    "mic": mic,
                    "notifications": notif,
                    "voiceActive": voice,
                    "versionName": versionName,
                    "versionCode": versionCode
                ])
            }
        }
    }

    @objc func openAccessibilitySettings(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func openOverlaySettings(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
            call.resolve()
        }
    }

    @objc func getSettings(_ call: CAPPluginCall) {
        call.resolve(AssistantPrefs.snapshot())
    }

    @objc func setSettings(_ call: CAPPluginCall) {
        let defaults = UserDefaults.standard
        if let myLang = call.getString("myLang") {
            defaults.set(LanguageUtil.normalize(myLang), forKey: "myLang")
        }
        if let partnerLang = call.getString("partnerLang") {
            defaults.set(LanguageUtil.normalize(partnerLang), forKey: "partnerLang")
        }
        if let autoTranslate = call.getBool("autoTranslate") {
            defaults.set(autoTranslate, forKey: "autoTranslate")
        }
        if let translateAll = call.getBool("translateAll") {
            defaults.set(translateAll, forKey: "translateAll")
        }
        if let tts = call.getBool("tts") {
            defaults.set(tts, forKey: "tts")
        }
        if let toneWarn = call.getBool("toneWarn") {
            defaults.set(toneWarn, forKey: "toneWarn")
        }
        call.resolve(AssistantPrefs.snapshot())
    }

    @objc func translate(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let source = call.getString("source") ?? "auto"
        let target = call.getString("target") ?? "ko"
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            call.reject("번역할 문장이 비어 있어요.")
            return
        }
        TranslationHelper.translate(text: text, source: source, target: target) { translated, src, error in
            DispatchQueue.main.async {
                if let error = error {
                    call.reject(error)
                    return
                }
                let normTarget = LanguageUtil.normalize(target)
                call.resolve([
                    "text": translated ?? "",
                    "sourceLang": src ?? "",
                    "targetLang": normTarget,
                    "skipped": (src ?? "") == normTarget
                ])
            }
        }
    }

    @objc func startVoiceInterpreter(_ call: CAPPluginCall) {
        let proceed: () -> Void = { [weak self] in
            guard let self = self else { return }
            let micOk = AVAudioSession.sharedInstance().recordPermission == .granted
            let speechOk = SFSpeechRecognizer.authorizationStatus() == .authorized
            guard micOk && speechOk else {
                call.resolve(["started": false, "reason": "permission"])
                return
            }
            VoiceInterpreter.shared.onUpdate = { [weak self] data in
                self?.notifyListeners("voiceState", data: data)
            }
            if VoiceInterpreter.shared.start() {
                call.resolve(["started": true])
            } else {
                call.resolve(["started": false, "reason": "unavailable"])
            }
        }
        let askSpeech: () -> Void = {
            if SFSpeechRecognizer.authorizationStatus() == .authorized {
                DispatchQueue.main.async { proceed() }
            } else {
                SFSpeechRecognizer.requestAuthorization { _ in
                    DispatchQueue.main.async { proceed() }
                }
            }
        }
        if AVAudioSession.sharedInstance().recordPermission == .granted {
            askSpeech()
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { _ in
                DispatchQueue.main.async { askSpeech() }
            }
        }
    }

    @objc func stopVoiceInterpreter(_ call: CAPPluginCall) {
        VoiceInterpreter.shared.stop()
        call.resolve(["stopped": true])
    }

    @objc func getLog(_ call: CAPPluginCall) {
        call.resolve(["entries": ChatLog.list()])
    }

    @objc func clearLog(_ call: CAPPluginCall) {
        ChatLog.clear()
        call.resolve()
    }

    @objc func getSharedText(_ call: CAPPluginCall) {
        call.resolve(["text": SnsAssistantPlugin.takeSharedText()])
    }

    @objc func clearSharedText(_ call: CAPPluginCall) {
        SnsAssistantPlugin.clearShared()
        call.resolve()
    }
}
