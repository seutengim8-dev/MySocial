"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { translate, D, LANGS } = require("../public/i18n.js");

test("i18n langs are ko/en/zh/ja", () => {
  assert.deepEqual(LANGS, ["ko", "en", "zh", "ja"]);
});

test("every dictionary entry has three translations (whitespace-only compose keys allowed)", () => {
  const allowedEmpty = new Set([" 찾기"]); // "Safari 찾기" -> "Safari" (word dropped in en)
  for (const [ko, vals] of Object.entries(D)) {
    assert.equal(vals.length, 3, ko);
    for (const v of vals) assert.ok(typeof v === "string", ko);
    if (!allowedEmpty.has(ko)) for (const v of vals) assert.ok(v.length > 0, ko);
  }
});

test("translate is a no-op for Korean and non-Korean text", () => {
  assert.equal(translate("로그인", "ko"), "로그인");
  assert.equal(translate("Login", "en"), "Login");
  assert.equal(translate("", "en"), "");
});

test("exact matches translate and preserve surrounding whitespace", () => {
  assert.equal(translate("로그인", "en"), "Log in");
  assert.equal(translate("로그인", "zh"), "登录");
  assert.equal(translate("로그인", "ja"), "ログイン");
  assert.equal(translate("  로그인 ", "en"), "  Log in ");
});

test("dynamic rules: counters, invites, call status, time", () => {
  assert.equal(translate("3명", "en"), "3 members");
  assert.equal(translate("3명", "ja"), "3人");
  assert.equal(translate("김민수 님의 초대", "en"), "김민수's invite");
  assert.equal(translate("김민수 · 화면 공유", "zh"), "김민수 · 屏幕共享");
  assert.equal(translate("김민수에게 전화 중", "ja"), "김민수に発信中...");
  assert.equal(translate("김민수 (오프라인)", "en"), "김민수 (offline)");
  assert.equal(translate("오후 3:24", "en"), "3:24 PM");
  assert.equal(translate("오전 9:05", "ja"), "午前9:05");
  assert.equal(translate("새 버전 4.9.0이 나왔어", "en"), "New version 4.9.0 is available");
});

test("error-toast composition keeps the stage name translated", () => {
  assert.equal(translate("화면 공유 실패: 시간 초과", "en"), "Screen share failed: 시간 초과");
});

test("unknown Korean text is left untouched", () => {
  assert.equal(translate("이건 사전에 없는 문장이야", "en"), "이건 사전에 없는 문장이야");
});

test("core UI strings from index.html and screen-call are covered", () => {
  const samples = [
    "환영",
    null,
  ];
  void samples;
  const fromHtml = ["로그인", "회원가입", "이메일", "비밀번호 (8자 이상)", "표시 이름", "취소", "저장", "닫기"];
  for (const s of fromHtml) {
    for (const lang of ["en", "zh", "ja"]) {
      assert.notEqual(translate(s, lang), s, `${s} (${lang})`);
    }
  }
  const fromCalls = ["화면 공유 시작", "마이크 음소거", "통화 종료", "음성 통화", "화면 선택"];
  for (const s of fromCalls) {
    for (const lang of ["en", "zh", "ja"]) {
      assert.notEqual(translate(s, lang), s, `${s} (${lang})`);
    }
  }
});

test("nearby (offline) UI strings translate and dynamic names compose", () => {
  const nearby = [
    "📡 근거리 통신",
    "가까운 기기",
    "내 표시 이름",
    "눌러서 연결",
    "연결됨 · 눌러서 대화",
    "메시지를 입력...",
    "첫 메시지를 보내 봐. 인터넷 없이도 전달돼.",
    "화면을 닫으면 근거리 모드가 꺼져.",
    "근거리 모드를 켜면 주변 기기를 찾아.",
    "주변 기기를 찾는 중... 상대도 근거리 모드를 켜야 보여.",
  ];
  for (const s of nearby) {
    for (const lang of ["en", "zh", "ja"]) {
      assert.notEqual(translate(s, lang), s, `${s} (${lang})`);
    }
  }
  assert.equal(translate("지은 (근거리)", "en"), "지은 (nearby)");
  assert.equal(translate("지은에 연결하는 중...", "zh"), "正在连接 지은...");
  assert.equal(translate("지은와의 연결이 끊겼어.", "ja"), "지은 との接続が切れました。");
});
