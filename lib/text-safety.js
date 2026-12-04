/**
 * Lightweight text helpers for display / storage safety.
 * Not a full moderation system — use reports + admin tools together.
 */
"use strict";

/** Strip control chars and limit length */
function sanitizeText(input, maxLen = 2000) {
  if (typeof input !== "string") return "";
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, maxLen);
}

/** Very small URL allowlist check for media we host or Cloudinary */
function isLikelySafeMediaUrl(url, cloudName) {
  if (typeof url !== "string" || url.length > 300) return false;
  if (/^\/uploads\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(url)) return true;
  if (cloudName && url.toLowerCase().startsWith(`https://res.cloudinary.com/${cloudName}/`.toLowerCase())) {
    return true;
  }
  return false;
}

/** Collapse repeated whitespace for previews */
function previewText(input, maxLen = 120) {
  const t = sanitizeText(input, maxLen * 2).replace(/\s+/g, " ");
  return t.length > maxLen ? t.slice(0, maxLen - 1) + "…" : t;
}

module.exports = { sanitizeText, isLikelySafeMediaUrl, previewText };
