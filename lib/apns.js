"use strict";

const http2 = require("node:http2");
const crypto = require("node:crypto");

const ORIGINS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};

function postToApns(origin, note) {
  return new Promise((resolve) => {
    let settled = false;
    const client = http2.connect(origin);
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        client.close();
      } catch {}
      resolve(result);
    };
    client.on("error", () => finish({ ok: false, reason: "connection" }));
    const req = client.request({
      ":method": "POST",
      ":path": note.path,
      "content-type": "application/json",
      "content-length": Buffer.byteLength(note.body),
      ...note.headers,
    });
    req.setEncoding("utf8");
    let status = 0;
    let data = "";
    req.on("response", (headers) => {
      status = Number(headers[":status"]) || 0;
    });
    req.on("data", (chunk) => {
      if (data.length < 2000) data += chunk;
    });
    req.on("end", () => {
      let reason = "";
      try {
        reason = JSON.parse(data).reason || "";
      } catch {}
      finish({ ok: status === 200, status, reason });
    });
    req.on("error", () => finish({ ok: false, reason: "request" }));
    req.setTimeout(10_000, () => {
      req.close();
      finish({ ok: false, reason: "timeout" });
    });
    req.end(note.body);
  });
}

// apn 패키지 대신 APNs HTTP/2 API를 직접 호출한다. (ES256 JWT, 의존성 없음)
function createApnsProvider({
  key,
  keyId,
  teamId,
  bundleId,
  production = false,
  request = postToApns,
  now = Date.now,
}) {
  const origin = production ? ORIGINS.production : ORIGINS.sandbox;
  let cachedToken = "";
  let tokenIssuedAt = 0;

  function jwt() {
    const issuedAt = Math.floor(now() / 1000);
    if (cachedToken && issuedAt - tokenIssuedAt < 50 * 60) return cachedToken;
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const header = encode({ alg: "ES256", kid: keyId });
    const claims = encode({ iss: teamId, iat: issuedAt });
    const signature = crypto
      .sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" })
      .toString("base64url");
    cachedToken = `${header}.${claims}.${signature}`;
    tokenIssuedAt = issuedAt;
    return cachedToken;
  }

  function build(device, payload) {
    const isVoip = payload.kind === "incoming-call" && device.voipToken;
    const token = isVoip ? device.voipToken : device.token;
    const body = isVoip
      ? { ...payload, aps: { "content-available": 1 } }
      : {
          aps: {
            alert: { title: payload.title || "MySocial", body: payload.body || "새 알림이 도착했어." },
            sound: "default",
          },
          ...payload,
        };
    return {
      token,
      path: `/3/device/${encodeURIComponent(token)}`,
      headers: {
        authorization: `bearer ${jwt()}`,
        "apns-topic": isVoip ? `${bundleId}.voip` : bundleId,
        "apns-push-type": isVoip ? "voip" : "alert",
        "apns-priority": isVoip || payload.kind === "incoming-call" ? "10" : "5",
        "apns-expiration": String(Math.floor(now() / 1000) + (isVoip ? 60 : 3600)),
      },
      body: JSON.stringify(body),
    };
  }

  function send(device, payload) {
    if (!device || !(device.voipToken || device.token)) return Promise.resolve({ ok: false, reason: "no-token" });
    return request(origin, build(device, payload));
  }

  return { send, build, jwt };
}

module.exports = { createApnsProvider };
