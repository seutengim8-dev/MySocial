"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { createApnsProvider } = require("../lib/apns");

const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const key = privateKey.export({ type: "pkcs8", format: "pem" });

function provider(options = {}) {
  return createApnsProvider({
    key,
    keyId: "KEY123",
    teamId: "TEAM123",
    bundleId: "com.seutengim8.mysocial",
    ...options,
  });
}

test("APNs JWT는 ES256으로 서명되고 50분 동안 재사용된다", () => {
  let clock = 1_700_000_000_000;
  const apns = provider({ now: () => clock });
  const token = apns.jwt();
  const [header, claims, signature] = token.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "ES256", kid: "KEY123" });
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
    iss: "TEAM123",
    iat: Math.floor(clock / 1000),
  });
  assert.equal(
    crypto.verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
    true,
  );
  assert.equal(apns.jwt(), token);
  clock += 51 * 60 * 1000;
  assert.notEqual(apns.jwt(), token);
});

test("VoIP 통화는 voip 토픽으로, 일반 알림은 alert로 보낸다", async () => {
  const calls = [];
  const request = async (origin, note) => {
    calls.push({ origin, note });
    return { ok: true, status: 200 };
  };
  const apns = provider({ production: true, request, now: () => 1_700_000_000_000 });

  await apns.send(
    { token: "device-1", voipToken: "voip-1" },
    { kind: "incoming-call", title: "전화", body: "받을래?" },
  );
  assert.equal(calls[0].origin, "https://api.push.apple.com");
  assert.equal(calls[0].note.path, "/3/device/voip-1");
  assert.equal(calls[0].note.headers["apns-topic"], "com.seutengim8.mysocial.voip");
  assert.equal(calls[0].note.headers["apns-push-type"], "voip");
  assert.equal(calls[0].note.headers["apns-priority"], "10");
  const voip = JSON.parse(calls[0].note.body);
  assert.equal(voip.kind, "incoming-call");
  assert.equal(voip.aps["content-available"], 1);

  await apns.send({ token: "device-2" }, { kind: "message", title: "안녕", body: "새 메시지" });
  assert.equal(calls[1].note.path, "/3/device/device-2");
  assert.equal(calls[1].note.headers["apns-topic"], "com.seutengim8.mysocial");
  assert.equal(calls[1].note.headers["apns-push-type"], "alert");
  const alert = JSON.parse(calls[1].note.body);
  assert.equal(alert.aps.alert.title, "안녕");
  assert.equal(alert.aps.alert.body, "새 메시지");
  assert.equal(alert.kind, "message");
});

test("토큰이 없으면 APNs를 호출하지 않는다", async () => {
  const calls = [];
  const apns = provider({ request: async (...args) => (calls.push(args), { ok: true }) });
  assert.deepEqual(await apns.send({ token: "" }, { kind: "message" }), { ok: false, reason: "no-token" });
  assert.equal(calls.length, 0);
});
