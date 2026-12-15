"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeTone, harshScore } = require("../app/core/tone.js");

test("부드러운 문장은 safe로 판정한다", () => {
  const r = analyzeTone("오늘 하루 어땠어? 보고 싶었어 😊");
  assert.equal(r.level, "safe");
  assert.equal(r.score, 0);
  assert.equal(r.empty, false);
  assert.ok(r.suggestions.length >= 1);
});

test("빈 입력은 empty로 처리한다", () => {
  const r = analyzeTone("   ");
  assert.equal(r.empty, true);
  assert.equal(r.score, 0);
  assert.equal(r.level, "safe");
});

test("비난 표현에는 경고하고 이유를 알려준다", () => {
  const r = analyzeTone("너는 맨날 약속에 늦잖아. 도대체 왜 그래?");
  assert.ok(r.score >= 15);
  assert.ok(["caution", "warning"].includes(r.level));
  const ids = r.reasons.map((x) => x.id);
  assert.ok(ids.includes("blame"));
  assert.ok(r.suggestions.some((s) => s.includes("순화") || s.includes("구체적") || s.includes("구체적인")));
});

test("일상적인 반말과 웃음은 safe로 판정한다", () => {
  for (const text of ["뭐해?", "오늘 비 온다잖아", "밥 먹었어?", "ㅋㅋㅋㅋㅋ", "좋거든", "아니잖아"]) {
    const r = analyzeTone(text);
    assert.equal(r.level, "safe", `${text} score=${r.score}`);
    assert.equal(r.softened, "", `${text} softened=${r.softened}`);
  }
});

test("단어 경계가 있는 비속어만 모욕으로 잡는다", () => {
  assert.equal(analyzeTone("한남동에 가자").reasons.some((x) => x.id === "insult"), false);
  assert.equal(analyzeTone("죽어도 좋아").reasons.some((x) => x.id === "insult"), false);
  assert.ok(analyzeTone("진짜 죽어").reasons.some((x) => x.id === "insult"));
  assert.ok(analyzeTone("한남").reasons.some((x) => x.id === "insult"));
});

test("영어·일본어·중국어 모욕 표현도 감지한다", () => {
  assert.ok(analyzeTone("you are so stupid").reasons.some((x) => x.id === "insult"));
  assert.ok(analyzeTone("you always lie").reasons.some((x) => x.id === "blame"));
  assert.ok(analyzeTone("死ね").reasons.some((x) => x.id === "insult"));
  assert.ok(analyzeTone("闭嘴").reasons.some((x) => x.id === "insult"));
  assert.equal(analyzeTone("ありがとう").level, "safe");
});

test("모욕 표현은 warning으로 판정한다", () => {
  const r = analyzeTone("꺼져 닥쳐 멍청아");
  assert.equal(r.level, "warning");
  assert.ok(r.score >= 45);
  assert.ok(r.reasons.some((x) => x.id === "insult"));
});

test("과한 강조와 대문자 남발을 감지한다", () => {
  const r = analyzeTone("진짜 이거 왜 이래!!!");
  assert.ok(r.reasons.some((x) => x.id === "shouting"));
  const caps = analyzeTone("STOP IT RIGHT NOW PLEASE");
  assert.ok(caps.reasons.some((x) => x.id === "caps"));
  assert.ok(caps.score >= 15);
});

test("공격 표현을 순화 문장으로 바꿔 제안한다", () => {
  const r = analyzeTone("빨리 밥 해라");
  assert.ok(r.softened.includes("해 줘"));
  assert.notEqual(r.softened, "");
});

test("harshScore는 점수만 반환한다", () => {
  assert.equal(typeof harshScore("안녕!"), "number");
  assert.ok(harshScore("꺼져 닥쳐") > harshScore("안녕!"));
});
