"use strict";

const publicPages = new Set(["/", "/app", "/index.html", "/guide", "/download", "/terms", "/privacy"]);
const publicAsset = /^\/[a-z0-9._-]+\.(?:js|css|png|jpg|jpeg|svg|ico|webmanifest)$/i;

function createWriterReadiness(isReady) {
  return (req, res, next) => {
    const publicGet = (req.method === "GET" || req.method === "HEAD") &&
      (publicPages.has(req.path) || publicAsset.test(req.path));
    if (isReady() || req.path === "/api/health" || publicGet) return next();
    res.set("Retry-After", "3");
    return res.status(503).json({ error: "서버가 새 인스턴스로 전환 중이야. 잠시 후 다시 시도해 줘." });
  };
}

module.exports = { createWriterReadiness };
