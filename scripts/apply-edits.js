#!/usr/bin/env node
"use strict";
// 수정 묶음(JSON)을 레포 파일에 적용한다.
//   node scripts/apply-edits.js                      -> scripts/edits/self-chat-images.json
//   node scripts/apply-edits.js 다른파일.json
// 안전장치: 모든 파일의 모든 수정이 "정확히 맞을 때만" 파일을 쓴다. 하나라도 안 맞으면 아무것도 안 바꾼다.
// .js 파일은 저장 전에 문법 검사(node --check)를 통과해야 한다. 되돌리기: git checkout <파일>
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const root = path.join(__dirname, "..");
const specPath = path.resolve(process.argv[2] || path.join(__dirname, "edits", "self-chat-images.json"));
const spec = JSON.parse(fs.readFileSync(specPath, "utf8")).files;
const count = (s, sub) => s.split(sub).length - 1;

const results = {}, problems = [];
for (const [rel, edits] of Object.entries(spec)) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) { problems.push(`${rel}: 파일이 없어요`); continue; }
  const original = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const crlf = fs.readFileSync(file, "utf8").includes("\r\n");
  let src = original;
  for (const e of edits) {
    const want = e.count || 1, have = count(src, e.old);
    if (have !== want) {
      const already = e.new !== e.old && count(src, e.new) >= want && have === 0;
      problems.push(`${rel} - ${e.name}: 대상 문장이 ${want}번이어야 하는데 ${have}번 나와요${already ? " (이미 적용된 것 같아요)" : ""}`);
      continue;
    }
    src = src.split(e.old).join(e.new);
  }
  results[rel] = { src: crlf ? src.replace(/\n/g, "\r\n") : src, plain: src, edits: edits.length };
}
if (problems.length) {
  console.error("적용 중단: 아래 수정이 맞지 않아서 아무 파일도 바꾸지 않았어요.");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
for (const [rel, r] of Object.entries(results)) {
  if (!rel.endsWith(".js")) continue;
  const tmp = path.join(root, ".apply-check.tmp.js");
  fs.writeFileSync(tmp, r.plain);
  const chk = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8" });
  fs.unlinkSync(tmp);
  if (chk.status !== 0) { console.error(`${rel}: 수정 후 문법 검사에 실패해서 아무 파일도 바꾸지 않았어요.\n` + chk.stderr); process.exit(1); }
}
for (const [rel, r] of Object.entries(results)) { fs.writeFileSync(path.join(root, rel), r.src); console.log(`✓ ${rel} (${r.edits}곳 수정)`); }
console.log("\n끝. 서버를 켜서 확인하고 git add / commit / push 하세요. (Render가 자동 배포하거나 수동 Deploy)");
