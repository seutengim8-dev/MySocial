"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { detectLanguage, speechLocale, byCode, isSupported, normalize } = require("../app/core/languages.js");
const { LANGUAGES } = require("../app/core/languages.js");

test("스크립트로 언어를 감지한다", () => {
  assert.equal(detectLanguage("안녕하세요 오늘 어땠어요?"), "ko");
  assert.equal(detectLanguage("Hello, how was your day?"), "en");
  assert.equal(detectLanguage("今日はどうでしたか"), "ja");
  assert.equal(detectLanguage("今天过得怎么样"), "zh");
  assert.equal(detectLanguage("Привет, как дела?"), "ru");
  assert.equal(detectLanguage("Xin chào bạn khỏe không"), "vi");
  assert.equal(detectLanguage("12345 !!!"), null);
  assert.equal(detectLanguage(""), null);
});

test("라틴 문자 기본 언어를 지정할 수 있다", () => {
  assert.equal(detectLanguage("Hola amigo", { latinDefault: "es" }), "es");
  assert.equal(detectLanguage("Hola amigo", { latinDefault: "ko" }), "en");
  assert.equal(detectLanguage("Xin chào bạn", { latinDefault: "ko" }), "vi");
});

test("언어 메타데이터와 음성 로케일", () => {
  assert.equal(byCode("ko").name, "한국어");
  assert.equal(byCode("EN-us").code, "en");
  assert.equal(normalize("zh-Hans"), "zh");
  assert.equal(speechLocale("ja"), "ja-JP");
  assert.equal(isSupported("vi"), true);
  assert.equal(isSupported("xx"), false);
  assert.equal(LANGUAGES.length >= 15, true);
});
