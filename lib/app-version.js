"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_FILE = path.join(__dirname, "..", "public", "downloads", "mysocial-version.json");

function normalize(meta) {
  if (!meta || typeof meta !== "object") return null;
  const versionCode = Number(meta.versionCode);
  const versionName = String(meta.versionName || "").trim();
  const url = String(meta.url || "").trim();
  const sha256 = String(meta.sha256 || "").trim().toLowerCase();
  const size = Number(meta.size);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1) return null;
  if (!/^\d+(\.\d+){0,3}$/.test(versionName)) return null;
  if (!url.startsWith("/") && !/^https:\/\//i.test(url)) return null;
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (!Number.isSafeInteger(size) || size < 1) return null;
  return {
    versionCode,
    versionName,
    url,
    sha256,
    size,
    notes: String(meta.notes || "").trim().slice(0, 300),
    publishedAt: String(meta.publishedAt || "").trim(),
  };
}

function readLatest(file = DEFAULT_FILE) {
  try {
    return normalize(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

module.exports = { readLatest, normalize, DEFAULT_FILE };
