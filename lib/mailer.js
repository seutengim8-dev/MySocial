"use strict";
// 로그인 인증번호 메일은 한 업체에만 의존하면 그 업체 장애/한도 소진 때 전원 로그인이 막힌다.
// Resend를 우선 쓰고, 설정돼 있으면 Brevo로 자동 폴백한다.
// 무료 한도(Resend 100통/일, 3,000통/월)를 스팸으로 태우지 않도록 가입/로그인 예산을 따로 둔다.

const DAY = 24 * 60 * 60 * 1000, HOUR = 60 * 60 * 1000;
const intEnv = (env, key, fallback) => {
  const n = Number.parseInt(env[key] || "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const parseSender = value => {
  const raw = String(value || "").trim();
  const m = raw.match(/^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  if (m) return { name: m[1].replace(/^"|"$/g, "").trim() || "MySocial", email: m[2] };
  return { name: "MySocial", email: raw };
};

function createMailer({ env = process.env, fetchImpl = fetch, now = Date.now, log = console } = {}) {
  const sender = parseSender(env.MAIL_FROM);
  const providers = [];
  if (env.RESEND_API_KEY && sender.email) providers.push({ name: "resend", key: env.RESEND_API_KEY });
  if (env.BREVO_API_KEY && sender.email) providers.push({ name: "brevo", key: env.BREVO_API_KEY });

  const limits = {
    signup: intEnv(env, "MAIL_SIGNUP_DAILY_LIMIT", 30),
    login: intEnv(env, "MAIL_LOGIN_DAILY_LIMIT", 60),
  };
  const totalDaily = intEnv(env, "MAIL_DAILY_LIMIT", 90);
  let dayKey = new Date(now()).toISOString().slice(0, 10);
  let dayCount = 0, kindCount = { signup: 0, login: 0 };
  const perEmail = new Map();

  function rollDay() {
    const key = new Date(now()).toISOString().slice(0, 10);
    if (key !== dayKey) { dayKey = key; dayCount = 0; kindCount = { signup: 0, login: 0 }; }
  }
  function emailState(email) {
    const key = String(email || "").toLowerCase();
    let s = perEmail.get(key);
    if (!s || now() - s.dayStart >= DAY) { s = { dayStart: now(), day: 0, hourStart: now(), hour: 0 }; perEmail.set(key, s); }
    if (now() - s.hourStart >= HOUR) { s.hourStart = now(); s.hour = 0; }
    return s;
  }
  function reserve(kind, email) {
    rollDay();
    if (!providers.length) throw new Error("메일 발송 설정이 없어.");
    if (dayCount >= totalDaily) throw new Error("오늘 메일 발송 한도를 넘었어. 잠시 후 다시 시도해 줘.");
    if ((kindCount[kind] || 0) >= (limits[kind] || 0)) throw new Error("오늘 인증 메일 발송 한도를 넘었어. 잠시 후 다시 시도해 줘.");
    const s = emailState(email);
    if (s.hour >= 5 || s.day >= 10) throw new Error("이 이메일로 인증 메일을 너무 많이 보냈어. 잠시 후 다시 시도해 줘.");
    dayCount++; kindCount[kind] = (kindCount[kind] || 0) + 1; s.hour++; s.day++;
  }
  function release(kind) {
    dayCount = Math.max(0, dayCount - 1);
    if (kindCount[kind]) kindCount[kind] = Math.max(0, kindCount[kind] - 1);
  }

  // 업체가 응답하지 않을 때 로그인 요청이 무한히 매달리지 않도록 짧게 끊는다.
  async function post(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try { return await fetchImpl(url, { ...options, signal: controller.signal }); }
    finally { clearTimeout(timer); }
  }

  async function sendResend({ to, subject, html }) {
    const r = await post("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      throw new Error("Resend " + r.status + " " + detail.slice(0, 200));
    }
  }
  async function sendBrevo({ to, subject, html }) {
    const r = await post("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      throw new Error("Brevo " + r.status + " " + detail.slice(0, 200));
    }
  }
  const senders = { resend: sendResend, brevo: sendBrevo };

  async function send({ to, subject, html, kind = "login" }) {
    reserve(kind, to);
    let lastError = null;
    for (const provider of providers) {
      try {
        await senders[provider.name]({ to, subject, html });
        return provider.name;
      } catch (e) {
        lastError = e;
        log.error("메일 발송 실패(" + provider.name + "):", e.message);
      }
    }
    release(kind);
    throw new Error("인증 메일을 보내지 못했어. 잠시 후 다시 시도해 줘.");
  }

  return {
    ready: providers.length > 0,
    providers: providers.map(p => p.name),
    send,
    _t: { parseSender, reserve, release, limits, get dayCount() { return dayCount; } },
  };
}

module.exports = { createMailer, parseSender };
