/**
 * Production preflight checks.
 * Fails fast (exit 1) when required public-deploy settings are missing.
 * Local dev (no NODE_ENV=production) only prints warnings.
 */
"use strict";

function check(opts = {}) {
  const production = process.env.NODE_ENV === "production";
  const missing = [];
  const warnings = [];

  const need = (key, hint) => {
    if (!String(process.env[key] || "").trim()) missing.push(`${key}${hint ? " — " + hint : ""}`);
  };
  const warn = (key, hint) => {
    if (!String(process.env[key] || "").trim()) warnings.push(`${key}${hint ? " — " + hint : ""}`);
  };

  if (production) {
    need("SESSION_SECRET", "긴 랜덤 문자열");
    need("DATABASE_URL", "PostgreSQL 연결 문자열");
    if (!String(process.env.RESEND_API_KEY || "").trim() && !String(process.env.BREVO_API_KEY || "").trim()) {
      missing.push("RESEND_API_KEY 또는 BREVO_API_KEY — 로그인/가입 인증 메일");
    }
    need("MAIL_FROM", "예: MySocial <no-reply@your-domain.com>");
    warn("CONTACT_EMAIL", "약관/개인정보에 표시될 문의 메일");
    warn("ADMIN_EMAILS", "신고 처리할 운영자 이메일 (쉼표 구분)");
    warn("CLOUDINARY_CLOUD_NAME", "없으면 이미지/영상 업로드가 막힐 수 있음");
    warn("CLOUDINARY_API_KEY", "");
    warn("CLOUDINARY_API_SECRET", "");
    if (process.env.DATABASE_SSL === "disable") {
      warnings.push("DATABASE_SSL=disable은 DB 연결을 암호화하지 않음");
    }

    const secret = process.env.SESSION_SECRET || "";
    if (secret && secret.length < 24) {
      warnings.push("SESSION_SECRET 이 너무 짧음 (24자 이상 권장)");
    }
    if (secret && /change-this|replace|secret-4-0|mysocial-local/i.test(secret)) {
      missing.push("SESSION_SECRET — 기본/예시 값을 그대로 쓰지 말 것");
    }
  } else {
    warn("DATABASE_URL", "없으면 로컬 JSON 파일 저장 모드");
  }

  for (const w of warnings) console.warn("[preflight 경고]", w);

  if (missing.length) {
    console.error("[preflight 실패] 공개 배포에 필요한 환경변수가 없어:");
    for (const m of missing) console.error("  -", m);
    if (opts.exit !== false) process.exit(1);
    return { ok: false, missing, warnings };
  }

  if (production) console.log("[preflight] production 필수 환경변수 OK");
  return { ok: true, missing, warnings };
}

module.exports = { check };

if (require.main === module) {
  check();
}
