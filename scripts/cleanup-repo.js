#!/usr/bin/env node
"use strict";
// 레포 정리 (CLEANUP_TODO.md 기준). 아무것도 지우지 않고 archive/ 로 git mv 만 한다.
// 미리보기(기본):  node scripts/cleanup-repo.js
// 실제 실행:       node scripts/cleanup-repo.js --apply      (되돌리기: git reset --hard 또는 git mv 로 되돌림)
const { execFileSync } = require("child_process");
const fs = require("fs");
const apply = process.argv.includes("--apply");
process.chdir(execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim());

const OLD_DIRS = ["A_PR4-7_safe_to_upload", "B_PR5_server-js_REVIEW_FIRST", "C_PR8_public-sync-login-crash-polling", "MySocial_4.4", "MySocial-feature-expanded-admin-console"];
const OLD_FILES = ["server-ORIGINAL.js"];
const LIVE = ["package.json", "render.yaml", "server.js", "server-AWAIT-FIXED.js", "db.js", "capacitor.config.ts", "build-android.yml", "make-keystore.yml", ".gitignore"].filter(f => fs.existsSync(f));

const top = fs.readdirSync(".");
const moves = [
  ...OLD_DIRS.filter(d => fs.existsSync(d)).map(n => [n, "archive/old-versions"]),
  ...OLD_FILES.filter(f => fs.existsSync(f)).map(n => [n, "archive/old-versions"]),
  ...top.filter(f => f.endsWith(".patch")).map(n => [n, "archive/patches"]),
  ...top.filter(f => f.endsWith(".zip")).map(n => [n, "archive/zips"]),
];

// 안전 확인: 지금 쓰는 파일이 옮길 대상을 이름으로 가리키고 있으면 중단한다.
const problems = [];
for (const [name] of moves) for (const f of LIVE) if (fs.readFileSync(f, "utf8").includes(name)) problems.push(`${f} 안에 "${name}" 이(가) 들어 있어요`);
if (problems.length) { console.error("중단: 아래 파일이 옮길 대상을 참조해요. 먼저 확인해 주세요.\n  " + problems.join("\n  ")); process.exit(1); }

console.log(apply ? "== 실행 ==" : "== 미리보기 (--apply 를 붙이면 실제로 옮겨요) ==");
for (const [name, dest] of moves) console.log(`  ${name}  ->  ${dest}/`);
if (!moves.length) console.log("  옮길 것이 없어요.");
if (apply) {
  for (const d of new Set(moves.map(m => m[1]))) fs.mkdirSync(d, { recursive: true });
  for (const [name, dest] of moves) execFileSync("git", ["mv", name, dest + "/"], { stdio: "inherit" });
  console.log("\n끝. git status 로 확인한 뒤 커밋하세요.");
}
const readmes = top.filter(f => /^README/i.test(f));
console.log("\n[수동] README가 " + readmes.length + "개예요: " + readmes.join(", ") + "\n  하나(README.md)로 합치고 나머지는 지우세요.");
console.log("[참고] build-android.yml / make-keystore.yml 은 레포 루트에 있으면 GitHub Actions가 실행하지 않아요. .github/workflows/ 안에 있어야 해요. 이 스크립트는 건드리지 않았어요.");
