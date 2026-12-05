"use strict";

const HEIC_RE = /\.(heic|heix|heim|heis|mif1|msf1|avif)$/i;
const SIGNED_MARKER = /^s--[A-Za-z0-9_-]+--$/;

// Cloudinary URL에서 리소스 종류/전달 타입/public_id만 뽑는다.
// 예: /image/authenticated/s--sig--/f_jpg,q_auto/v123/mysocial/a.jpg -> mysocial/a.jpg
function parseCloudinaryUrl(raw, cloudName) {
  if (typeof raw !== "string" || raw.length > 600 || !cloudName) return null;
  if (!/^https?:\/\//i.test(raw)) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const cloud = cloudName.toLowerCase();
  if (host !== "res.cloudinary.com" && host !== `${cloud}.res.cloudinary.com`) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] && parts[0].toLowerCase() === cloud) parts.shift();
  const [resourceType, type] = parts;
  if (!["image", "video", "raw"].includes(resourceType)) return null;
  if (!["upload", "authenticated", "private"].includes(type)) return null;
  let rest = parts.slice(2).filter(part => !SIGNED_MARKER.test(part));
  const versionAt = rest.findIndex(part => /^v\d+$/.test(part));
  if (versionAt >= 0) rest = rest.slice(versionAt + 1);
  const publicId = rest.join("/");
  if (!publicId || publicId.length > 400) return null;
  return { resourceType, type, publicId, isHeic: HEIC_RE.test(publicId) };
}

function publicIdFromAnyUrl(raw) {
  if (typeof raw !== "string") return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.hostname.toLowerCase() !== "res.cloudinary.com" &&
      !url.hostname.toLowerCase().endsWith(".res.cloudinary.com")) return null;
  const at = url.pathname.indexOf("/mysocial/");
  if (at < 0) return null;
  return url.pathname.slice(at + 1);
}

// authenticated 자산은 서명 URL로만 전달된다. 업로드 때 받은 URL을 그대로 DB에 저장하고,
// 응답을 내보낼 때 여기서 서명을 붙인다.
function createMediaSigner({ cloudinary, cloudName } = {}) {
  function sign(raw, { transform } = {}) {
    const parsed = parseCloudinaryUrl(raw, cloudName);
    if (!parsed || parsed.type !== "authenticated" || !cloudinary) return raw;
    try {
      return cloudinary.url(parsed.publicId, {
        resource_type: parsed.resourceType,
        type: parsed.type,
        secure: true,
        sign_url: true,
        ...(transform ? { transformation: transform } : {}),
      });
    } catch {
      return raw;
    }
  }

  function signDeep(value, depth = 0) {
    if (typeof value === "string") return sign(value);
    if (depth > 8 || value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(v => signDeep(v, depth + 1));
    // Date/Buffer 같은 내장 객체는 그대로 둔다. 평범한 객체로 복사하면 JSON이 망가진다.
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out = {};
    for (const [key, v] of Object.entries(value)) out[key] = signDeep(v, depth + 1);
    return out;
  }

  return { sign, signDeep };
}

module.exports = { parseCloudinaryUrl, publicIdFromAnyUrl, createMediaSigner, HEIC_RE };
