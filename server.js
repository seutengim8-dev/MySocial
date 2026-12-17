"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const APP_DIR = path.join(ROOT, "app");
const PORT = Number(process.env.PORT) || 3000;

const APP_ID = "mysocial-assistant";
const APP_VERSION = "5.3.4";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".apk": "application/vnd.android.package-archive",
  ".ipa": "application/octet-stream",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'"
};

function safeResolve(baseDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const resolved = path.resolve(baseDir, "." + path.posix.normalize("/" + decoded));
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendFile(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  if (stat.isDirectory()) {
    return sendFile(req, res, path.join(filePath, "index.html"));
  }
  const ext = path.extname(filePath).toLowerCase();
  const isApk = ext === ".apk";
  const isIpa = ext === ".ipa";
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": isApk ? "public, max-age=60" : "no-cache" });
    res.end();
    return;
  }
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    ETag: etag,
    "Last-Modified": stat.mtime.toUTCString(),
    "Cache-Control": isApk ? "public, max-age=60" : "no-cache"
  };
  if (isApk) headers["Content-Disposition"] = 'attachment; filename="mysocial.apk"';
  if (isIpa) headers["Content-Disposition"] = 'attachment; filename="mysocial.ipa"';
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

function createServer() {
  return http.createServer((req, res) => {
    const method = req.method || "GET";
    if (method !== "GET" && method !== "HEAD") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }
    let pathname;
    try {
      pathname = new URL(req.url || "/", "http://localhost").pathname;
    } catch {
      sendJson(res, 400, { error: "bad_request" });
      return;
    }

    if (pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        app: APP_ID,
        version: APP_VERSION,
        features: ["translate", "tone-warning", "relationship-thermometer", "voice-interpreter"],
        time: new Date().toISOString()
      });
      return;
    }

    if (pathname === "/api/app-version") {
      const metaPath = path.join(PUBLIC_DIR, "downloads", "mysocial-version.json");
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
        sendJson(res, 200, meta);
      } catch {
        sendJson(res, 404, { error: "version_not_found" });
      }
      return;
    }

    if (pathname === "/api/hook-version") {
      const metaPath = path.join(PUBLIC_DIR, "downloads", "mysocial-hook-version.json");
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
        sendJson(res, 200, meta);
      } catch {
        sendJson(res, 404, { error: "version_not_found" });
      }
      return;
    }

    if (pathname === "/app" || pathname.startsWith("/app/")) {
      const rel = pathname === "/app" ? "/" : pathname.slice(4);
      const target = safeResolve(APP_DIR, rel);
      if (!target) {
        sendJson(res, 400, { error: "bad_path" });
        return;
      }
      sendFile(req, res, target);
      return;
    }

    const target = safeResolve(PUBLIC_DIR, pathname);
    if (!target) {
      sendJson(res, 400, { error: "bad_path" });
      return;
    }
    sendFile(req, res, target);
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`MySocial assistant shell listening on http://localhost:${PORT}`);
  });
}

module.exports = { createServer, APP_ID, APP_VERSION };
