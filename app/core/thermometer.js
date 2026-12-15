(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.MS = root.MS || {};
    root.MS.thermometer = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const tone = typeof module === "object" && module.exports ? require("./tone.js") : root.MS && root.MS.tone;

  const WARM_WORDS = /사랑|고마워|고맙|좋아|행복|귀여|멋져|멋있|최고|재밌|재미있|즐거|웃겨|다행|잘했|축하|보고\s*싶|생각나|예뻐|짱|굿|러브|ありがとう|嬉しい|好き|素敵|楽しい|thanks|thank you|love|nice|great|happy|cute|fun|miss you|awesome|good job/gi;
  const COLD_WORDS = /싫어|짜증|화나|귀찮|피곤|바빠|나중에|됐어|상관\s*마|상관없|필요\s*없|그만해|최악|별로|알아서|嫌い|うるさい|疲れた|最悪|讨厌|烦死|别烦我|hate|annoyed|whatever|don't care|stop it/gi;
  const NEG_BEFORE = /(?:안|못|별로|전혀|그닥|그리|딱히|not|never|no|don't|dont)\s*$/i;
  const NEG_AFTER = /^\s*(?:하[지지]\s*않|지\s*않|않|안\s*[해돼되]|아니|아냐|아닌|없|not\b|n't\b)/i;
  const EMOJI_RE = /\p{Extended_Pictographic}/gu;
  const LAUGH_RE = /ㅋ{2,}|ㅎ{2,}|ㅠ{2,}|😂|🤣|😭/g;
  const QUESTION_RE = /[?？]|(?:뭐|왜|어디|언제|어떻게|어때|할래|있어|없어|맞아|괜찮아|알려줘|말해줘)\s*[.!~]*$/m;

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function countMatches(text, re) {
    const m = text.match(re);
    return m ? m.length : 0;
  }

  function isNegated(text, start, end) {
    const before = text.slice(Math.max(0, start - 6), start);
    const after = text.slice(end, Math.min(text.length, end + 6));
    return NEG_BEFORE.test(before) || NEG_AFTER.test(after);
  }

  function countWarmMatches(text) {
    const re = new RegExp(WARM_WORDS.source, WARM_WORDS.flags);
    let n = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!isNegated(text, m.index, m.index + m[0].length)) n += 1;
      if (m[0].length === 0) re.lastIndex += 1;
    }
    return n;
  }

  function median(list) {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function average(list) {
    if (!list.length) return 0;
    return list.reduce((a, b) => a + b, 0) / list.length;
  }

  function normalizeMessages(messages) {
    const list = Array.isArray(messages) ? messages : [];
    const out = [];
    for (const m of list) {
      if (!m) continue;
      const text = String(m.text == null ? "" : m.text).trim();
      if (!text) continue;
      const atNum = Number(m.at);
      out.push({
        fromMe: m.fromMe === true,
        text,
        at: Number.isFinite(atNum) && atNum > 0 ? atNum : null,
        approx: m.approx === true
      });
    }
    return out;
  }

  function tempMeta(temp) {
    if (temp <= 25) return { label: "차가움", icon: "🧊" };
    if (temp <= 45) return { label: "서늘함", icon: "❄️" };
    if (temp <= 60) return { label: "미지근함", icon: "🌤️" };
    if (temp <= 78) return { label: "따뜻함", icon: "☀️" };
    return { label: "뜨거움", icon: "🔥" };
  }

  function confidenceText(level) {
    if (level === "high") return "높음";
    if (level === "medium") return "보통";
    return "낮음";
  }

  function analyzeRelationship(rawMessages) {
    const messages = normalizeMessages(rawMessages);
    const total = messages.length;
    if (total === 0) {
      return {
        temperature: 50,
        ...tempMeta(50),
        confidence: "low",
        confidenceText: "낮음",
        total: 0,
        summary: "대화 내용이 없어요. 문장을 붙여넣거나 최근 감지 대화를 불러와 주세요.",
        factors: [],
        advice: ["예: \"나: 오늘 뭐 했어?\" / \"상대: 그냥 집에 있었어 😊\" 형식으로 붙여넣어 보세요."]
      };
    }

    const me = messages.filter((m) => m.fromMe);
    const other = messages.filter((m) => !m.fromMe);
    const mine = me.length;
    const theirs = other.length;
    const hasAnyTime = messages.some((m) => m.at != null);
    const anyApprox = messages.some((m) => m.approx);
    const hasTimestamps = !anyApprox && hasAnyTime && messages.every((m) => m.at != null);

    const balanceRatio = mine && theirs ? Math.min(mine, theirs) / Math.max(mine, theirs) : total < 4 ? 0.5 : 0;
    const avgLenMe = mine ? average(me.map((m) => m.text.length)) : 0;
    const avgLenOther = theirs ? average(other.map((m) => m.text.length)) : 0;
    const lengthRatio = avgLenMe && avgLenOther ? Math.min(avgLenMe, avgLenOther) / Math.max(avgLenMe, avgLenOther) : 0.5;

    const questionCount = messages.filter((m) => QUESTION_RE.test(m.text)).length;
    const qRatio = questionCount / total;
    const warmHits = messages.reduce((sum, m) => sum + countWarmMatches(m.text), 0);
    const coldHits = messages.reduce((sum, m) => sum + countMatches(m.text, COLD_WORDS), 0);
    const emojiHits = messages.reduce((sum, m) => sum + countMatches(m.text, EMOJI_RE), 0);
    const laughHits = messages.reduce((sum, m) => sum + countMatches(m.text, LAUGH_RE), 0);
    const harshAvg = tone ? average(messages.map((m) => tone.harshScore(m.text))) : 0;

    const warmRate = warmHits / total;
    const coldRate = coldHits / total;

    let mineMedianReply = null;
    let otherMedianReply = null;
    let sessions = 0;
    let meStarts = 0;
    if (hasTimestamps) {
      const mineDelays = [];
      const otherDelays = [];
      for (let i = 1; i < total; i += 1) {
        const prev = messages[i - 1];
        const cur = messages[i];
        const gap = cur.at - prev.at;
        if (gap < 0) continue;
        if (prev.fromMe !== cur.fromMe) {
          const minutes = gap / 60000;
          if (minutes <= 24 * 60) {
            if (cur.fromMe) mineDelays.push(minutes);
            else otherDelays.push(minutes);
          }
        }
        if (gap >= 180 * 60000) {
          sessions += 1;
          if (cur.fromMe) meStarts += 1;
        }
      }
      sessions += 1;
      if (messages[0].fromMe) meStarts += 1;
      mineMedianReply = median(mineDelays);
      otherMedianReply = median(otherDelays);
    }

    const impacts = {};

    impacts.balance = clamp((balanceRatio - 0.5) * 20, -10, 10);
    impacts.length = clamp((lengthRatio - 0.5) * 8, -4, 4);
    impacts.questions = clamp(qRatio * 24, 0, 8);
    impacts.warm = clamp(warmRate * 30, 0, 10);
    impacts.emoji = clamp(((emojiHits + laughHits * 0.5) / total) * 10, 0, 8);
    const friendlyShare = Math.min(1, (warmHits + laughHits) / total);
    impacts.harsh = -clamp(harshAvg * 0.15, 0, 14) * (1 - 0.5 * friendlyShare);
    impacts.cold = -clamp(coldRate * 15, 0, 8);

    let latencyImpact = 0;
    let latencyDetail = anyApprox
      ? "화면에서 감지한 시각이라 답장 속도는 반영하지 않았어요."
      : "시간 정보가 없어 반영하지 않았어요.";
    const replySamples = [mineMedianReply, otherMedianReply].filter((v) => v != null);
    if (hasTimestamps && replySamples.length) {
      const medianReply = average(replySamples);
      if (medianReply < 5) latencyImpact = 8;
      else if (medianReply < 30) latencyImpact = 5;
      else if (medianReply < 120) latencyImpact = 1;
      else if (medianReply < 360) latencyImpact = -3;
      else latencyImpact = -8;
      latencyDetail = `중간 응답 시간 약 ${Math.round(medianReply)}분`;
    }
    impacts.latency = latencyImpact;

    let startImpact = 0;
    let startDetail = anyApprox
      ? "화면에서 감지한 시각이라 대화 시작은 반영하지 않았어요."
      : "시간 정보가 없어 반영하지 않았어요.";
    let meStartShare = 0.5;
    if (hasTimestamps && sessions >= 2) {
      meStartShare = meStarts / sessions;
      startImpact = clamp((0.5 - Math.abs(meStartShare - 0.5)) * 8, -4, 4);
      startDetail = `대화 시작 ${sessions}번 중 내가 ${meStarts}번`;
    } else if (hasTimestamps) {
      startDetail = "대화가 짧아 시작 비율은 반영하지 않았어요.";
    }
    impacts.start = startImpact;

    let raw = 50;
    for (const key of Object.keys(impacts)) raw += impacts[key];
    raw = clamp(raw, 0, 100);
    const shrink = total < 4 ? total / 4 : 1;
    const temperature = Math.round(clamp(50 + (raw - 50) * shrink, 0, 100));

    const confidence = total >= 24 && hasTimestamps ? "high" : total >= 8 ? "medium" : "low";
    const meta = tempMeta(temperature);

    const factors = [
      {
        id: "balance",
        label: "대화 균형",
        impact: Math.round(impacts.balance),
        detail: `나 ${mine}개 · 상대 ${theirs}개 (균형 ${Math.round(balanceRatio * 100)}%)`
      },
      {
        id: "questions",
        label: "질문·관심",
        impact: Math.round(impacts.questions),
        detail: `질문 ${questionCount}개 (전체의 ${Math.round(qRatio * 100)}%)`
      },
      {
        id: "warm",
        label: "따뜻한 표현",
        impact: Math.round(impacts.warm),
        detail: `긍정 표현 ${warmHits}회 · 이모지/웃음 ${emojiHits + laughHits}회`
      },
      {
        id: "harsh",
        label: "날카로운 표현",
        impact: Math.round(impacts.harsh),
        detail: `문장별 톤 위험도 평균 ${Math.round(harshAvg)}점`
      },
      {
        id: "cold",
        label: "차가운 표현",
        impact: Math.round(impacts.cold),
        detail: `싫어·짜증·바빠 등 ${coldHits}회`
      },
      {
        id: "latency",
        label: "답장 속도",
        impact: Math.round(impacts.latency),
        detail: latencyDetail
      },
      {
        id: "start",
        label: "대화 시작",
        impact: Math.round(impacts.start),
        detail: startDetail
      }
    ];

    const advice = [];
    if (impacts.harsh < -5) advice.push("날카롭게 들릴 수 있는 표현이 많아요. 보내기 전에 톤 검사를 한 번 거쳐 보세요.");
    if (impacts.cold < -3) advice.push("싫어·짜증·바빠 같은 차가운 표현이 눈에 띄어요. 짧게라도 다정한 한마디를 더해 보세요.");
    if (impacts.balance < -2) advice.push("한쪽이 많이 말하는 편이에요. 상대에게도 질문을 건네 보세요.");
    if (impacts.questions < 2) advice.push("질문이 적어요. 상대 관심사나 안부를 물어보면 온도가 올라가요.");
    if (impacts.latency < 0) advice.push("답장이 늦어지는 편이에요. 바쁘면 \"조금 이따 답할게\"라고 먼저 알려 주세요.");
    if (impacts.warm < 3) advice.push("고마워·좋아 같은 따뜻한 표현을 한 번 더 넣어 보세요.");
    if (impacts.length < -1 || impacts.emoji < 1) advice.push("이모지나 웃음 표현을 조금 더하면 대화가 한결 부드러워져요.");
    if (!advice.length) advice.push("지금 대화 흐름이 좋아요. 지금처럼 관심을 표현해 보세요.");

    const summary =
      total < 4
        ? "대화가 적어 정확도가 낮아요. 조금 더 모아서 다시 측정해 보세요."
        : `메시지 ${total}개 기준 · 상대가 대화를 시작한 비율 ${hasTimestamps && sessions >= 2 ? Math.round((1 - meStartShare) * 100) : 50}%`;

    return {
      temperature,
      label: meta.label,
      icon: meta.icon,
      level: confidence,
      confidence,
      confidenceText: confidenceText(confidence),
      total,
      summary,
      factors,
      advice
    };
  }

  function parseChatLog(input, opts) {
    const myNames = new Set(
      ((opts && opts.myNames) || ["나", "me", "myself", "내가", "나(나)", "본인"]).map((s) => String(s).toLowerCase())
    );
    const lines = String(input == null ? "" : input).split(/\r?\n/);
    const out = [];
    let prevMinutes = null;
    let dayOffset = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      let rest = line;
      let at = null;
      const tm = rest.match(/^\[?(\d{1,2}):(\d{2})(?::\d{2})?\]?\s*/);
      if (tm) {
        const minutes = Number(tm[1]) * 60 + Number(tm[2]);
        if (prevMinutes != null && minutes + dayOffset * 1440 < prevMinutes) dayOffset += 1;
        prevMinutes = minutes + dayOffset * 1440;
        at = prevMinutes * 60000;
        rest = rest.slice(tm[0].length).trim();
      }
      if (!rest) continue;
      const sm = rest.match(/^([^:：\n]{1,16})\s*[:：]\s*(.+)$/);
      let fromMe = false;
      let body = rest;
      if (sm) {
        const speaker = sm[1].trim();
        fromMe = myNames.has(speaker.toLowerCase());
        body = sm[2].trim();
      }
      if (!body) continue;
      out.push(at == null ? { fromMe, text: body } : { fromMe, text: body, at });
    }
    return out;
  }

  return { analyzeRelationship, parseChatLog };
});
