package com.seutengim8.mysocial;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class RealtimeAnalyzer {
    private RealtimeAnalyzer() {}

    static final class ToneResult {
        final String level;
        final int score;
        final String label;
        final String suggestion;
        final String softened;

        ToneResult(String level, int score, String label, String suggestion, String softened) {
            this.level = level;
            this.score = score;
            this.label = label;
            this.suggestion = suggestion;
            this.softened = softened;
        }
    }

    static final class TempResult {
        final int temperature;
        final String icon;
        final String label;
        final String confidence;

        TempResult(int temperature, String icon, String label, String confidence) {
            this.temperature = temperature;
            this.icon = icon;
            this.label = label;
            this.confidence = confidence;
        }
    }

    private static final class Category {
        final String label;
        final int weight;
        final Pattern[] patterns;
        final String suggestion;

        Category(String label, int weight, String suggestion, String... regexes) {
            this.label = label;
            this.weight = weight;
            this.suggestion = suggestion;
            this.patterns = new Pattern[regexes.length];
            for (int i = 0; i < regexes.length; i++) {
                this.patterns[i] = Pattern.compile(regexes[i], Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
            }
        }
    }

    private static final Category[] CATEGORIES = new Category[] {
            new Category(
                    "모욕·비하 표현",
                    46,
                    "상대를 평가하는 표현을 빼고, 내가 느낀 점만 말해 보세요. 예: \"그 말은 조금 서운했어.\"",
                    "멍청|바보|등신|한심|쓸모없|쓰레기|틀딱|급식충|맘충|김치녀|정신병|제정신|재수없|극혐|꺼져|닥쳐|뒤져|사라져",
                    "(?<![가-힣])한남(?![가-힣])",
                    "(?<![가-힣])죽어(?![가-힣])",
                    "\\b(stupid|idiot|moron|loser|shut up|hate you|dumb|stfu|kill yourself|you suck|freak)\\b",
                    "ばか|バカ|アホ|あほ|死ね|しね|消えろ|うざい|ウザい|きもい|キモい|だまれ|黙れ|クソ|くそ",
                    "笨蛋|白痴|傻瓜|蠢货|智障|去死|闭嘴|滚开|废物|垃圾"),
            new Category(
                    "비난·단정 표현",
                    30,
                    "\"너는 항상\" 같은 단정 대신 구체적인 상황과 부탁을 말해 보세요. 예: \"어제 답이 늦어서 기다렸어.\"",
                    "항상\\s*그래|맨날|또\\s*그래|너\\s*때문|네\\s*탓|당연하(?:잖|지)|뻔한\\s*소리|니가\\s*뭐|네가\\s*뭐|너나\\s*잘|알아서\\s*해|책임져|각오|정신\\s*차려|똑바로\\s*해",
                    "\\b(you always|you never|your fault|whatever|nobody cares|your problem)\\b",
                    "お前のせい|いつもそう|全部お前のせい",
                    "都怪你|你总是|你从来不|关我什么事"),
            new Category(
                    "명령·압박 어투",
                    22,
                    "\"~해라\" 대신 \"~해 주면 좋겠어\"처럼 부탁하는 형태로 바꿔 보세요.",
                    "(?:^|[\\s.!?])(?:당장|즉시|빨리\\s*해|하지\\s*마|그만해|조용히\\s*해|말\\s*돌려|해라|와라|가라|마라)(?=$|[\\s.!?])",
                    "\\b(stop it|do it now|right now|get lost)\\b",
                    "今すぐ|やめろ|止めろ|早くしろ|出て行け",
                    "你给我|快点做|立刻做|不许"),
            new Category(
                    "비꼼·조롱 신호",
                    14,
                    "\"어쩌라고\", \"잘났다\" 같은 표현은 비꼬는 느낌을 줄 수 있어요.",
                    "어쩌라고|잘났다|대단하시다|참\\s*잘났"),
            new Category(
                    "과한 강조 (!!!, ???)",
                    12,
                    "느낌표와 물음표는 하나면 충분해요.",
                    "[!?]{3,}|[！？]{3,}")
    };

    private static final String[] REWRITE_FROM = new String[] {
            "해라(?=[\\s.!?~]|$)",
            "하지\\s*마(?=[\\s.!?~]|$)"
    };
    private static final String[] REWRITE_TO = new String[] {
            "해 줘",
            "하지 말아 줘"
    };

    private static final Pattern MULTI_PUNCT = Pattern.compile("[!?]{2,}|[！？]{2,}");

    static ToneResult analyzeTone(String input) {
        String trimmed = input == null ? "" : input.trim();
        if (trimmed.isEmpty()) {
            return new ToneResult("safe", 0, "", "", "");
        }
        int score = 0;
        String topLabel = "";
        String topSuggestion = "";
        for (Category cat : CATEGORIES) {
            Set<String> uniq = new LinkedHashSet<>();
            for (Pattern p : cat.patterns) {
                Matcher m = p.matcher(trimmed);
                while (m.find()) {
                    String hit = m.group() == null ? "" : m.group().trim();
                    if (!hit.isEmpty()) uniq.add(hit);
                }
            }
            if (!uniq.isEmpty()) {
                score += cat.weight + Math.min(uniq.size() - 1, 3) * 4;
                if (topLabel.isEmpty()) {
                    topLabel = cat.label;
                    topSuggestion = cat.suggestion;
                }
            }
        }
        if (allCapsRatio(trimmed) > 0.7) {
            score += 10;
            if (topLabel.isEmpty()) {
                topLabel = "대문자 과다 사용";
                topSuggestion = "영문은 대문자만으로 쓰면 화난 것처럼 보일 수 있어요.";
            }
        }
        score = Math.min(100, score);
        String level = score >= 45 ? "warning" : score >= 15 ? "caution" : "safe";
        String softened = soften(trimmed);
        if (softened.equals(trimmed)) softened = "";
        return new ToneResult(level, score, topLabel, topSuggestion, softened);
    }

    private static double allCapsRatio(String text) {
        int letters = 0;
        int upper = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')) {
                letters++;
                if (c >= 'A' && c <= 'Z') upper++;
            }
        }
        if (letters < 8) return 0;
        return upper / (double) letters;
    }

    private static String soften(String text) {
        String out = text;
        for (int i = 0; i < REWRITE_FROM.length; i++) {
            out = Pattern.compile(REWRITE_FROM[i]).matcher(out).replaceAll(Matcher.quoteReplacement(REWRITE_TO[i]));
        }
        out = replaceWithFirst(MULTI_PUNCT, out);
        return out;
    }

    private static String replaceWithFirst(Pattern pattern, String text) {
        Matcher m = pattern.matcher(text);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String g = m.group();
            m.appendReplacement(sb, Matcher.quoteReplacement(g.substring(0, 1)));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    // ---------- relationship thermometer ----------

    private static final Pattern WARM_WORDS = Pattern.compile(
            "사랑|고마워|고맙|좋아|행복|귀여|멋져|멋있|최고|재밌|재미있|즐거|웃겨|다행|잘했|축하|보고\\s*싶|생각나|예뻐|짱|굿|러브|ありがとう|嬉しい|好き|素敵|楽しい|사랑해|thank you|thanks|love|nice|great|happy|cute|fun|miss you|awesome|good job",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern COLD_WORDS = Pattern.compile(
            "싫어|짜증|화나|귀찮|피곤|바빠|나중에|됐어|상관\\s*마|상관없|필요\\s*없|그만해|최악|별로|알아서|嫌い|うるさい|疲れた|最悪|讨厌|烦死|别烦我|hate|annoyed|whatever|don't care|stop it",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern NEG_BEFORE = Pattern.compile(
            "(?:안|못|별로|전혀|그닥|그리|딱히|not|never|no|don't|dont)\\s*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern NEG_AFTER = Pattern.compile(
            "^\\s*(?:하[지지]\\s*않|지\\s*않|않|안\\s*[해돼되]|아니|아냐|아닌|없|not\\b|n't\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern EMOJI_RE = Pattern.compile("[\\uD83C-\\uD83E][\\uDC00-\\uDFFF]|[\\u2600-\\u27BF]");
    private static final Pattern LAUGH_RE = Pattern.compile("ㅋ{2,}|ㅎ{2,}|ㅠ{2,}|\\uD83D\\uDE02|\\uD83E\\uDD23|\\uD83D\\uDE2D");
    private static final Pattern QUESTION_RE = Pattern.compile(
            "[?？]|(?:뭐|왜|어디|언제|어떻게|어때|할래|있어|없어|맞아|괜찮아|알려줘|말해줘)\\s*[.!~]*$",
            Pattern.MULTILINE);

    static TempResult analyzeTemperature(List<ChatLog.Entry> entries) {
        List<ChatLog.Entry> messages = new ArrayList<>();
        if (entries != null) {
            for (ChatLog.Entry e : entries) {
                if (e == null) continue;
                String text = e.text == null ? "" : e.text.trim();
                if (text.isEmpty()) continue;
                ChatLog.Entry copy = new ChatLog.Entry();
                copy.t = e.t;
                copy.pkg = e.pkg;
                copy.conv = e.conv;
                copy.text = text;
                copy.fromMe = e.fromMe;
                copy.approx = e.approx;
                messages.add(copy);
            }
        }
        int total = messages.size();
        if (total == 0) {
            return new TempResult(50, "🌤️", "미지근함", "low");
        }

        int mine = 0;
        int theirs = 0;
        long lenMeSum = 0;
        long lenOtherSum = 0;
        int questionCount = 0;
        int warmHits = 0;
        int coldHits = 0;
        int emojiHits = 0;
        int laughHits = 0;
        double harshSum = 0;
        boolean hasTimestamps = true;
        for (ChatLog.Entry m : messages) {
            if (m.fromMe) {
                mine++;
                lenMeSum += m.text.length();
            } else {
                theirs++;
                lenOtherSum += m.text.length();
            }
            if (QUESTION_RE.matcher(m.text).find()) questionCount++;
            warmHits += countWarmMatches(m.text);
            coldHits += countMatches(COLD_WORDS, m.text);
            emojiHits += countMatches(EMOJI_RE, m.text);
            laughHits += countMatches(LAUGH_RE, m.text);
            harshSum += analyzeTone(m.text).score;
            if (m.t <= 0 || m.approx) hasTimestamps = false;
        }

        double balanceRatio = (mine > 0 && theirs > 0)
                ? Math.min(mine, theirs) / (double) Math.max(mine, theirs)
                : (total < 4 ? 0.5 : 0);
        double avgLenMe = mine > 0 ? lenMeSum / (double) mine : 0;
        double avgLenOther = theirs > 0 ? lenOtherSum / (double) theirs : 0;
        double lengthRatio = (avgLenMe > 0 && avgLenOther > 0)
                ? Math.min(avgLenMe, avgLenOther) / Math.max(avgLenMe, avgLenOther)
                : 0.5;
        double qRatio = questionCount / (double) total;
        double warmRate = warmHits / (double) total;
        double coldRate = coldHits / (double) total;
        double harshAvg = harshSum / (double) total;

        Double mineMedianReply = null;
        Double otherMedianReply = null;
        int sessions = 0;
        int meStarts = 0;
        if (hasTimestamps) {
            List<Double> mineDelays = new ArrayList<>();
            List<Double> otherDelays = new ArrayList<>();
            for (int i = 1; i < total; i++) {
                ChatLog.Entry prev = messages.get(i - 1);
                ChatLog.Entry cur = messages.get(i);
                long gap = cur.t - prev.t;
                if (gap < 0) continue;
                if (prev.fromMe != cur.fromMe) {
                    double minutes = gap / 60000.0;
                    if (minutes <= 24 * 60) {
                        if (cur.fromMe) mineDelays.add(minutes);
                        else otherDelays.add(minutes);
                    }
                }
                if (gap >= 180L * 60000L) {
                    sessions++;
                    if (cur.fromMe) meStarts++;
                }
            }
            sessions++;
            if (messages.get(0).fromMe) meStarts++;
            mineMedianReply = median(mineDelays);
            otherMedianReply = median(otherDelays);
        }

        double balance = clamp((balanceRatio - 0.5) * 20, -10, 10);
        double length = clamp((lengthRatio - 0.5) * 8, -4, 4);
        double questions = clamp(qRatio * 24, 0, 8);
        double warm = clamp(warmRate * 30, 0, 10);
        double emoji = clamp(((emojiHits + laughHits * 0.5) / total) * 10, 0, 8);
        double friendlyShare = Math.min(1.0, (warmHits + laughHits) / (double) total);
        double harsh = -clamp(harshAvg * 0.15, 0, 14) * (1.0 - 0.5 * friendlyShare);
        double cold = -clamp(coldRate * 15, 0, 8);

        double latency = 0;
        List<Double> replySamples = new ArrayList<>();
        if (mineMedianReply != null) replySamples.add(mineMedianReply);
        if (otherMedianReply != null) replySamples.add(otherMedianReply);
        if (hasTimestamps && !replySamples.isEmpty()) {
            double medianReply = average(replySamples);
            if (medianReply < 5) latency = 8;
            else if (medianReply < 30) latency = 5;
            else if (medianReply < 120) latency = 1;
            else if (medianReply < 360) latency = -3;
            else latency = -8;
        }

        double start = 0;
        if (hasTimestamps && sessions >= 2) {
            double meStartShare = meStarts / (double) sessions;
            start = clamp((0.5 - Math.abs(meStartShare - 0.5)) * 8, -4, 4);
        }

        double raw = 50 + balance + length + questions + warm + emoji + harsh + cold + latency + start;
        raw = clamp(raw, 0, 100);
        double shrink = total < 4 ? total / 4.0 : 1;
        int temperature = (int) Math.round(clamp(50 + (raw - 50) * shrink, 0, 100));
        String confidence = total >= 24 && hasTimestamps ? "high" : total >= 8 ? "medium" : "low";
        String[] meta = tempMeta(temperature);
        return new TempResult(temperature, meta[0], meta[1], confidence);
    }

    private static String[] tempMeta(int temp) {
        if (temp <= 25) return new String[] {"🧊", "차가움"};
        if (temp <= 45) return new String[] {"❄️", "서늘함"};
        if (temp <= 60) return new String[] {"🌤️", "미지근함"};
        if (temp <= 78) return new String[] {"☀️", "따뜻함"};
        return new String[] {"🔥", "뜨거움"};
    }

    private static int countMatches(Pattern p, String text) {
        Matcher m = p.matcher(text);
        int n = 0;
        while (m.find()) n++;
        return n;
    }

    private static int countWarmMatches(String text) {
        Matcher m = WARM_WORDS.matcher(text);
        int n = 0;
        while (m.find()) {
            int start = m.start();
            int end = m.end();
            String before = text.substring(Math.max(0, start - 6), start);
            String after = text.substring(end, Math.min(text.length(), end + 6));
            if (NEG_BEFORE.matcher(before).find() || NEG_AFTER.matcher(after).find()) continue;
            n++;
        }
        return n;
    }

    private static double clamp(double n, double lo, double hi) {
        return Math.max(lo, Math.min(hi, n));
    }

    private static double average(List<Double> list) {
        if (list.isEmpty()) return 0;
        double sum = 0;
        for (double v : list) sum += v;
        return sum / list.size();
    }

    private static Double median(List<Double> list) {
        if (list.isEmpty()) return null;
        List<Double> sorted = new ArrayList<>(list);
        Collections.sort(sorted);
        int mid = sorted.size() / 2;
        if (sorted.size() % 2 == 1) return sorted.get(mid);
        return (sorted.get(mid - 1) + sorted.get(mid)) / 2;
    }
}
