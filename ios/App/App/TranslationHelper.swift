import Foundation
import MLKitTranslate

enum TranslationHelper {
    typealias Callback = (_ translated: String?, _ sourceLang: String?, _ error: String?) -> Void

    private static var translators: [String: Translator] = [:]
    private static let lock = NSLock()

    private static func language(_ code: String) -> TranslateLanguage? {
        switch code {
        case "ko": return .korean
        case "en": return .english
        case "ja": return .japanese
        case "zh": return .chinese
        case "vi": return .vietnamese
        case "th": return .thai
        case "id": return .indonesian
        case "es": return .spanish
        case "fr": return .french
        case "de": return .german
        case "ru": return .russian
        case "pt": return .portuguese
        case "ar": return .arabic
        case "hi": return .hindi
        case "it": return .italian
        case "ms": return .malay
        case "tr": return .turkish
        case "uk": return .ukrainian
        case "nl": return .dutch
        case "pl": return .polish
        default: return nil
        }
    }

    private static func translator(source: TranslateLanguage, target: TranslateLanguage, key: String) -> Translator {
        lock.lock()
        defer { lock.unlock() }
        if let existing = translators[key] { return existing }
        let options = TranslatorOptions(sourceLanguage: source, targetLanguage: target)
        let created = Translator.translator(options: options)
        translators[key] = created
        return created
    }

    static func translate(text: String, source sourceOpt: String?, target targetOpt: String?, completion: @escaping Callback) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            completion(text, sourceOpt, nil)
            return
        }
        let target = LanguageUtil.normalize(targetOpt)
        let rawSource = (sourceOpt ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let source: String?
        if rawSource.isEmpty || rawSource.lowercased() == "auto" {
            let latinDefault = LanguageUtil.isLatin(AssistantPrefs.partnerLang()) ? AssistantPrefs.partnerLang() : "en"
            source = LanguageUtil.detect(text, latinDefault: latinDefault)
        } else {
            source = LanguageUtil.normalize(rawSource)
        }
        guard let resolvedSource = source else {
            completion(nil, nil, "언어를 감지하지 못했어요.")
            return
        }
        if resolvedSource == target {
            completion(text, resolvedSource, nil)
            return
        }
        guard let srcLang = language(resolvedSource), let tgtLang = language(target) else {
            completion(nil, resolvedSource, "지원하지 않는 언어예요: \(resolvedSource) → \(target)")
            return
        }
        let key = resolvedSource + ">" + target
        let trans = translator(source: srcLang, target: tgtLang, key: key)
        let conditions = ModelDownloadConditions(allowsCellularAccess: true, allowsBackgroundDownloading: true)
        trans.downloadModelIfNeeded(with: conditions) { error in
            if error != nil {
                completion(nil, resolvedSource, "번역 모델을 내려받지 못했어요. 인터넷 연결을 확인해 주세요.")
                return
            }
            trans.translate(text) { translated, error in
                if error != nil || translated == nil {
                    completion(nil, resolvedSource, "번역에 실패했어요.")
                    return
                }
                completion(translated, resolvedSource, nil)
            }
        }
    }
}
