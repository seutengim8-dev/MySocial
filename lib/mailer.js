"use strict";
// 로그인 인증번호 메일은 한 업체에만 의존하면 그 업체 장애/한도 소진 때 전원 로그인이 막힌다.
// Resend를 먼저 쓰고 Brevo로 자동 폴백하되, 업체별 무료 한도(Resend 100통/일, Brevo 300통/일)를
// 따로 계산해 둘을 합친 만큼 쓴다. 하루 마지막 몫은 로그인 전용으로 남겨 두어
// 가입/안내 메일이 로그인 인증 한도를 갉아먹지 못하게 한다.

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
const LIMIT_ERROR = "오늘 메일 발송 한도를 넘었어. 잠시 후 다시 시도해 줘.";
const PRIORITY_ERROR = "지금은 로그인 인증 메일만 보낼 수 있어. 잠시 후 다시 시도해 줘.";

function createMailer({ env = process.env, fetchImpl = fetch, now = Date.now, log = console } = {}) {
  const sender = parseSender(env.MAIL_FROM);
  const providers = [];
  if (env.RESEND_API_KEY && sender.email)
    providers.push({
      name: "resend",
      key: env.RESEND_API_KEY,
      cap: intEnv(env, "MAIL_RESEND_DAILY_LIMIT", 100),
      used: 0,
      quotaHit: false,
    });
  if (env.BREVO_API_KEY && sender.email)
    providers.push({
      name: "brevo",
      key: env.BREVO_API_KEY,
      cap: intEnv(env, "MAIL_BREVO_DAILY_LIMIT", 300),
      used: 0,
      quotaHit: false,
    });
  const providerCapacity = providers.reduce((n, p) => n + p.cap, 0);
  // MAIL_DAILY_LIMIT은 비상용 상한이다. 설정하지 않으면 업체 무료 한도를 전부 쓴다.
  const totalDaily = Math.min(
    intEnv(env, "MAIL_DAILY_LIMIT", providerCapacity || 90),
    providerCapacity || 90,
  );

  const limits = {
    login: intEnv(env, "MAIL_LOGIN_DAILY_LIMIT", 300),
    signup: intEnv(env, "MAIL_SIGNUP_DAILY_LIMIT", 80),
    notice: intEnv(env, "MAIL_NOTICE_DAILY_LIMIT", 30),
  };
  // 하루가 끝날수록 이만큼은 로그인 메일 몫으로 남긴다.
  const loginReserve = intEnv(
    env,
    "MAIL_LOGIN_RESERVE",
    Math.max(5, Math.min(40, Math.round(totalDaily * 0.2))),
  );
  let dayKey = new Date(now()).toISOString().slice(0, 10);
  let dayCount = 0, kindCount = { login: 0, signup: 0, notice: 0 };
  const perEmail = new Map();

  function rollDay() {
    const key = new Date(now()).toISOString().slice(0, 10);
    if (key === dayKey) return;
    dayKey = key;
    dayCount = 0;
    kindCount = { login: 0, signup: 0, notice: 0 };
    for (const p of providers) {
      p.used = 0;
      p.quotaHit = false;
    }
  }
  function emailState(email) {
    const key = String(email || "").toLowerCase();
    let s = perEmail.get(key);
    if (!s || now() - s.dayStart >= DAY) { s = { dayStart: now(), day: 0, hourStart: now(), hour: 0 }; perEmail.set(key, s); }
    if (now() - s.hourStart >= HOUR) { s.hourStart = now(); s.hour = 0; }
    return s;
  }
  function usable() {
    return providers.filter(p => !p.quotaHit && p.used < p.cap);
  }
  function reserve(kind, email) {
    rollDay();
    if (!providers.length) throw new Error("메일 발송 설정이 없어.");
    if (!usable().length || dayCount >= totalDaily) throw new Error(LIMIT_ERROR);
    // 로그인은 하루가 끝나도 보낼 수 있어야 한다. 낮은 우선순위 메일은 예약분을 건드리지 못한다.
    if (kind !== "login" && totalDaily - dayCount <= loginReserve) throw new Error(PRIORITY_ERROR);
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
      const e = new Error("Resend " + r.status + " " + detail.slice(0, 200));
      e.status = r.status;
      throw e;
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
      const e = new Error("Brevo " + r.status + " " + detail.slice(0, 200));
      e.status = r.status;
      throw e;
    }
  }
  const senders = { resend: sendResend, brevo: sendBrevo };

  async function send({ to, subject, html, kind = "login" }) {
    reserve(kind, to);
    let attempted = false;
    for (const provider of usable()) {
      attempted = true;
      try {
        await senders[provider.name]({ to, subject, html });
        provider.used++;
        return provider.name;
      } catch (e) {
        if (e && e.status === 429) {
          provider.quotaHit = true;
          log.error("메일 업체 하루 한도 소진(" + provider.name + "): 오늘은 다음 업체로 넘어가.");
        } else {
          log.error("메일 발송 실패(" + provider.name + "):", e.message);
        }
      }
    }
    release(kind);
    if (!attempted) throw new Error(LIMIT_ERROR);
    throw new Error("인증 메일을 보내지 못했어. 잠시 후 다시 시도해 줘.");
  }

  function budget() {
    rollDay();
    return {
      day: dayKey,
      total: totalDaily,
      capacity: providerCapacity,
      used: dayCount,
      remaining: Math.max(0, totalDaily - dayCount),
      loginReserve,
      kinds: { ...kindCount },
      providers: providers.map(p => ({ name: p.name, cap: p.cap, used: p.used, quotaHit: p.quotaHit })),
    };
  }

  return {
    ready: providers.length > 0,
    providers: providers.map(p => p.name),
    send,
    budget,
    _t: { parseSender, reserve, release, limits, loginReserve, get dayCount() { return dayCount; } },
  };
}

module.exports = { createMailer, parseSender };
