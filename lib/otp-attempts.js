"use strict";

// 인증번호 시도 횟수는 세션이 아니라 서버 저장소에서 센다.
// 세션 사본을 가진 병렬 요청이 각자 0부터 세는 우회를 막는다.
function createOtpAttempts({ pool, now = Date.now } = {}) {
  const memory = new Map();
  let tableReady = null;
  let hits = 0;

  function ensureTable() {
    if (!pool) return Promise.resolve();
    if (!tableReady) {
      tableReady = pool
        .query(
          `CREATE TABLE IF NOT EXISTS mysocial_otp_attempts (
             attempt_key text PRIMARY KEY,
             attempts integer NOT NULL,
             expires_at timestamptz NOT NULL
           )`,
        )
        .then(() => undefined)
        .catch((e) => {
          tableReady = null;
          throw e;
        });
    }
    return tableReady;
  }

  function rememberLocally(key, limit, ttlMs) {
    const current = memory.get(key);
    const count = !current || current.expiresAt <= now() ? 1 : current.count + 1;
    memory.set(key, { count, expiresAt: now() + ttlMs });
    if (memory.size > 10000) {
      for (const [k, entry] of memory) if (entry.expiresAt <= now()) memory.delete(k);
    }
    return { allowed: count <= limit, count };
  }

  async function hit(key, limit, ttlMs) {
    if (!key) return { allowed: false, count: limit + 1 };
    if (pool) {
      try {
        await ensureTable();
        const r = await pool.query(
          `INSERT INTO mysocial_otp_attempts (attempt_key, attempts, expires_at)
           VALUES ($1, 1, $2)
           ON CONFLICT (attempt_key) DO UPDATE SET
             attempts = CASE WHEN mysocial_otp_attempts.expires_at <= now() THEN 1 ELSE mysocial_otp_attempts.attempts + 1 END,
             expires_at = CASE WHEN mysocial_otp_attempts.expires_at <= now() THEN EXCLUDED.expires_at ELSE mysocial_otp_attempts.expires_at END
           RETURNING attempts`,
          [key, new Date(now() + ttlMs)],
        );
        if (++hits % 100 === 0) {
          pool.query("DELETE FROM mysocial_otp_attempts WHERE expires_at <= now()").catch(() => {});
        }
        const count = Number(r.rows[0].attempts);
        return { allowed: count <= limit, count };
      } catch (e) {
        // DB가 잠깐 흔들려도 인증 자체를 막지는 않되, 카운터는 메모리로 계속 센다.
        console.error("OTP 시도 저장 실패:", e.message);
      }
    }
    return rememberLocally(key, limit, ttlMs);
  }

  function reset(key) {
    if (!key) return;
    memory.delete(key);
    if (pool) pool.query("DELETE FROM mysocial_otp_attempts WHERE attempt_key = $1", [key]).catch(() => {});
  }

  return { hit, reset };
}

module.exports = { createOtpAttempts };
