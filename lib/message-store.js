"use strict";
// 메시지/그룹 메시지는 양이 가장 많아서 메모리에 올리지 않는다.
// DATABASE_URL 이 있으면 SQL로만 읽고 쓰고, 로컬 파일 모드에서만 db 배열을 쓴다.
const { SPECS, fromRow, toRow } = require("../db");

const TABLES = {
  messages: { spec: SPECS.messages, table: "ms_messages" },
  groupMessages: { spec: SPECS.groupMessages, table: "ms_group_messages" },
};

const jsonParam = v => v === null || v === undefined ? null : JSON.stringify(v);
const placeholders = (spec, start = 1) => [...spec.cols.map(c => c[2]), "json"].map((kind, i) => {
  const n = start + i;
  return kind === "json" ? `$${n}::jsonb` : kind === "ts" ? `$${n}::timestamptz` : kind === "arr" ? `$${n}::text[]` : `$${n}`;
}).join(",");
const valuesOf = (spec, obj) => toRow(spec, obj).map((v, i) => {
  const kind = [...spec.cols.map(c => c[2]), "json"][i];
  return kind === "json" ? jsonParam(v) : v;
});
const namesOf = spec => [...spec.cols.map(c => c[1]), "extra"];

function createMessageStore({ pool, db, save, log = console }) {
  const remote = !!pool;

  async function insert(kind, message) {
    if (!remote) {
      db[kind].push(message);
      await save(kind);
      return message;
    }
    const { spec, table } = TABLES[kind];
    const names = namesOf(spec);
    const r = await pool.query(
      `INSERT INTO "${table}" (${names.map(n => `"${n}"`).join(",")}) VALUES (${placeholders(spec)}) RETURNING *`,
      valuesOf(spec, message)
    );
    return fromRow(spec, r.rows[0]);
  }

  async function update(kind, id, patch) {
    if (!remote) {
      const m = db[kind].find(x => x.id === id);
      if (!m) return null;
      Object.assign(m, patch);
      await save(kind);
      return m;
    }
    const { spec, table } = TABLES[kind];
    const sets = [], params = [];
    for (const [key, , kindOf] of spec.cols) {
      if (key === "id" || !Object.prototype.hasOwnProperty.call(patch, key)) continue;
      const n = params.length + 1;
      sets.push(`"${spec.cols.find(c => c[0] === key)[1]}"=$${n}${kindOf === "json" ? "::jsonb" : kindOf === "ts" ? "::timestamptz" : ""}`);
      params.push(kindOf === "json" ? jsonParam(patch[key]) : patch[key]);
    }
    if (!sets.length) return getOne(kind, id);
    params.push(id);
    const r = await pool.query(`UPDATE "${table}" SET ${sets.join(",")} WHERE id=$${params.length} RETURNING *`, params);
    return r.rows[0] ? fromRow(spec, r.rows[0]) : null;
  }

  async function getOne(kind, id) {
    if (!remote) return db[kind].find(x => x.id === id) || null;
    const { spec, table } = TABLES[kind];
    const r = await pool.query(`SELECT * FROM "${table}" WHERE id=$1`, [id]);
    return r.rows[0] ? fromRow(spec, r.rows[0]) : null;
  }

  async function listDirect(me, other) {
    if (!remote) return db.messages.filter(m => (m.from === me && m.to === other) || (m.from === other && m.to === me)).slice(-200);
    const r = await pool.query(
      `SELECT * FROM ms_messages
       WHERE (from_user=$1 AND to_user=$2) OR (from_user=$2 AND to_user=$1)
       ORDER BY seq DESC LIMIT 200`,
      [me, other]
    );
    return r.rows.reverse().map(row => fromRow(SPECS.messages, row));
  }

  async function markDirectRead(me, other) {
    if (!remote) {
      let changed = false;
      for (const m of db.messages) {
        if (m.from === other && m.to === me && !m.read_at) { m.read_at = new Date().toISOString(); changed = true; }
      }
      if (changed) await save("messages");
      return;
    }
    await pool.query(
      "UPDATE ms_messages SET read_at=NOW() WHERE from_user=$1 AND to_user=$2 AND read_at IS NULL",
      [other, me]
    );
  }

  // 대화 목록에 필요한 "상대별 마지막 메시지"와 "상대별 마지막 수신 메시지"만 가져온다.
  async function conversationSummaries(me) {
    if (!remote) {
      const last = new Map(), incoming = new Map();
      for (const m of db.messages) {
        if (m.from !== me && m.to !== me) continue;
        const other = m.from === me ? m.to : m.from;
        last.set(other, m);
        if (m.to === me) incoming.set(other, m);
      }
      return { last, incoming };
    }
    const [lastResult, incomingResult] = await Promise.all([
      pool.query(
        `WITH mine AS (
           SELECT m.*, CASE WHEN m.from_user=$1 THEN m.to_user ELSE m.from_user END AS other
           FROM ms_messages m WHERE m.from_user=$1 OR m.to_user=$1
         )
         SELECT DISTINCT ON (other) * FROM mine ORDER BY other, seq DESC`,
        [me]
      ),
      pool.query(
        `WITH mine AS (
           SELECT m.*, CASE WHEN m.from_user=$1 THEN m.to_user ELSE m.from_user END AS other
           FROM ms_messages m WHERE m.to_user=$1
         )
         SELECT DISTINCT ON (other) * FROM mine ORDER BY other, seq DESC`,
        [me]
      ),
    ]);
    const last = new Map(), incoming = new Map();
    for (const row of lastResult.rows) last.set(row.other, fromRow(SPECS.messages, row));
    for (const row of incomingResult.rows) incoming.set(row.other, fromRow(SPECS.messages, row));
    return { last, incoming };
  }

  async function listGroup(groupId, blockedIds = []) {
    if (!remote) return db.groupMessages.filter(m => m.group === groupId && !blockedIds.includes(m.sender)).slice(-200);
    const params = [groupId], filter = blockedIds.length ? " AND NOT (sender = ANY($2::text[]))" : "";
    if (blockedIds.length) params.push(blockedIds);
    const r = await pool.query(`SELECT * FROM ms_group_messages WHERE group_id=$1${filter} ORDER BY seq DESC LIMIT 200`, params);
    return r.rows.reverse().map(row => fromRow(SPECS.groupMessages, row));
  }

  async function deleteGroup(groupId) {
    if (!remote) {
      db.groupMessages = db.groupMessages.filter(m => m.group !== groupId);
      await save("groupMessages");
      return;
    }
    await pool.query("DELETE FROM ms_group_messages WHERE group_id=$1", [groupId]);
  }

  async function toggleReaction(kind, id, userId, emoji) {
    if (!remote) {
      const m = db[kind].find(x => x.id === id);
      if (!m) return null;
      m.reactions = m.reactions || [];
      const i = m.reactions.findIndex(x => x.user === userId && x.emoji === emoji);
      if (i >= 0) m.reactions.splice(i, 1);
      else {
        if (m.reactions.length >= 100 || m.reactions.filter(x => x.user === userId).length >= 5) return { error: "too-many" };
        m.reactions.push({ user: userId, emoji });
      }
      await save(kind);
      return { reactions: m.reactions };
    }
    const { spec, table } = TABLES[kind];
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const r = await c.query(`SELECT * FROM "${table}" WHERE id=$1 FOR UPDATE`, [id]);
      if (!r.rows[0]) { await c.query("ROLLBACK"); return null; }
      const m = fromRow(spec, r.rows[0]);
      m.reactions = Array.isArray(m.reactions) ? m.reactions : [];
      const i = m.reactions.findIndex(x => x.user === userId && x.emoji === emoji);
      if (i >= 0) m.reactions.splice(i, 1);
      else {
        if (m.reactions.length >= 100 || m.reactions.filter(x => x.user === userId).length >= 5) {
          await c.query("ROLLBACK");
          return { error: "too-many" };
        }
        m.reactions.push({ user: userId, emoji });
      }
      await c.query(`UPDATE "${table}" SET reactions=$2::jsonb WHERE id=$1`, [id, JSON.stringify(m.reactions)]);
      await c.query("COMMIT");
      return { reactions: m.reactions };
    } catch (e) {
      try { await c.query("ROLLBACK"); } catch {}
      throw e;
    } finally { c.release(); }
  }

  async function urlInUse(url, exceptId = "") {
    if (!remote) return db.messages.some(m => m.id !== exceptId && m.file && m.file.url === url);
    const r = await pool.query("SELECT 1 FROM ms_messages WHERE file->>'url'=$1 AND id<>$2 LIMIT 1", [url, exceptId]);
    return r.rowCount > 0;
  }

  async function urlsForUser(userId) {
    if (!remote) {
      return [...new Set(db.messages.filter(m => (m.from === userId || m.to === userId) && m.file?.url).map(m => m.file.url))];
    }
    const r = await pool.query(
      "SELECT DISTINCT file->>'url' AS url FROM ms_messages WHERE (from_user=$1 OR to_user=$1) AND file IS NOT NULL",
      [userId]
    );
    return r.rows.map(row => row.url).filter(Boolean);
  }

  async function deleteForUser(userId, emptyGroupIds = []) {
    if (!remote) {
      db.messages = db.messages.filter(m => m.from !== userId && m.to !== userId);
      db.groupMessages = db.groupMessages.filter(m => m.sender !== userId && !emptyGroupIds.includes(m.group));
      await save("messages");
      await save("groupMessages");
      return;
    }
    await pool.query("DELETE FROM ms_messages WHERE from_user=$1 OR to_user=$1", [userId]);
    await pool.query(
      "DELETE FROM ms_group_messages WHERE sender=$1 OR group_id = ANY($2::text[])",
      [userId, emptyGroupIds]
    );
  }

  // 삭제된 메시지에 남아 있는 첨부/반응을 정리하고, 지워도 되는 미디어 주소를 돌려준다.
  async function cleanupDeleted() {
    if (!remote) {
      const urls = new Set();
      let dirty = false;
      for (const m of db.messages) {
        if (!m.deleted_at || (!m.file && !(m.reactions && m.reactions.length))) continue;
        if (m.file?.url) urls.add(m.file.url);
        m.file = null;
        m.reactions = [];
        dirty = true;
      }
      if (dirty) await save("messages");
      return [...urls];
    }
    const r = await pool.query(
      `SELECT id, file->>'url' AS url FROM ms_messages
       WHERE deleted_at IS NOT NULL
         AND (file IS NOT NULL OR (reactions IS NOT NULL AND jsonb_typeof(reactions)='array' AND jsonb_array_length(reactions)>0))`
    );
    if (r.rowCount) {
      await pool.query(
        `UPDATE ms_messages SET file=NULL, reactions='[]'::jsonb
         WHERE deleted_at IS NOT NULL
           AND (file IS NOT NULL OR (reactions IS NOT NULL AND jsonb_typeof(reactions)='array' AND jsonb_array_length(reactions)>0))`
      );
    }
    return [...new Set(r.rows.map(row => row.url).filter(Boolean))];
  }

  return {
    remote,
    insert,
    update,
    getOne,
    listDirect,
    markDirectRead,
    conversationSummaries,
    listGroup,
    deleteGroup,
    toggleReaction,
    urlInUse,
    urlsForUser,
    deleteForUser,
    cleanupDeleted,
  };
}

module.exports = { createMessageStore };
