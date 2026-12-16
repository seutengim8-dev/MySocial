package com.seutengim8.mysocial;

import android.content.Context;
import android.content.SharedPreferences;

final class AssistantPrefs {
    private AssistantPrefs() {}

    static final String NAME = "sns_assistant";
    static final String KEY_MY_LANG = "myLang";
    static final String KEY_PARTNER_LANG = "partnerLang";
    static final String KEY_ARRIVAL_LANG = "arrivalLang";
    static final String KEY_ALLOW_OTHER_APPS = "allowOtherApps";
    static final String KEY_AUTO_TRANSLATE = "autoTranslate";
    static final String KEY_TRANSLATE_ALL = "translateAll";
    static final String KEY_TTS = "tts";
    static final String KEY_TONE_WARN = "toneWarn";

    static SharedPreferences get(Context c) {
        return c.getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }

    static String myLang(Context c) {
        return LanguageUtil.normalize(get(c).getString(KEY_MY_LANG, "ko"));
    }

    static String partnerLang(Context c) {
        return LanguageUtil.normalize(get(c).getString(KEY_PARTNER_LANG, "en"));
    }

    static String arrivalLang(Context c) {
        return LanguageUtil.normalize(get(c).getString(KEY_ARRIVAL_LANG, "ko"));
    }

    static boolean allowOtherApps(Context c) {
        return get(c).getBoolean(KEY_ALLOW_OTHER_APPS, false);
    }

    static boolean autoTranslate(Context c) {
        return get(c).getBoolean(KEY_AUTO_TRANSLATE, true);
    }

    static boolean translateAll(Context c) {
        return get(c).getBoolean(KEY_TRANSLATE_ALL, true);
    }

    static boolean tts(Context c) {
        return get(c).getBoolean(KEY_TTS, true);
    }

    static boolean toneWarn(Context c) {
        return get(c).getBoolean(KEY_TONE_WARN, true);
    }
}
