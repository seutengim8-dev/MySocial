package com.seutengim8.mysocial;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

final class ChatLog {
    private ChatLog() {}

    private static final String PREFS = "sns_chat_log";
    private static final String KEY = "entries";
    private static final int MAX_ENTRIES = 400;

    private static JSONArray read(SharedPreferences sp) {
        try {
            return new JSONArray(sp.getString(KEY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static synchronized void add(Context c, long time, String pkg, String text, boolean fromMe) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray arr = read(sp);
        try {
            JSONObject o = new JSONObject();
            o.put("t", time);
            o.put("pkg", pkg == null ? "" : pkg);
            o.put("text", text == null ? "" : text);
            o.put("fromMe", fromMe);
            arr.put(o);
        } catch (Exception ignored) {
            // skip malformed entry
        }
        while (arr.length() > MAX_ENTRIES) arr.remove(0);
        sp.edit().putString(KEY, arr.toString()).apply();
    }

    static synchronized String listJson(Context c) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return read(sp).toString();
    }

    static synchronized void clear(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply();
    }
}
