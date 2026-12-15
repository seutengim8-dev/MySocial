"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const webTranslate = require("../app/core/web-translate.js");

test("브라우저 내장 번역이 없는 환경에서는 안내 오류를 낸다", async () => {
  delete globalThis.Translator;
  assert.equal(webTranslate.isSupported(), false);
  await assert.rejects(
    () => webTranslate.translate({ text: "Hello", source: "auto", target: "ko" }),
    /브라우저 내장 번역/
  );
});

test("같은 언어는 번역을 건너뛴다", async () => {
  const res = await webTranslate.translate({ text: "안녕하세요", source: "ko", target: "ko" });
  assert.equal(res.skipped, true);
  assert.equal(res.text, "안녕하세요");
  assert.equal(res.sourceLang, "ko");
  assert.equal(res.targetLang, "ko");
});

test("Translator API로 자동 감지 번역을 수행한다", async () => {
  globalThis.Translator = {
    availability: async ({ sourceLanguage, targetLanguage }) =>
      sourceLanguage === "en" && targetLanguage === "ko" ? "downloadable" : "unavailable",
    create: async ({ sourceLanguage, targetLanguage, monitor }) => {
      if (monitor) {
        monitor({
          addEventListener(type, handler) {
            if (type === "downloadprogress") handler({ loaded: 1 });
          }
        });
      }
      return { translate: async (text) => `[${sourceLanguage}>${targetLanguage}] ${text}` };
    }
  };
  try {
    const progress = [];
    const res = await webTranslate.translate({
      text: "Hello there",
      source: "auto",
      target: "ko",
      onProgress: (p) => progress.push(p)
    });
    assert.equal(res.skipped, false);
    assert.equal(res.sourceLang, "en");
    assert.equal(res.targetLang, "ko");
    assert.equal(res.text, "[en>ko] Hello there");
    assert.deepEqual(progress, [1]);
  } finally {
    delete globalThis.Translator;
  }
});

test("숫자 축약형을 대상 언어 단위로 자연스럽게 바꾼다", () => {
  const localize = webTranslate.localizeNumbers;
  assert.equal(localize("500k", "ko"), "50만");
  assert.equal(localize("1.2M", "ko"), "120만");
  assert.equal(localize("1B", "ko"), "10억");
  assert.equal(localize("$500k", "ko"), "50만 달러");
  assert.equal(localize("500,000", "ko"), "50만");
  assert.equal(localize("500k", "ja"), "50万");
  assert.equal(localize("500k", "zh"), "50万");
  assert.equal(localize("500k", "en"), "500k");
  assert.equal(localize("500k followers", "ko"), "50만 followers");
});

test("지원하지 않는 언어 쌍은 한국어 오류를 낸다", async () => {
  globalThis.Translator = {
    availability: async () => "unavailable",
    create: async () => {
      throw new Error("should not be called");
    }
  };
  try {
    await assert.rejects(
      () => webTranslate.translate({ text: "Hello", source: "en", target: "ko" }),
      /지원하지 않아요/
    );
  } finally {
    delete globalThis.Translator;
  }
});
