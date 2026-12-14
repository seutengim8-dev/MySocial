import Foundation

enum LanguageUtil {
    private static let speechMap: [String: String] = [
        "ko": "ko-KR",
        "en": "en-US",
        "ja": "ja-JP",
        "zh": "zh-CN",
        "vi": "vi-VN",
        "th": "th-TH",
        "id": "id-ID",
        "es": "es-ES",
        "fr": "fr-FR",
        "de": "de-DE",
        "ru": "ru-RU",
        "pt": "pt-PT",
        "ar": "ar-SA",
        "hi": "hi-IN",
        "it": "it-IT",
        "ms": "ms-MY",
        "tr": "tr-TR",
        "uk": "uk-UA",
        "nl": "nl-NL",
        "pl": "pl-PL"
    ]

    private static let supported: Set<String> = Set(speechMap.keys)
    private static let latin: Set<String> = ["en", "vi", "es", "fr", "de", "pt", "it", "ms", "tr", "nl", "pl", "id"]
    private static let vietnamese = Set("ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ")

    static func normalize(_ code: String?) -> String {
        guard let code = code else { return "" }
        var c = code.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if let cut = c.firstIndex(where: { $0 == "-" || $0 == "_" }) {
            c = String(c[..<cut])
        }
        return c
    }

    static func isSupported(_ code: String?) -> Bool {
        supported.contains(normalize(code))
    }

    static func isLatin(_ code: String?) -> Bool {
        latin.contains(normalize(code))
    }

    static func speechLocale(_ code: String?) -> String {
        let n = normalize(code)
        return speechMap[n] ?? n
    }

    static func detect(_ text: String?, latinDefault: String) -> String? {
        guard let text = text else { return nil }
        var hangul = 0, kana = 0, han = 0, cyrillic = 0, thai = 0, arabic = 0, devanagari = 0, latinCount = 0
        for scalar in text.unicodeScalars {
            let v = scalar.value
            if (v >= 0xAC00 && v <= 0xD7A3) || (v >= 0x1100 && v <= 0x11FF) || (v >= 0x3130 && v <= 0x318F) {
                hangul += 1
            } else if v >= 0x3040 && v <= 0x30FF {
                kana += 1
            } else if (v >= 0x4E00 && v <= 0x9FFF) || (v >= 0x3400 && v <= 0x4DBF) {
                han += 1
            } else if v >= 0x0400 && v <= 0x04FF {
                cyrillic += 1
            } else if v >= 0x0E00 && v <= 0x0E7F {
                thai += 1
            } else if v >= 0x0600 && v <= 0x06FF {
                arabic += 1
            } else if v >= 0x0900 && v <= 0x097F {
                devanagari += 1
            } else if (v >= 65 && v <= 90) || (v >= 97 && v <= 122) || (v >= 0xC0 && v <= 0x024F) {
                latinCount += 1
            }
        }
        let letters = hangul + kana + han + cyrillic + thai + arabic + devanagari + latinCount
        if letters == 0 { return nil }
        if hangul > 0 && hangul * 5 >= letters { return "ko" }
        if kana > 0 { return "ja" }
        if han > 0 { return "zh" }
        if cyrillic > 0 && cyrillic * 5 >= letters * 2 { return "ru" }
        if thai > 0 && thai * 5 >= letters * 2 { return "th" }
        if arabic > 0 && arabic * 5 >= letters * 2 { return "ar" }
        if devanagari > 0 && devanagari * 5 >= letters * 2 { return "hi" }
        if latinCount > 0 {
            if text.unicodeScalars.contains(where: { vietnamese.contains(Character($0)) }) { return "vi" }
            let d = normalize(latinDefault)
            return latin.contains(d) ? d : "en"
        }
        return nil
    }
}
