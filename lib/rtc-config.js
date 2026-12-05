"use strict";

const crypto = require("crypto");

const STUN_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

function isMeteredTurnUrl(url) {
  return /^turns?:global\.relay\.metered\.ca(?::\d+)?(?:[/?]|$)/i.test(url);
}

function addMeteredTransportFallbacks(urls) {
  const expanded = [...urls];
  const hasPort = (port) => urls.some((url) =>
    new RegExp(`^turns?:global\\.relay\\.metered\\.ca:${port}(?:\\?|$)`, "i").test(url)
  );

  if (hasPort(80)) expanded.push("turn:global.relay.metered.ca:80?transport=tcp");
  if (hasPort(443)) {
    expanded.push(
      "turn:global.relay.metered.ca:443?transport=tcp",
      "turns:global.relay.metered.ca:443?transport=tcp",
    );
  }

  return [...new Set(expanded)];
}

function buildIceServers({
  turnUrls = "",
  turnSecret = "",
  turnUsername = "",
  turnCredential = "",
  userId = "",
  now = Date.now(),
} = {}) {
  const iceServers = STUN_SERVERS.map((server) => ({ ...server }));
  const urls = addMeteredTransportFallbacks(
    String(turnUrls).split(",").map((url) => url.trim()).filter(Boolean),
  );
  if (!urls.length) return iceServers;

  const usesMetered = urls.some(isMeteredTurnUrl);
  if (usesMetered && !(turnUsername && turnCredential)) {
    const error = new Error("METERED_TURN_CREDENTIALS_REQUIRED");
    error.code = "METERED_TURN_CREDENTIALS_REQUIRED";
    throw error;
  }

  if (turnUsername && turnCredential) {
    iceServers.push({ urls, username: turnUsername, credential: turnCredential });
  } else if (turnSecret) {
    const username = `${Math.floor(now / 1000) + 3600}:${userId}`;
    const credential = crypto.createHmac("sha1", turnSecret).update(username).digest("base64");
    iceServers.push({ urls, username, credential });
  }

  return iceServers;
}

module.exports = { buildIceServers, isMeteredTurnUrl };
