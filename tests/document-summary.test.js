const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize } = require("../public/document-summary");

test("extracts important original sentences in their original order", () => {
  const input = [
    "프로젝트 목표를 정합니다.",
    "이번 프로젝트 일정도 확인합니다.",
    "점심 메뉴는 샌드위치입니다.",
    "프로젝트 진행 상황을 공유합니다.",
    "다음 회의는 금요일입니다.",
  ].join("\n");
  const result = summarize(input).split("\n");
  assert.equal(result.length, 2);
  assert.ok(result.every((sentence) => input.includes(sentence)));
  assert.ok(result.every((sentence) => sentence.includes("프로젝트")));
  assert.ok(input.indexOf(result[0]) < input.indexOf(result[1]));
});

test("handles unpunctuated lines and rejects empty input", () => {
  assert.equal(summarize("첫 번째 내용\n두 번째 내용"), "첫 번째 내용");
  assert.throws(() => summarize(" \n "), /요약할 내용을/);
});
