"use strict";
// 로그인 성공 후 기기에 토큰을 남겨, 같은 기기에서는 다음부터 이메일 OTP 없이 로그인하게 한다.
// 토큰은 해시만 저장하고(서버 유출 시 원문 노출 방지), 비밀번호가 맞아야만 검사한다.
const crypto = require("node:crypto");

const DAY = 24 * 60 * 60 * 1000;
const MAX_PER_USER = 5;

const hashToken = token => crypto.createHash("sha256").update(String(token)).digest("hex");
const stamp = ms => new Date(ms).toISOString();
const timeOf = v => {
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : NaN;
};

function removeById(list, id) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].id === id) list.splice(i, 1);
  }
}

function pruneExpired(list, nowMs) {
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    const exp = d && timeOf(d.expires_at);
    if (!d || typeof d.hash !== "string" || !Number.isFinite(exp) || exp <= nowMs) list.splice(i, 1);
  }
}

function issueToken(list, { userId, now = Date.now(), ttlDays = 180, limit = MAX_PER_USER, id } = {}) {
  if (!userId) throw new Error("userId가 필요해.");
  const nowMs = typeof now === "function" ? now() : now;
  pruneExpired(list, nowMs);
  const mine = list.filter(d => d.user === userId).sort((a, b) => timeOf(a.created_at) - timeOf(b.created_at));
  const max = Math.max(1, limit);
  while (mine.length >= max) {
    const oldest = mine.shift();
    removeById(list, oldest.id);
  }
  const token = crypto.randomBytes(32).toString("base64url");
  list.push({
    id: (typeof id === "function" ? id() : id) || crypto.randomUUID(),
    user: userId,
    hash: hashToken(token),
    created_at: stamp(nowMs),
    expires_at: stamp(nowMs + Math.max(1, ttlDays) * DAY),
  });
  return token;
}

function findToken(list, { userId, token, now = Date.now() } = {}) {
  if (!userId || typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  const nowMs = typeof now === "function" ? now() : now;
  pruneExpired(list, nowMs);
  const h = hashToken(token);
  for (const d of list) {
    if (d && d.user === userId && d.hash === h) return d;
  }
  return null;
}

function revokeToken(list, entry) {
  const id = entry && (typeof entry === "string" ? entry : entry.id);
  if (!id) return false;
  const before = list.length;
  removeById(list, id);
  return list.length < before;
}

module.exports = { issueToken, findToken, revokeToken, hashToken };
