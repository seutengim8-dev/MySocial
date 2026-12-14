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
    return { text: out, sourceLang: source, targetLang: target, skipped: false };
  }

  return { isSupported, translate };
});
