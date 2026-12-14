package com.seutengim8.mysocial;

import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;

import java.util.HashMap;
import java.util.Map;

final class TranslationHelper {
    private TranslationHelper() {}

    interface Callback {
        void onResult(String translated, String sourceLang, String error);
    }

    private static final Map<String, Translator> TRANSLATORS = new HashMap<>();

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
                        .addOnSuccessListener(t -> cb.onResult(t, finalSource, null))
                        .addOnFailureListener(e -> cb.onResult(null, finalSource, "번역에 실패했어요.")))
                .addOnFailureListener(e -> cb.onResult(null, finalSource, "번역 모델을 내려받지 못했어요. 인터넷 연결을 확인해 주세요."));
    }
}
