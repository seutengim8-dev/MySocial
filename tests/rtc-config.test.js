"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { buildIceServers, isMeteredTurnUrl } = require("../lib/rtc-config");

test("buildIceServers returns STUN servers without an unconfigured public TURN fallback", () => {
  const servers = buildIceServers();
  assert.deepEqual(servers, [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ]);
});

test("buildIceServers uses configured static TURN credentials and trims URLs", () => {
  const servers = buildIceServers({
    turnUrls: " turn:relay.example.test:3478, turns:relay.example.test:5349 ",
    turnUsername: "configured-user",
    turnCredential: "configured-credential",
  });

  assert.deepEqual(servers.slice(2), [{
    urls: ["turn:relay.example.test:3478", "turns:relay.example.test:5349"],
    username: "configured-user",
    credential: "configured-credential",
  }]);
});

test("buildIceServers adds TCP and TLS fallbacks for Metered relay ports", () => {
  const servers = buildIceServers({
    turnUrls: "turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:443",
    turnUsername: "configured-user",
    turnCredential: "configured-credential",
  });

  assert.deepEqual(servers[2], {
    urls: [
      "turn:global.relay.metered.ca:80",
      "turn:global.relay.metered.ca:443",
      "turn:global.relay.metered.ca:80?transport=tcp",
      "turn:global.relay.metered.ca:443?transport=tcp",
      "turns:global.relay.metered.ca:443?transport=tcp",
    ],
    username: "configured-user",
    credential: "configured-credential",
  });
});

test("isMeteredTurnUrl recognizes only the Metered relay host", () => {
  assert.equal(isMeteredTurnUrl("turn:global.relay.metered.ca:80"), true);
  assert.equal(isMeteredTurnUrl("turns:global.relay.metered.ca:443?transport=tcp"), true);
  assert.equal(isMeteredTurnUrl("turn:relay.example.test:3478"), false);
});

test("buildIceServers refuses to use TURN_SECRET for Metered URLs", () => {
  assert.throws(() => buildIceServers({
    turnUrls: "turn:global.relay.metered.ca:80",
    turnSecret: "coturn-secret",
    userId: "user-123",
  }), { code: "METERED_TURN_CREDENTIALS_REQUIRED" });
});

test("buildIceServers creates expiring credentials from the server-only TURN secret", () => {
  const now = 1_800_000_000_000;
  const secret = "test-only-secret";
  const servers = buildIceServers({
    turnUrls: "turn:relay.example.test:3478",
    turnSecret: secret,
    userId: "user-123",
    now,
  });

  const username = `${Math.floor(now / 1000) + 3600}:user-123`;
  const credential = crypto.createHmac("sha1", secret).update(username).digest("base64");
  assert.deepEqual(servers[2], {
    urls: ["turn:relay.example.test:3478"],
    username,
    credential,
  });
  assert.equal(servers[2].username.includes(secret), false);
});

test("buildIceServers prefers explicit provider credentials when both auth modes are configured", () => {
  const servers = buildIceServers({
    turnUrls: "turn:relay.example.test:3478",
    turnSecret: "coturn-secret",
    turnUsername: "metered-user",
    turnCredential: "metered-credential",
    userId: "user-123",
  });

  assert.deepEqual(servers[2], {
    urls: ["turn:relay.example.test:3478"],
    username: "metered-user",
    credential: "metered-credential",
  });
});

test("buildIceServers omits TURN when configured URLs lack usable credentials", () => {
  const servers = buildIceServers({
    turnUrls: "turn:relay.example.test:3478",
    turnUsername: "configured-user",
  });

  assert.equal(servers.length, 2);
});
