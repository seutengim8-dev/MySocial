package com.seutengim8.mysocial;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

final class ChatLog {
    private ChatLog() {}

    static final class Entry {
        long t;
        String pkg;
        String conv;
        String text;
        boolean fromMe;
        boolean approx;
    }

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

    static synchronized void add(Context c, long time, String pkg, String conv, String text, boolean fromMe, boolean approx) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray arr = read(sp);
        try {
            JSONObject o = new JSONObject();
            o.put("t", time);
            o.put("pkg", pkg == null ? "" : pkg);
            o.put("conv", conv == null ? "" : conv);
            o.put("text", text == null ? "" : text);
            o.put("fromMe", fromMe);
            o.put("approx", approx);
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

    static synchronized List<Entry> recent(Context c, String conv, int limit) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray arr = read(sp);
        List<Entry> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            String entryConv = o.optString("conv");
            if (conv != null && !conv.isEmpty() && !conv.equals(entryConv)) continue;
            Entry e = new Entry();
            e.t = o.optLong("t");
            e.pkg = o.optString("pkg");
            e.conv = entryConv;
            e.text = o.optString("text");
            e.fromMe = o.optBoolean("fromMe");
            e.approx = o.optBoolean("approx", false);
            out.add(e);
        }
        int keep = Math.max(1, limit);
        if (out.size() > keep) {
            out = new ArrayList<>(out.subList(out.size() - keep, out.size()));
        }
        return out;
    }

    static synchronized void clear(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply();
    }
}
