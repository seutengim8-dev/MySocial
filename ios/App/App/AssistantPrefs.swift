import Foundation

enum AssistantPrefs {
    private static let defaults = UserDefaults.standard

    static func myLang() -> String {
        let value = defaults.string(forKey: "myLang") ?? "ko"
        return LanguageUtil.normalize(value)
    }

    static func partnerLang() -> String {
        let value = defaults.string(forKey: "partnerLang") ?? "en"
        return LanguageUtil.normalize(value)
    }

    static func autoTranslate() -> Bool {
        if defaults.object(forKey: "autoTranslate") == nil { return true }
        return defaults.bool(forKey: "autoTranslate")
    }

    static func translateAll() -> Bool {
        if defaults.object(forKey: "translateAll") == nil { return true }
        return defaults.bool(forKey: "translateAll")
    }

    static func tts() -> Bool {
        if defaults.object(forKey: "tts") == nil { return true }
        return defaults.bool(forKey: "tts")
    }

    static func toneWarn() -> Bool {
        if defaults.object(forKey: "toneWarn") == nil { return true }
        return defaults.bool(forKey: "toneWarn")
    }

    static func snapshot() -> [String: Any] {
        return [
            "myLang": myLang(),
            "partnerLang": partnerLang(),
            "autoTranslate": autoTranslate(),
            "translateAll": translateAll(),
            "tts": tts(),
            "toneWarn": toneWarn()
        ]
    }
}
