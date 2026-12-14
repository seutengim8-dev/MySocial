"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const TARGETS = ["server.js", "scripts", "app", "public", "tests"];
const SKIP_DIRS = new Set(["node_modules", "downloads", ".git", "android", "ios"]);

function walk(entry, out) {
  let stat;
  try {
    stat = fs.statSync(entry);
  } catch {
    return;
  }
  if (stat.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(entry))) return;
    for (const name of fs.readdirSync(entry)) walk(path.join(entry, name), out);
    return;
  }
  if (entry.endsWith(".js")) out.push(entry);
}

const files = [];
for (const target of TARGETS) walk(path.join(ROOT, target), files);

let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "pipe" });
  if (result.status !== 0) {
    failed += 1;
    console.error(`syntax error: ${path.relative(ROOT, file)}`);
    console.error(result.stderr.toString());
  }
}

if (failed) {
  console.error(`${failed} file(s) failed syntax check`);
  process.exit(1);
}
console.log(`syntax OK: ${files.length} file(s)`);
