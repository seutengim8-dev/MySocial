(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.MS = root.MS || {};
    root.MS.tone = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORIES = [
    {
      id: "insult",
      label: "모욕·비하 표현",
      weight: 46,
      patterns: [
        /멍청|바보|등신|한심|쓸모없|쓰레기|틀딱|급식충|맘충|김치녀|정신병|제정신|재수없|극혐|꺼져|닥쳐|뒤져|사라져/gi,
        /(?<![가-힣])한남(?![가-힣])/gi,
        /(?<![가-힣])죽어(?![가-힣])/gi,
        /\b(stupid|idiot|moron|loser|shut up|hate you|dumb|stfu|kill yourself|you suck|freak)\b/gi,
        /ばか|バカ|アホ|あほ|死ね|しね|消えろ|うざい|ウザい|きもい|キモい|だまれ|黙れ|クソ|くそ/gi,
        /笨蛋|白痴|傻瓜|蠢货|智障|去死|闭嘴|滚开|废物|垃圾/gi
      ],
      suggestion: "상대를 평가하는 표현을 빼고, 내가 느낀 점만 말해 보세요. 예: \"그 말은 조금 서운했어.\""
    },
    {
      id: "blame",
      label: "비난·단정 표현",
      weight: 30,
      patterns: [
        /항상\s*그래|맨날|또\s*그래|너\s*때문|네\s*탓|당연하(?:잖|지)|뻔한\s*소리|니가\s*뭐|네가\s*뭐|너나\s*잘|알아서\s*해|책임져|각오|정신\s*차려|똑바로\s*해/gi,
        /\b(you always|you never|your fault|whatever|nobody cares|your problem)\b/gi,
        /お前のせい|いつもそう|全部お前のせい/gi,
        /都怪你|你总是|你从来不|关我什么事/gi
      ],
      suggestion: "\"너는 항상\" 같은 단정 대신 구체적인 상황과 부탁을 말해 보세요. 예: \"어제 답이 늦어서 기다렸어.\""
    },
    {
      id: "command",
      label: "명령·압박 어투",
      weight: 22,
      patterns: [
        /(?:^|[\s.!?])(?:당장|즉시|빨리\s*해|하지\s*마|그만해|조용히\s*해|말\s*돌려|해라|와라|가라|마라)(?=$|[\s.!?])/g,
        /\b(stop it|do it now|right now|get lost)\b/gi,
        /今すぐ|やめろ|止めろ|早くしろ|出て行け/gi,
        /你给我|快点做|立刻做|不许/gi
      ],
      suggestion: "\"~해라\" 대신 \"~해 주면 좋겠어\"처럼 부탁하는 형태로 바꿔 보세요."
    },
    {
      id: "sarcasm",
      label: "비꼼·조롱 신호",
      weight: 14,
      patterns: [/어쩌라고|잘났다|대단하시다|참\s*잘났/gi],
      suggestion: "\"어쩌라고\", \"잘났다\" 같은 표현은 비꼬는 느낌을 줄 수 있어요."
    },
    {
      id: "shouting",
      label: "과한 강조 (!!!, ???)",
      weight: 12,
      patterns: [/[!?]{3,}|[！？]{3,}/g],
      suggestion: "느낌표와 물음표는 하나면 충분해요."
    }
  ];

  const REWRITES = [
    [/해라(?=[\s.!?~]|$)/g, "해 줘"],
    [/하지\s*마(?=[\s.!?~]|$)/g, "하지 말아 줘"],
    [/[!?！？]{2,}/g, (m) => m[0]]
  ];

  function allCapsRatio(text) {
    const letters = text.replace(/[^A-Za-z]/g, "");
    if (letters.length < 8) return 0;
    const upper = (letters.match(/[A-Z]/g) || []).length;
    return upper / letters.length;
  }

  function analyzeTone(input) {
    const text = String(input == null ? "" : input);
    const trimmed = text.trim();
    if (!trimmed) {
      return { level: "safe", score: 0, reasons: [], suggestions: [], softened: "", empty: true };
    }
    const reasons = [];
    let score = 0;
    for (const cat of CATEGORIES) {
      let hits = [];
      for (const re of cat.patterns) {
        re.lastIndex = 0;
        const found = trimmed.match(re);
        if (found) hits = hits.concat(found.map((s) => s.trim()).filter(Boolean));
      }
      if (hits.length) {
        const uniq = [...new Set(hits)];
        score += cat.weight + Math.min(uniq.length - 1, 3) * 4;
        reasons.push({
          id: cat.id,
          label: cat.label,
          weight: cat.weight,
          matches: uniq.slice(0, 4),
          suggestion: cat.suggestion
        });
      }
    }
    if (allCapsRatio(trimmed) > 0.7) {
      score += 10;
      reasons.push({
        id: "caps",
        label: "대문자 과다 사용",
        weight: 10,
        matches: [],
        suggestion: "영문은 대문자만으로 쓰면 화난 것처럼 보일 수 있어요."
      });
    }
    score = Math.min(100, score);
    const level = score >= 45 ? "warning" : score >= 15 ? "caution" : "safe";
    let softened = trimmed;
    for (const [re, rep] of REWRITES) softened = softened.replace(re, rep);
    if (softened === trimmed) softened = "";
    const suggestions = reasons.map((r) => r.suggestion);
    if (level === "safe") suggestions.push("지금 톤은 부드러워요. 그대로 보내도 좋아요.");
    return { level, score, reasons, suggestions, softened, empty: false };
  }

  function harshScore(text) {
    return analyzeTone(text).score;
  }

  return { analyzeTone, harshScore, CATEGORIES };
});
