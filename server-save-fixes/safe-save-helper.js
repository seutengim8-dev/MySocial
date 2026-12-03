/**
 * server.js 상단 (const { pool, db, keys, save, ... } = require("./db"); 아래)에 붙여넣기
 *
 * 사용:
 *   await safeSave("messages");
 *   await safeSave(["friends", "blocks"]);  // 여러 개
 */

async function safeSave(keys) {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of list) {
    await save(k);
  }
}

/**
 * 라우트 안에서 쓰기 편하게:
 *   return withSave(s, "messages", () => {
 *     db.messages.push(m);
 *     return { message: publicMessage(m) };
 *   });
 */
async function withSave(res, keys, fn) {
  try {
    const result = await fn();
    await safeSave(keys);
    if (result !== undefined) res.json(result);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({ error: "저장에 실패했어. 다시 시도해 줘." });
    }
  }
}

module.exports = { safeSave, withSave };
// 또는 server.js에 직접 함수 정의하고 module.exports 빼도 됨
