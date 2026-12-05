"use strict";

/**
 * Android APK 다운로드 처리
 *
 * 1) public/downloads/mysocial.apk 파일이 있으면 그 파일을 바로 내려준다.
 * 2) 없으면 환경변수 APK_DOWNLOAD_URL(https 주소)로 보낸다. (GitHub Release 주소 등)
 * 3) 둘 다 없으면 "준비 중" 안내 페이지(/download.html)로 보낸다.
 *
 * 파일이 없을 때도 HTML(index.html)이 APK인 척 내려가는 일이 없도록 한다.
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_FILE = path.join(__dirname, "..", "public", "downloads", "mysocial.apk");
const DOWNLOAD_NAME = "MySocial.apk";

function configuredUrl(env) {
  const raw = String((env && env.APK_DOWNLOAD_URL) || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function localFile(file) {
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function createApkHandlers({ file = DEFAULT_FILE, env = process.env } = {}) {
  const source = () => {
    const found = localFile(file);
    if (found) return { file: found };
    const url = configuredUrl(env);
    return url ? { url } : null;
  };

  function download(req, res) {
    const src = source();
    res.set("Cache-Control", "no-store");
    if (!src) return res.redirect(302, "/download.html");
    if (src.url) return res.redirect(302, src.url);
    return res.download(src.file, DOWNLOAD_NAME, (err) => {
      if (err && !res.headersSent) res.status(500).end();
    });
  }

  function status(req, res) {
    res.json({ available: !!source() });
  }

  return { download, status };
}

module.exports = { createApkHandlers, configuredUrl };
