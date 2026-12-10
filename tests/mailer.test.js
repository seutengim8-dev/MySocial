"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMailer, parseSender } = require("../lib/mailer");

const quiet = { log() {}, warn() {}, error() {} };
const baseEnv = { MAIL_FROM: "MySocial <no-reply@example.com>", RESEND_API_KEY: "r", BREVO_API_KEY: "b" };
const okResponse = { ok: true, status: 200, text: async () => "" };

function fakeFetch(statuses) {
  const calls = [];
  return {
    calls,
    fetch: async (url, options) => {
      calls.push({ url, options });
      const status = statuses[url.includes("resend") ? "resend" : "brevo"] ?? 200;
      return { ok: status < 400, status, text: async () => "detail" };
    },
  };
}

test("parseSender: 이름과 이메일을 나누고, 형식이 없으면 기본 이름을 쓴다", () => {
  assert.deepEqual(parseSender("MySocial <no-reply@example.com>"), { name: "MySocial", email: "no-reply@example.com" });
  assert.deepEqual(parseSender("no-reply@example.com"), { name: "MySocial", email: "no-reply@example.com" });
});

test("send: Resend가 실패하면 Brevo로 폴백하고 발송 업체를 돌려준다", async () => {
  const f = fakeFetch({ resend: 500, brevo: 200 });
  const mailer = createMailer({ env: baseEnv, fetchImpl: f.fetch, log: quiet });
  assert.deepEqual(mailer.providers, ["resend", "brevo"]);
  assert.equal(await mailer.send({ to: "a@b.c", subject: "s", html: "h" }), "brevo");
  assert.equal(f.calls.length, 2);
  assert.match(f.calls[0].url, /resend/);
  assert.match(f.calls[1].url, /brevo/);
});

test("send: 한 업체가 응답하지 않으면 시간 제한이 걸린 요청을 보낸다", async () => {
  let signal;
  const fetchImpl = async (url, options) => {
    signal = options.signal;
    return okResponse;
  };
  const mailer = createMailer({ env: { MAIL_FROM: "a@b.c", RESEND_API_KEY: "r" }, fetchImpl, log: quiet });
  await mailer.send({ to: "x@y.z", subject: "s", html: "h" });
  assert.ok(signal && typeof signal.aborted === "boolean");
});

test("send: 모든 업체가 실패하면 예약을 풀어서 다음 시도가 한도에 막히지 않는다", async () => {
  const f = fakeFetch({ resend: 500, brevo: 500 });
  const mailer = createMailer({
    env: { ...baseEnv, MAIL_DAILY_LIMIT: "1" },
    fetchImpl: f.fetch,
    log: quiet,
  });
  await assert.rejects(mailer.send({ to: "a@b.c", subject: "s", html: "h" }), /보내지 못했어/);
  await assert.rejects(mailer.send({ to: "a@b.c", subject: "s", html: "h" }), /보내지 못했어/);
});

test("send: 가입 메일 일일 한도를 넘으면 다른 업체를 호출하기 전에 거부한다", async () => {
  const f = fakeFetch({});
  const mailer = createMailer({
    env: { ...baseEnv, MAIL_SIGNUP_DAILY_LIMIT: "1" },
    fetchImpl: f.fetch,
    log: quiet,
  });
  await mailer.send({ to: "a@b.c", subject: "s", html: "h", kind: "signup" });
  await assert.rejects(mailer.send({ to: "c@d.e", subject: "s", html: "h", kind: "signup" }), /한도/);
  assert.equal(f.calls.length, 1);
});

test("send: 같은 이메일에는 시간당 5통까지만 보낸다", async () => {
  const f = fakeFetch({});
  const mailer = createMailer({ env: baseEnv, fetchImpl: f.fetch, log: quiet });
  for (let i = 0; i < 5; i++) await mailer.send({ to: "a@b.c", subject: "s", html: "h" });
  await assert.rejects(mailer.send({ to: "A@B.C", subject: "s", html: "h" }), /너무 많이/);
  assert.equal(f.calls.length, 5);
});

test("기본 한도는 업체별 무료 한도를 합쳐서 계산한다", () => {
  const mailer = createMailer({ env: baseEnv, fetchImpl: fakeFetch({}).fetch, log: quiet });
  const b = mailer.budget();
  assert.equal(b.capacity, 400);
  assert.equal(b.total, 400);
  assert.deepEqual(b.providers.map(p => [p.name, p.cap]), [["resend", 100], ["brevo", 300]]);
});

test("한 업체의 하루 한도를 다 쓰면 다음 업체로 넘어간다", async () => {
  const f = fakeFetch({});
  const mailer = createMailer({
    env: { ...baseEnv, MAIL_RESEND_DAILY_LIMIT: "1" },
    fetchImpl: f.fetch,
    log: quiet,
  });
  assert.equal(await mailer.send({ to: "a@b.c", subject: "s", html: "h" }), "resend");
  assert.equal(await mailer.send({ to: "c@d.e", subject: "s", html: "h" }), "brevo");
  assert.equal(f.calls.length, 2);
});

test("429를 받은 업체는 그날 다시 호출하지 않는다", async () => {
  const f = fakeFetch({ resend: 429 });
  const mailer = createMailer({ env: baseEnv, fetchImpl: f.fetch, log: quiet });
  assert.equal(await mailer.send({ to: "a@b.c", subject: "s", html: "h" }), "brevo");
  assert.equal(await mailer.send({ to: "c@d.e", subject: "s", html: "h" }), "brevo");
  assert.equal(f.calls.length, 3);
  assert.match(f.calls[1].url, /brevo/);
  assert.match(f.calls[2].url, /brevo/);
  assert.equal(mailer.budget().providers[0].quotaHit, true);
});

test("한도가 얼마 남지 않으면 로그인 몫을 남기고 가입 메일을 거부한다", async () => {
  const f = fakeFetch({});
  const mailer = createMailer({
    env: { ...baseEnv, MAIL_DAILY_LIMIT: "3", MAIL_LOGIN_RESERVE: "1" },
    fetchImpl: f.fetch,
    log: quiet,
  });
  await mailer.send({ to: "s1@b.c", subject: "s", html: "h", kind: "signup" });
  await mailer.send({ to: "s2@b.c", subject: "s", html: "h", kind: "signup" });
  await assert.rejects(
    mailer.send({ to: "s3@b.c", subject: "s", html: "h", kind: "signup" }),
    /로그인 인증 메일만/,
  );
  assert.equal(await mailer.send({ to: "l1@b.c", subject: "s", html: "h", kind: "login" }), "resend");
});
