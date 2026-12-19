"use strict";

const ENDPOINT = "https://translate.googleapis.com/translate_a/single";
const MAX_CHARS = 1800;
const TIMEOUT_MS = 9000;
const LABELS = {
  ko: "한국어",
  en: "English",
  ja: "日本語",
  zh: "中文",
  "zh-CN": "中文",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  vi: "Tiếng Việt",
  th: "ไทย",
  id: "Bahasa Indonesia",
  ru: "Русский",
  ar: "العربية",
  hi: "हिन्दी",
  pt: "Português",
  it: "Italiano",
  auto: "자동"
};

class TranslateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "TranslateError";
    this.code = code;
  }
}

function label(code) {
  return LABELS[code] || (code ? String(code).toUpperCase() : "자동");
}

function pickTarget(text) {
  return /[\uAC00-\uD7A3]/.test(text) ? "en" : "ko";
}

async function request(text, target) {
  const url = `${ENDPOINT}?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
  let res;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
        "Accept-Language": "ko,en;q=0.9",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    if (err && err.name === "TimeoutError") {
      throw new TranslateError("TIMEOUT", "번역 서버 응답이 늦어요. 잠시 후 다시 시도해 주세요.");
    }
    throw new TranslateError("NETWORK", "인터넷에 연결되어 있는지 확인해 주세요.");
  }
  if (!res.ok) {
    throw new TranslateError("HTTP_" + res.status, "번역 서버가 응답하지 않아요. 잠시 후 다시 시도해 주세요.");
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new TranslateError("BAD_RESPONSE", "번역 결과를 읽지 못했어요.");
  }
  const translated = (Array.isArray(data && data[0]) ? data[0] : [])
    .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
    .join("")
    .trim();
  if (!translated) throw new TranslateError("EMPTY_RESULT", "번역 결과가 비어 있어요.");
  const detected = (typeof data[2] === "string" && data[2]) || "auto";
  return { translated, detected };
}

async function translateText(input) {
  const text = String(input == null ? "" : input).replace(/\u0000/g, "").trim();
  if (!text) throw new TranslateError("EMPTY", "번역할 문장을 찾지 못했어요. 문장을 선택하거나 복사한 뒤 다시 눌러 주세요.");
  if (text.length > MAX_CHARS) {
    throw new TranslateError("TOO_LONG", `한 번에 ${MAX_CHARS.toLocaleString("ko-KR")}자까지 번역할 수 있어요.`);
  }

  const target = pickTarget(text);
  let result = await request(text, target);
  let finalTarget = target;
  if (result.detected === target) {
    finalTarget = target === "ko" ? "en" : "ko";
    result = await request(text, finalTarget);
  }
  return {
    source: text,
    translated: result.translated,
    detected: result.detected,
    target: finalTarget,
    detectedLabel: label(result.detected),
    targetLabel: label(finalTarget),
    engine: "google"
  };
}

module.exports = { translateText, TranslateError, MAX_CHARS, label };