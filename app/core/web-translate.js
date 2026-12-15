(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.MS = root.MS || {};
    root.MS.webTranslate = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const langs = root.MS && root.MS.languages ? root.MS.languages : require("./languages.js");
  const API_ALIASES = {
    zh: ["zh", "zh-Hans", "zh-CN"],
    pt: ["pt", "pt-PT", "pt-BR"]
  };
  const translators = new Map();
  const COMPACT_NUMBER = /(?<![0-9.,])([$₩€£¥]?)\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmMbBtT])(?![A-Za-z])/g;
  const GROUPED_NUMBER = /(?<![0-9.,])([$₩€£¥]?)(\d{1,3}(?:,\d{3})+)(?![0-9])/g;

  function trimNumber(value) {
    let s = value.toFixed(2);
    if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s;
  }

  function currencyLabel(symbol, ko, ja, zh) {
    if (symbol === "$") return ko ? "달러" : zh ? "美元" : "ドル";
    if (symbol === "₩") return ko ? "원" : zh ? "韩元" : "ウォン";
    if (symbol === "€") return ko ? "유로" : zh ? "欧元" : "ユーロ";
    if (symbol === "£") return ko ? "파운드" : zh ? "英镑" : "ポンド";
    if (symbol === "¥") return ko ? "엔" : zh ? "元" : "円";
    return "";
  }

  function formatLocal(value, currency, ko, ja, zh) {
    const units = ko ? ["조", "억", "만"] : ja ? ["兆", "億", "万"] : ["兆", "亿", "万"];
    const divisors = [1e12, 1e8, 1e4];
    let body;
    if (value < 10000) {
      body = trimNumber(value);
    } else {
      let idx = 0;
      while (idx < divisors.length - 1 && value < divisors[idx]) idx += 1;
      body = trimNumber(value / divisors[idx]) + units[idx];
    }
    if (!currency) return body;
    const label = currencyLabel(currency, ko, ja, zh);
    if (!label) return body;
    return ko ? `${body} ${label}` : `${body}${label}`;
  }

  function localizeNumbers(input, targetOpt) {
    const text = String(input == null ? "" : input);
    if (!text) return text;
    const target = langs.normalize(targetOpt);
    const ko = target === "ko";
    const ja = target === "ja";
    const zh = target === "zh";
    if (!ko && !ja && !zh) return text;
    const first = text.replace(COMPACT_NUMBER, (all, currency, raw, unitRaw) => {
      const base = Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(base)) return all;
      const unit = String(unitRaw).toLowerCase();
      const multiplier = unit === "k" ? 1e3 : unit === "m" ? 1e6 : unit === "b" ? 1e9 : 1e12;
      return formatLocal(base * multiplier, currency, ko, ja, zh);
    });
    return first.replace(GROUPED_NUMBER, (all, currency, raw) => {
      const value = Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(value) || value < 10000) return all;
      return formatLocal(value, currency, ko, ja, zh);
    });
  }

  function translatorApi() {
    const api = root.Translator;
    return api && typeof api.create === "function" && typeof api.availability === "function" ? api : null;
  }

  function isSupported() {
    return !!translatorApi();
  }

  function candidatePairs(source, target) {
    const sources = API_ALIASES[source] || [source];
    const targets = API_ALIASES[target] || [target];
    const pairs = [];
    for (const s of sources) for (const t of targets) pairs.push([s, t]);
    return pairs;
  }

  async function resolvePair(api, source, target) {
    for (const [s, t] of candidatePairs(source, target)) {
      try {
        const availability = await api.availability({ sourceLanguage: s, targetLanguage: t });
        if (availability === "available" || availability === "downloadable" || availability === "downloading") {
          return { s, t };
        }
      } catch (e) {
        // try next alias pair
      }
    }
    return null;
  }

  function langLabel(code) {
    const entry = langs.byCode(code);
    return entry ? entry.name : code;
  }

  async function translate(options) {
    const text = String((options && options.text) || "").trim();
    const target = langs.normalize(options && options.target);
    let source = langs.normalize(options && options.source);
    if (!text) return { text: "", sourceLang: source, targetLang: target, skipped: true };
    if (!target) throw new Error("번역할 언어를 선택해 주세요.");
    if (!source || source === "auto") {
      source = langs.detectLanguage(text, { latinDefault: "en" }) || "en";
    }
    if (source === target) return { text, sourceLang: source, targetLang: target, skipped: true };
    const api = translatorApi();
    if (!api) {
      throw new Error("PC 브라우저 내장 번역을 사용할 수 없어요. 최신 Chrome·Edge에서 열거나, Android·iOS MySocial 앱을 사용해 주세요.");
    }
    const pair = await resolvePair(api, source, target);
    if (!pair) {
      throw new Error(`${langLabel(source)} → ${langLabel(target)} 번역은 이 브라우저의 내장 번역에서 지원하지 않아요.`);
    }
    const key = pair.s + ">" + pair.t;
    let translator = translators.get(key);
    if (!translator) {
      try {
        translator = await api.create({
          sourceLanguage: pair.s,
          targetLanguage: pair.t,
          monitor(m) {
            if (!options || typeof options.onProgress !== "function") return;
            m.addEventListener("downloadprogress", (event) => {
              try {
                options.onProgress(Math.max(0, Math.min(1, Number(event.loaded) || 0)));
              } catch (e) {
                // progress display is optional
              }
            });
          }
        });
      } catch (e) {
        if (e && e.name === "NotAllowedError") throw new Error("번역 모델 다운로드가 허용되지 않았어요. 브라우저 권한을 확인해 주세요.");
        if (e && e.name === "AbortError") throw new Error("번역 모델 다운로드가 중단됐어요. 다시 시도해 주세요.");
        throw new Error((e && e.message) || "브라우저 내장 번역 모델을 준비하지 못했어요.");
      }
      translators.set(key, translator);
    }
    let out;
    try {
      out = await translator.translate(text);
    } catch (e) {
      throw new Error((e && e.message) || "브라우저 내장 번역에 실패했어요.");
    }
    return { text: localizeNumbers(out, target), sourceLang: source, targetLang: target, skipped: false };
  }

  return { isSupported, translate, localizeNumbers };
});
