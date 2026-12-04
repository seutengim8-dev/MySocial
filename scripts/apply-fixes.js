#!/usr/bin/env node
"use strict";
// server-AWAIT-FIXED.js 에 작은 수정 7개를 적용한다.
// 안전장치: 모든 수정 대상 문장이 "정확히 1번" 나올 때만 파일을 쓴다. 하나라도 안 맞으면 아무것도 바꾸지 않는다.
// 사용법: 레포 루트에서  node scripts/apply-fixes.js   (되돌리기: git checkout server-AWAIT-FIXED.js)
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const FILE = path.join(__dirname, "..", "server-AWAIT-FIXED.js");

const EDITS = [
  { name: "3-a. auth(): 라우트에서 난 오류를 잡아서 500으로 응답 (서버 크래시 방지)",
    old: 'save("users")}n()}',
    neu: 'save("users").catch(e=>console.error("역할 동기화 저장 실패:",e.message))}Promise.resolve().then(n).catch(e=>{console.error("요청 처리 오류:",e);if(!s.headersSent)s.status(500).json({error:"서버 오류가 났어. 잠시 후 다시 시도해 줘."})})}' },
  { name: "3-b. 반응(react) 저장에 await",
    old: 'save(col);s.json({reactions:m.reactions})',
    neu: 'await save(col);s.json({reactions:m.reactions})' },
  { name: "3-c. adminAudit 저장 실패가 서버를 죽이지 않게",
    old: 'await save("adminLogs")};',
    neu: 'await save("adminLogs").catch(e=>console.error("감사 로그 저장 실패:",e.message))};' },
  { name: "5. 비밀번호는 글자 수가 아니라 72바이트(bcrypt 한계)로 검사",
    old: 'if(pw.length<8||pw.length>72)return s.status(400).json({error:"비밀번호는 8~72자여야 해."});',
    neu: 'if(pw.length<8||Buffer.byteLength(pw,"utf8")>72)return s.status(400).json({error:"비밀번호는 8자 이상, 72바이트 이하여야 해. (한글은 약 24자까지)"});' },
  { name: "4-a. 1:1 메시지: 최근 200개(최대 500)만, ?before=<메시지id> 로 이전 것 요청",
    old: 's.json({messages:a.map(publicMessage)})',
    neu: 'const limit=Math.min(Math.max(parseInt(q.query.limit,10)||200,1),500);let list=a;if(typeof q.query.before==="string"){const i=a.findIndex(m=>m.id===q.query.before);if(i>=0)list=a.slice(0,i)}s.json({messages:list.slice(-limit).map(publicMessage),hasMore:list.length>limit})' },
  { name: "4-b. 그룹 메시지: 최근 200개만",
    old: 's.json({messages:db.groupMessages.filter(m=>m.group===g.id&&!blockedEither(q.user.id,m.sender))})',
    neu: 's.json({messages:db.groupMessages.filter(m=>m.group===g.id&&!blockedEither(q.user.id,m.sender)).slice(-200)})' },
  { name: "4-c. 릴스 목록: 최신 50개만",
    old: 'return a&&!a.suspended&&!blockedEither(q.user.id,r.user)}).reverse()',
    neu: 'return a&&!a.suspended&&!blockedEither(q.user.id,r.user)}).reverse().slice(0,50)' },
];

const count = (s, sub) => s.split(sub).length - 1;
let src = fs.readFileSync(FILE, "utf8");
const bad = EDITS.filter(e => count(src, e.old) !== 1);
if (bad.length) {
  console.error("적용 중단: 아래 수정은 대상 문장이 정확히 1번 나오지 않았어요. 파일은 바꾸지 않았어요.");
  for (const e of bad) console.error(`  - ${e.name} (발견 ${count(src, e.old)}번)`);
  console.error("이미 적용했거나, 서버 파일이 그 사이에 바뀐 것일 수 있어요.");
  process.exit(1);
}
for (const e of EDITS) src = src.replace(e.old, () => e.neu);
const tmp = FILE + ".tmp.js";
fs.writeFileSync(tmp, src);
const chk = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8" });
fs.unlinkSync(tmp);
if (chk.status !== 0) { console.error("수정 후 문법 검사에 실패해서 파일을 바꾸지 않았어요:\n" + chk.stderr); process.exit(1); }
fs.writeFileSync(FILE, src);
console.log("적용 완료 (문법 검사 통과):");
for (const e of EDITS) console.log("  ✓ " + e.name);
console.log("\n다음: npm test 와 서버 실행으로 확인한 뒤 커밋하세요.");
