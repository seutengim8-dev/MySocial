"use strict";
// Cloudflare Turnstile(캡차)는 키가 설정됐을 때만 강제한다.
// 가입은 누구나 임의 이메일로 인증메일을 유발할 수 있으므로, 키가 있으면 토큰 검증을 통과해야 한다.
function createTurnstile({ env = process.env, fetchImpl = fetch, log = console } = {}) {
  const siteKey = String(env.TURNSTILE_SITE_KEY || "").trim();
  const secretKey = String(env.TURNSTILE_SECRET_KEY || "").trim();
  const enabled = !!(siteKey && secretKey);
  async function verify(token, remoteIp) {
    if (!enabled) return true;
    if (typeof token !== "string" || !token || token.length > 4096) return false;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000);
    try {
      const body = new URLSearchParams({ secret: secretKey, response: token });
      if (remoteIp) body.set("remoteip", remoteIp);
      const r = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: controller.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!data.success) log.warn("Turnstile 검증 실패:", Array.isArray(data["error-codes"]) ? data["error-codes"].join(",") : "unknown");
      return data.success === true;
    } catch (e) {
      log.error("Turnstile 검증 오류:", e.message);
      return false;
    } finally { clearTimeout(timer); }
  }
  return { enabled, siteKey: enabled ? siteKey : "", verify };
}

module.exports = { createTurnstile };
