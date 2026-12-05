"use strict";

const path = require("node:path");

const UPLOAD_RE = /^\/uploads\/[0-9a-f-]{36}\.(?:jpe?g|png|gif|webp|heic|avif)$/i;
const HEIC_RE = /\.(heic|heix|heim|heis|mif1|msf1|avif)$/i;
const MARKER = "/image/upload/";

function resolveTarget(raw, { cloudName, uploadsDir } = {}) {
  if (typeof raw !== "string" || raw.length > 600) return null;
  if (UPLOAD_RE.test(raw)) return { file: path.join(uploadsDir, path.basename(raw)) };

  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !cloudName) return null;
  url.protocol = "https:";

  const host = url.hostname.toLowerCase();
  const cloud = cloudName.toLowerCase();
  let allowed = false;
  if (host === "res.cloudinary.com") {
    allowed = url.pathname.startsWith(`/${cloud}/image/upload/`);
  } else if (host === `${cloud}.res.cloudinary.com`) {
    allowed = url.pathname.startsWith(MARKER);
  }
  if (!allowed) return null;

  if (HEIC_RE.test(url.pathname)) {
    const index = url.pathname.indexOf(MARKER);
    if (index >= 0) {
      url.pathname = url.pathname.slice(0, index + MARKER.length) + "f_jpg,q_auto/" + url.pathname.slice(index + MARKER.length);
    }
  }
  return { remote: url };
}

module.exports = { resolveTarget, UPLOAD_RE };
