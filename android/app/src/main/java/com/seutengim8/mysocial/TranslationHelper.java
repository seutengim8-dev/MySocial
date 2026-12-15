package com.seutengim8.mysocial;

import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class TranslationHelper {
    private TranslationHelper() {}

    interface Callback {
        void onResult(String translated, String sourceLang, String error);
    }

    private static final Map<String, Translator> TRANSLATORS = new HashMap<>();
    private static final Pattern COMPACT_NUMBER = Pattern.compile(
            "(?<![0-9.,])([$₩€£¥]?)\\s?(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s*([kKmMbBtT])(?![A-Za-z])");
    private static final Pattern GROUPED_NUMBER = Pattern.compile(
            "(?<![0-9.,])([$₩€£¥]?)(\\d{1,3}(?:,\\d{3})+)(?![0-9])");

    private static synchronized Translator getTranslator(String source, String target) {
        String key = source + ">" + target;
        Translator existing = TRANSLATORS.get(key);
        if (existing != null) return existing;
        String src = TranslateLanguage.fromLanguageTag(source);
        String tgt = TranslateLanguage.fromLanguageTag(target);
        if (src == null || tgt == null) return null;
        Translator translator = Translation.getClient(new TranslatorOptions.Builder()
                .setSourceLanguage(src)
                .setTargetLanguage(tgt)
                .build());
        TRANSLATORS.put(key, translator);
        return translator;
    }

    // Turns compact figures like "500k" / "1.2M" / "$500k" into local units ("50만", "120만", "50만 달러").
    static String localizeNumbers(String text, String targetOpt) {
        if (text == null || text.isEmpty()) return text;
        String target = LanguageUtil.normalize(targetOpt);
        boolean ko = "ko".equals(target);
        boolean ja = "ja".equals(target);
        boolean zh = "zh".equals(target);
        if (!ko && !ja && !zh) return text;

        Matcher compact = COMPACT_NUMBER.matcher(text);
        StringBuffer first = new StringBuffer();
        while (compact.find()) {
            String currency = compact.group(1);
            double base;
            try {
                base = Double.parseDouble(compact.group(2).replace(",", ""));
            } catch (NumberFormatException e) {
                compact.appendReplacement(first, Matcher.quoteReplacement(compact.group(0)));
                continue;
            }
            char unit = Character.toLowerCase(compact.group(3).charAt(0));
            double multiplier = unit == 'k' ? 1e3 : unit == 'm' ? 1e6 : unit == 'b' ? 1e9 : 1e12;
            compact.appendReplacement(first, Matcher.quoteReplacement(
                    formatLocal(base * multiplier, currency, ko, ja, zh)));
        }
        compact.appendTail(first);

        String step = first.toString();
        Matcher grouped = GROUPED_NUMBER.matcher(step);
        StringBuffer second = new StringBuffer();
        while (grouped.find()) {
            String currency = grouped.group(1);
            double value;
            try {
                value = Double.parseDouble(grouped.group(2).replace(",", ""));
            } catch (NumberFormatException e) {
                grouped.appendReplacement(second, Matcher.quoteReplacement(grouped.group(0)));
                continue;
            }
            if (value < 10000) {
                grouped.appendReplacement(second, Matcher.quoteReplacement(grouped.group(0)));
                continue;
            }
            grouped.appendReplacement(second, Matcher.quoteReplacement(formatLocal(value, currency, ko, ja, zh)));
        }
        grouped.appendTail(second);
        return second.toString();
    }

    private static String formatLocal(double value, String currency, boolean ko, boolean ja, boolean zh) {
        String[] units = ko ? new String[]{"조", "억", "만"}
                : ja ? new String[]{"兆", "億", "万"}
                : new String[]{"兆", "亿", "万"};
        double[] divisors = {1e12, 1e8, 1e4};
        String body;
        if (value < 10000) {
            body = trimNumber(value);
        } else {
            int idx = 0;
            while (idx < divisors.length - 1 && value < divisors[idx]) idx++;
            body = trimNumber(value / divisors[idx]) + units[idx];
        }
        if (currency == null || currency.isEmpty()) return body;
        String label = currencyLabel(currency, ko, ja, zh);
        if (label.isEmpty()) return body;
        return ko ? body + " " + label : body + label;
    }

    private static String trimNumber(double value) {
        String s = String.format(Locale.US, "%.2f", value);
        if (s.indexOf('.') >= 0) {
            s = s.replaceAll("0+$", "");
            if (s.endsWith(".")) s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private static String currencyLabel(String symbol, boolean ko, boolean ja, boolean zh) {
        if ("$".equals(symbol)) return ko ? "달러" : zh ? "美元" : "ドル";
        if ("₩".equals(symbol)) return ko ? "원" : zh ? "韩元" : "ウォン";
        if ("€".equals(symbol)) return ko ? "유로" : zh ? "欧元" : "ユーロ";
        if ("£".equals(symbol)) return ko ? "파운드" : zh ? "英镑" : "ポンド";
        if ("¥".equals(symbol)) return ko ? "엔" : zh ? "元" : "円";
        return "";
    }

    static void translate(final String text, String sourceOpt, final String targetOpt, final Callback cb) {
        if (text == null || text.trim().isEmpty()) {
            cb.onResult(text == null ? "" : text, sourceOpt, null);
            return;
        }
        final String target = LanguageUtil.normalize(targetOpt);
        String source;
        if (sourceOpt == null || sourceOpt.isEmpty() || "auto".equalsIgnoreCase(sourceOpt)) {
            source = LanguageUtil.detect(text, "en");
        } else {
            source = LanguageUtil.normalize(sourceOpt);
        }
        if (source == null) {
            cb.onResult(null, null, "언어를 감지하지 못했어요.");
            return;
        }
        if (source.equals(target)) {
            cb.onResult(text, source, null);
            return;
        }
        if (!LanguageUtil.isSupported(source) || !LanguageUtil.isSupported(target)) {
            cb.onResult(null, source, "지원하지 않는 언어예요: " + source + " → " + target);
            return;
        }
        final Translator translator = getTranslator(source, target);
        if (translator == null) {
            cb.onResult(null, source, "번역 모델을 준비하지 못했어요.");
            return;
        }
        final String finalSource = source;
        DownloadConditions conditions = new DownloadConditions.Builder().build();
        translator.downloadModelIfNeeded(conditions)
                .addOnSuccessListener(v -> translator.translate(text)
                        .addOnSuccessListener(t -> cb.onResult(localizeNumbers(t, target), finalSource, null))
                        .addOnFailureListener(e -> cb.onResult(null, finalSource, "번역에 실패했어요.")))
                .addOnFailureListener(e -> cb.onResult(null, finalSource, "번역 모델을 내려받지 못했어요. 인터넷 연결을 확인해 주세요."));
    }
}
