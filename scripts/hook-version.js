"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const [versionCodeArg, versionName, notes = ""] = process.argv.slice(2);
const versionCode = Number(versionCodeArg);
if (!Number.isSafeInteger(versionCode) || versionCode < 1 || !/^\d+(\.\d+){0,3}$/.test(versionName || "")) {
  console.error("사용법: node scripts/hook-version.js <versionCode> <versionName> [notes]");
  process.exit(1);
}

const apkFile = path.join(__dirname, "..", "public", "downloads", "mysocial-hook.apk");
const outFile = path.join(__dirname, "..", "public", "downloads", "mysocial-hook-version.json");
const apk = fs.readFileSync(apkFile);
const meta = {
  versionCode,
  versionName,
  url: "/downloads/mysocial-hook.apk",
  sha256: crypto.createHash("sha256").update(apk).digest("hex"),
  size: apk.length,
  notes: String(notes).trim().slice(0, 300),
  publishedAt: new Date().toISOString(),
};
fs.writeFileSync(outFile, JSON.stringify(meta, null, 2) + "\n");
console.log(`mysocial-hook-version.json 갱신 완료: ${versionName} (${versionCode}), ${meta.size} bytes, ${meta.sha256}`);
