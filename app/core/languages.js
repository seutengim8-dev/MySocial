(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.MS = root.MS || {};
    root.MS.languages = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LANGUAGES = [
    { code: "ko", name: "한국어", speech: "ko-KR" },
    { code: "en", name: "English", speech: "en-US" },
    { code: "ja", name: "日本語", speech: "ja-JP" },
    { code: "zh", name: "中文", speech: "zh-CN" },
    { code: "vi", name: "Tiếng Việt", speech: "vi-VN" },
    { code: "th", name: "ไทย", speech: "th-TH" },
    { code: "id", name: "Bahasa Indonesia", speech: "id-ID" },
    { code: "es", name: "Español", speech: "es-ES" },
    { code: "fr", name: "Français", speech: "fr-FR" },
    { code: "de", name: "Deutsch", speech: "de-DE" },
    { code: "ru", name: "Русский", speech: "ru-RU" },
    { code: "pt", name: "Português", speech: "pt-PT" },
    { code: "ar", name: "العربية", speech: "ar-SA" },
    { code: "hi", name: "हिन्दी", speech: "hi-IN" },
    { code: "it", name: "Italiano", speech: "it-IT" },
    { code: "ms", name: "Bahasa Melayu", speech: "ms-MY" },
    { code: "tr", name: "Türkçe", speech: "tr-TR" },
    { code: "uk", name: "Українська", speech: "uk-UA" },
    { code: "nl", name: "Nederlands", speech: "nl-NL" },
    { code: "pl", name: "Polski", speech: "pl-PL" }
  ];

  const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));
  const LATIN_LANGS = new Set(["en", "vi", "es", "fr", "de", "pt", "it", "ms", "tr", "nl", "pl", "id"]);

  function byCode(code) {
    const base = normalize(code);
    return BY_CODE.get(base) || null;
  }

  function normalize(code) {
    return String(code || "").trim().toLowerCase().split(/[-_]/)[0];
  }

  function speechLocale(code) {
    const entry = byCode(code);
    return entry ? entry.speech : normalize(code);
  }

  function isSupported(code) {
    return BY_CODE.has(normalize(code));
  }

  function isLatinLang(code) {
    return LATIN_LANGS.has(normalize(code));
  }

  function detectLanguage(input, options) {
    const text = String(input == null ? "" : input);
    if (!text.trim()) return null;
    let hangul = 0;
    let kana = 0;
    let han = 0;
    let cyrillic = 0;
    let thai = 0;
    let arabic = 0;
    let devanagari = 0;
    let latin = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xac00 && cp <= 0xd7a3) hangul += 1;
      else if ((cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x3130 && cp <= 0x318f)) hangul += 1;
      else if (cp >= 0x3040 && cp <= 0x30ff) kana += 1;
      else if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf)) han += 1;
      else if (cp >= 0x0400 && cp <= 0x04ff) cyrillic += 1;
      else if (cp >= 0x0e00 && cp <= 0x0e7f) thai += 1;
      else if (cp >= 0x0600 && cp <= 0x06ff) arabic += 1;
      else if (cp >= 0x0900 && cp <= 0x097f) devanagari += 1;
      else if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0xc0 && cp <= 0x024f)) latin += 1;
    }
    const letters = hangul + kana + han + cyrillic + thai + arabic + devanagari + latin;
    if (!letters) return null;
    if (hangul > 0 && hangul >= letters * 0.2) return "ko";
    if (kana > 0) return "ja";
    if (han > 0) return "zh";
    if (cyrillic > 0 && cyrillic >= letters * 0.4) return "ru";
    if (thai > 0 && thai >= letters * 0.4) return "th";
    if (arabic > 0 && arabic >= letters * 0.4) return "ar";
    if (devanagari > 0 && devanagari >= letters * 0.4) return "hi";
    if (latin > 0) {
      if (/[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/u.test(text)) return "vi";
      const latinDefault = options && options.latinDefault ? normalize(options.latinDefault) : "en";
      return isLatinLang(latinDefault) ? latinDefault : "en";
    }
    return null;
  }

  return { LANGUAGES, byCode, normalize, speechLocale, isSupported, isLatinLang, detectLanguage };
});
