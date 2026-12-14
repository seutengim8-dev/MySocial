package com.seutengim8.mysocial;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

final class LanguageUtil {
    private LanguageUtil() {}

    private static final Map<String, String> SPEECH = new HashMap<>();
    static {
        SPEECH.put("ko", "ko-KR");
        SPEECH.put("en", "en-US");
        SPEECH.put("ja", "ja-JP");
        SPEECH.put("zh", "zh-CN");
        SPEECH.put("vi", "vi-VN");
        SPEECH.put("th", "th-TH");
        SPEECH.put("id", "id-ID");
        SPEECH.put("es", "es-ES");
        SPEECH.put("fr", "fr-FR");
        SPEECH.put("de", "de-DE");
        SPEECH.put("ru", "ru-RU");
        SPEECH.put("pt", "pt-PT");
        SPEECH.put("ar", "ar-SA");
        SPEECH.put("hi", "hi-IN");
        SPEECH.put("it", "it-IT");
        SPEECH.put("ms", "ms-MY");
        SPEECH.put("tr", "tr-TR");
        SPEECH.put("uk", "uk-UA");
        SPEECH.put("nl", "nl-NL");
        SPEECH.put("pl", "pl-PL");
    }

    private static final Set<String> SUPPORTED = new HashSet<>(Arrays.asList(
            "ko", "en", "ja", "zh", "vi", "th", "id", "es", "fr", "de",
            "ru", "pt", "ar", "hi", "it", "ms", "tr", "uk", "nl", "pl"
    ));

    private static final Set<String> LATIN = new HashSet<>(Arrays.asList(
            "en", "vi", "es", "fr", "de", "pt", "it", "ms", "tr", "nl", "pl", "id"
    ));

    private static final Pattern VIETNAMESE = Pattern.compile(
            "[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]"
    );

    static String normalize(String code) {
        if (code == null) return "";
        String c = code.trim().toLowerCase(Locale.ROOT);
        int cut = c.indexOf('-');
        if (cut < 0) cut = c.indexOf('_');
        if (cut >= 0) c = c.substring(0, cut);
        return c;
    }

    static boolean isSupported(String code) {
        return SUPPORTED.contains(normalize(code));
    }

    static boolean isLatin(String code) {
        return LATIN.contains(normalize(code));
    }

    static String speechLocale(String code) {
        String n = normalize(code);
        String s = SPEECH.get(n);
        return s != null ? s : n;
    }

    static String detect(String text, String latinDefault) {
        if (text == null) return null;
        int hangul = 0, kana = 0, han = 0, cyrillic = 0, thai = 0, arabic = 0, devanagari = 0, latin = 0;
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            i += Character.charCount(cp);
            if ((cp >= 0xAC00 && cp <= 0xD7A3) || (cp >= 0x1100 && cp <= 0x11FF) || (cp >= 0x3130 && cp <= 0x318F)) {
                hangul++;
            } else if (cp >= 0x3040 && cp <= 0x30FF) {
                kana++;
            } else if ((cp >= 0x4E00 && cp <= 0x9FFF) || (cp >= 0x3400 && cp <= 0x4DBF)) {
                han++;
            } else if (cp >= 0x0400 && cp <= 0x04FF) {
                cyrillic++;
            } else if (cp >= 0x0E00 && cp <= 0x0E7F) {
                thai++;
            } else if (cp >= 0x0600 && cp <= 0x06FF) {
                arabic++;
            } else if (cp >= 0x0900 && cp <= 0x097F) {
                devanagari++;
            } else if ((cp >= 'A' && cp <= 'Z') || (cp >= 'a' && cp <= 'z') || (cp >= 0xC0 && cp <= 0x024F)) {
                latin++;
            }
        }
        int letters = hangul + kana + han + cyrillic + thai + arabic + devanagari + latin;
        if (letters == 0) return null;
        if (hangul > 0 && hangul * 5 >= letters) return "ko";
        if (kana > 0) return "ja";
        if (han > 0) return "zh";
        if (cyrillic > 0 && cyrillic * 5 >= letters * 2) return "ru";
        if (thai > 0 && thai * 5 >= letters * 2) return "th";
        if (arabic > 0 && arabic * 5 >= letters * 2) return "ar";
        if (devanagari > 0 && devanagari * 5 >= letters * 2) return "hi";
        if (latin > 0) {
            if (VIETNAMESE.matcher(text).find()) return "vi";
            String d = normalize(latinDefault);
            return LATIN.contains(d) ? d : "en";
        }
        return null;
    }
}
