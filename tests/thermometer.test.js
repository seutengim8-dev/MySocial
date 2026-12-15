"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeRelationship, parseChatLog } = require("../app/core/thermometer.js");

const T0 = 1734000000000;
const MIN = 60000;

function at(minute) {
  return T0 + minute * MIN;
}

test("따뜻한 대화는 높은 온도로 측정된다", () => {
  const messages = [
    { fromMe: true, text: "오늘 하루 어땠어? 보고 싶었어", at: at(0) },
    { fromMe: false, text: "나도 보고 싶었어! 오늘 좋았어 고마워 😊", at: at(2) },
    { fromMe: true, text: "다행이다 진짜 좋아! 저녁 뭐 먹었어?", at: at(4) },
    { fromMe: false, text: "파스타 먹었어 너는? 😍", at: at(6) },
    { fromMe: true, text: "나도 먹고 싶다 귀여워 ㅋㅋ", at: at(8) },
    { fromMe: false, text: "다음에 같이 먹자! 사랑해 ❤️", at: at(10) },
    { fromMe: true, text: "좋아 고마워 최고야 😊", at: at(12) },
    { fromMe: false, text: "너도 최고야 행복해!", at: at(14) }
  ];
  const r = analyzeRelationship(messages);
  assert.ok(r.temperature >= 65, `temperature=${r.temperature}`);
  assert.ok(["따뜻함", "뜨거움"].includes(r.label));
  assert.ok(r.factors.length >= 5);
  assert.ok(r.advice.length >= 1);
  assert.equal(r.total, 8);
});

test("차갑고 한쪽으로 치우친 대화는 낮은 온도로 측정된다", () => {
  const messages = [
    { fromMe: true, text: "왜 답이 없어? 또 그래?", at: at(0) },
    { fromMe: false, text: "바빠", at: at(300) },
    { fromMe: true, text: "항상 그래 너 때문이야 짜증나", at: at(305) },
    { fromMe: true, text: "꺼져 닥쳐 멍청아", at: at(310) },
    { fromMe: true, text: "알아서 해 책임져", at: at(315) },
    { fromMe: true, text: "하지 마 귀찮아", at: at(320) }
  ];
  const r = analyzeRelationship(messages);
  assert.ok(r.temperature <= 45, `temperature=${r.temperature}`);
  assert.ok(["차가움", "서늘함"].includes(r.label));
  assert.ok(r.factors.some((f) => f.id === "harsh" && f.impact < 0));
});

test("대화가 없으면 판단 보류 상태를 돌려준다", () => {
  const r = analyzeRelationship([]);
  assert.equal(r.temperature, 50);
  assert.equal(r.total, 0);
  assert.equal(r.confidence, "low");
});

test("대화가 적으면 신뢰도가 낮다", () => {
  const r = analyzeRelationship([{ fromMe: false, text: "안녕" }]);
  assert.equal(r.confidence, "low");
  assert.equal(r.confidenceText, "낮음");
  assert.ok(Math.abs(r.temperature - 50) <= 15);
});

test("parseChatLog는 화자와 시간을 해석한다", () => {
  const parsed = parseChatLog("나: 오늘 뭐 했어?\n상대: 집에 있었어 😊\n[21:05] 나: 보고 싶었어!");
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].fromMe, true);
  assert.equal(parsed[0].text, "오늘 뭐 했어?");
  assert.equal(parsed[1].fromMe, false);
  assert.equal(parsed[2].fromMe, true);
  assert.equal(parsed[2].at, (21 * 60 + 5) * 60000);
  const r = analyzeRelationship(parsed);
  assert.equal(r.total, 3);
});

test("부정 표현은 긍정 단어로 세지 않는다", () => {
  const neg = analyzeRelationship([
    { fromMe: true, text: "별로 안 좋아", at: at(0) },
    { fromMe: false, text: "안 좋아해", at: at(1) },
    { fromMe: true, text: "좋지 않아", at: at(2) },
    { fromMe: false, text: "전혀 좋아하지 않아", at: at(3) }
  ]);
  const pos = analyzeRelationship([
    { fromMe: true, text: "정말 좋아", at: at(0) },
    { fromMe: false, text: "나도 좋아해", at: at(1) },
    { fromMe: true, text: "좋아!", at: at(2) },
    { fromMe: false, text: "엄청 좋아", at: at(3) }
  ]);
  assert.ok(pos.temperature > neg.temperature, `pos=${pos.temperature} neg=${neg.temperature}`);
  const negWarm = neg.factors.find((f) => f.id === "warm");
  assert.equal(negWarm.impact, 0);
});

test("감지 시각(approx) 메시지는 답장 속도와 시작 비율을 반영하지 않는다", () => {
  const messages = [];
  for (let i = 0; i < 6; i += 1) {
    messages.push({ fromMe: i % 2 === 0, text: "안녕 반가워", at: at(i), approx: true });
  }
  const r = analyzeRelationship(messages);
  assert.equal(r.factors.find((f) => f.id === "latency").impact, 0);
  assert.equal(r.factors.find((f) => f.id === "start").impact, 0);
  assert.equal(r.confidence, "low");
  assert.match(r.factors.find((f) => f.id === "latency").detail, /감지한 시각/);
});

test("욕 한 번으로 차가움 판정이 나오지 않고 친근한 웃음은 벌점을 줄인다", () => {
  const alone = analyzeRelationship([{ fromMe: false, text: "꺼져", at: at(0) }]);
  assert.notEqual(alone.label, "차가움");
  const joking = analyzeRelationship([
    { fromMe: true, text: "꺼져 ㅋㅋㅋㅋ 사랑해", at: at(0) },
    { fromMe: false, text: "ㅋㅋㅋㅋ 너도 꺼져 고마워", at: at(1) }
  ]);
  const plain = analyzeRelationship([
    { fromMe: true, text: "꺼져 없어", at: at(0) },
    { fromMe: false, text: "꺼져 꺼져", at: at(1) }
  ]);
  assert.ok(joking.factors.find((f) => f.id === "harsh").impact > plain.factors.find((f) => f.id === "harsh").impact);
});

test("parseChatLog는 구분자 없는 줄도 상대 메시지로 처리한다", () => {
  const parsed = parseChatLog("그냥 그렇다고\n나: 그래?");
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].fromMe, false);
  assert.equal(parsed[0].text, "그냥 그렇다고");
  assert.equal(parsed[1].fromMe, true);
});
