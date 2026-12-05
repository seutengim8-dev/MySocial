"use strict";
/*
 * MySocial 저장소 계층 (4.6)
 *
 * 예전: 컬렉션 전체를 JSON 한 덩어리로 mysocial_data 테이블에 통째로 덮어씀.
 * 지금: 컬렉션마다 진짜 테이블(ms_*)이 있고, 바뀐 행만 INSERT/UPDATE/DELETE 한다.
 *
 * - server.js 의 핸들러는 그대로 db.users, db.messages ... 배열을 쓰고 save("messages")를 부른다.
 * - save()는 마지막으로 저장한 상태와 비교해서 "바뀐 행"만 DB에 쓴다. (전체 덮어쓰기 없음)
 * - presence(접속 신호)와 calls(통화 신호)는 일시적인 데이터라서 DB에 저장하지 않는다.
 * - 처음 시작할 때 예전 mysocial_data 의 내용을 새 테이블로 한 번만 옮긴다. (예전 테이블은 그대로 남겨둠)
 *
 * save() 동작:
 * - 같은 컬렉션에 대한 쓰기는 큐로 직렬화된다.
 * - 실패 시 반환된 Promise는 reject 된다 (호출자가 await 해서 에러를 알 수 있음).
 * - 큐 자체는 다음 쓰기를 계속 받는다 (한 번 실패했다고 이후 저장이 막히지 않음).
 */
const fs = require("fs"), path = require("path");
const { databasePoolConfig, resolveDatabaseSslMode } = require("./lib/database-ssl");

// [객체 키, 컬럼 이름, 종류, 기본값]  종류: text | bool | ts | json | arr(text[])
const SPECS = {
  users: { table: "ms_users", pk: ["id"], cols: [
    ["id", "id", "text"], ["email", "email", "text"], ["passwordHash", "password_hash", "text"],
    ["display_name", "display_name", "text"], ["role", "role", "text"], ["suspended", "suspended", "bool"],
    ["email_verified", "email_verified", "bool"], ["admin_granted_by", "admin_granted_by", "text"],
    ["terms_version", "terms_version", "text"], ["terms_agreed_at", "terms_agreed_at", "ts"],
    ["created_at", "created_at", "ts"], ["profile", "profile", "json", {}]] },
  messages: { table: "ms_messages", pk: ["id"], cols: [
    ["id", "id", "text"], ["from", "from_user", "text"], ["to", "to_user", "text"], ["content", "content", "text"],
    ["file", "file", "json"], ["reactions", "reactions", "json", []], ["created_at", "created_at", "ts"],
    ["read_at", "read_at", "ts"], ["edited_at", "edited_at", "ts"], ["deleted_at", "deleted_at", "ts"]] },
  friends: { table: "ms_friends", pk: ["id"], cols: [
    ["id", "id", "text"], ["from", "from_user", "text"], ["to", "to_user", "text"], ["status", "status", "text"]] },
  groups: { table: "ms_groups", pk: ["id"], cols: [
    ["id", "id", "text"], ["name", "name", "text"], ["owner", "owner", "text"], ["members", "members", "arr"],
    ["created_at", "created_at", "ts"]] },
  groupMessages: { table: "ms_group_messages", pk: ["id"], cols: [
    ["id", "id", "text"], ["group", "group_id", "text"], ["sender", "sender", "text"], ["content", "content", "text"],
    ["reactions", "reactions", "json", []], ["created_at", "created_at", "ts"]] },
  reports: { table: "ms_reports", pk: ["id"], cols: [
    ["id", "id", "text"], ["reporter", "reporter", "text"], ["reported", "reported", "text"], ["reelId", "reel_id", "text"],
    ["reason", "reason", "text"], ["status", "status", "text"], ["handled_by", "handled_by", "text"],
    ["handled_at", "handled_at", "ts"], ["created_at", "created_at", "ts"]] },
  blocks: { table: "ms_blocks", pk: ["owner", "target"], cols: [
    ["owner", "owner", "text"], ["target", "target", "text"]] },
  reels: { table: "ms_reels", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["url", "url", "text"], ["caption", "caption", "text"],
    ["likes", "likes", "arr"], ["created_at", "created_at", "ts"]] },
  selfMessages: { table: "ms_self_messages", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["content", "content", "text"], ["created_at", "created_at", "ts"]] },
  alarms: { table: "ms_alarms", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["label", "label", "text"], ["fireAt", "fire_at", "ts"],
    ["repeat", "repeat", "bool"], ["created_at", "created_at", "ts"]] },
  pushSubscriptions: { table: "ms_push_subscriptions", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["subscription", "subscription", "json"], ["created_at", "created_at", "ts"]] },
  deviceTokens: { table: "ms_device_tokens", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["platform", "platform", "text"], ["token", "token", "text"],
    ["voipToken", "voip_token", "text"], ["created_at", "created_at", "ts"], ["updated_at", "updated_at", "ts"]] },
  // 운영자 로그는 배열이 최신순(unshift)이라서 desc: 불러올 때 seq 내림차순으로 읽는다.
  adminLogs: { table: "ms_admin_logs", pk: ["id"], desc: true, cols: [
    ["id", "id", "text"], ["actor", "actor", "text"], ["actorName", "actor_name", "text"], ["action", "action", "text"],
    ["target", "target", "text"], ["details", "details", "json", {}], ["created_at", "created_at", "ts"]] },
};
const PERSISTED = Object.keys(SPECS);
const VOLATILE = new Set(["presence", "calls"]); // 저장하지 않는 일시 데이터
const KEYS = [...PERSISTED, "presence", "calls"];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS ms_messages_pair_idx ON ms_messages (from_user, to_user, seq)',
  'CREATE INDEX IF NOT EXISTS ms_messages_to_idx ON ms_messages (to_user, seq)',
  'CREATE INDEX IF NOT EXISTS ms_friends_from_idx ON ms_friends (from_user)',
  'CREATE INDEX IF NOT EXISTS ms_friends_to_idx ON ms_friends (to_user)',
  'CREATE INDEX IF NOT EXISTS ms_groups_members_idx ON ms_groups USING GIN (members)',
  'CREATE INDEX IF NOT EXISTS ms_group_messages_group_idx ON ms_group_messages (group_id, seq)',
  'CREATE INDEX IF NOT EXISTS ms_reports_status_idx ON ms_reports (status)',
  'CREATE INDEX IF NOT EXISTS ms_reels_user_idx ON ms_reels (user_id)',
  'CREATE INDEX IF NOT EXISTS ms_self_messages_user_idx ON ms_self_messages (user_id)',
  'CREATE INDEX IF NOT EXISTS ms_alarms_user_idx ON ms_alarms (user_id)',
  'CREATE INDEX IF NOT EXISTS ms_alarms_fire_idx ON ms_alarms (fire_at)',
  'CREATE INDEX IF NOT EXISTS ms_push_subscriptions_user_idx ON ms_push_subscriptions (user_id)',
  'CREATE INDEX IF NOT EXISTS ms_device_tokens_user_idx ON ms_device_tokens (user_id)',
  'CREATE INDEX IF NOT EXISTS ms_device_tokens_token_idx ON ms_device_tokens (platform, token)',
];

const q = s => '"' + s + '"';
const SQLTYPE = { text: "TEXT", bool: "BOOLEAN NOT NULL DEFAULT false", ts: "TIMESTAMPTZ", json: "JSONB", arr: "TEXT[] NOT NULL DEFAULT '{}'" };
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const kindsOf = spec => [...spec.cols.map(c => c[2]), "json"]; // 마지막은 extra
const namesOf = spec => [...spec.cols.map(c => c[1]), "extra"];

function norm(kind, v, def) {
  switch (kind) {
    case "bool": return !!v;
    case "ts": { if (v == null || v === "") return null; const d = new Date(v); return Number.isFinite(d.getTime()) ? d.toISOString() : null; }
    case "json": return v === undefined || v === null ? (def === undefined ? null : def) : v;
    case "arr": return Array.isArray(v) ? v.filter(x => x != null).map(String) : [];
    default: return v == null ? null : String(v);
  }
}
// 객체 -> 행 값 배열 (정해진 컬럼 + 나머지 키는 extra(JSONB)에 보관해서 데이터가 사라지지 않게 한다)
function toRow(spec, obj) {
  const vals = [], used = new Set();
  for (const [key, , kind, def] of spec.cols) { used.add(key); vals.push(norm(kind, obj[key], def)); }
  let extra = null;
  for (const k of Object.keys(obj)) if (!used.has(k) && obj[k] !== undefined) (extra = extra || {})[k] = obj[k];
  vals.push(extra);
  return vals;
}
// DB 행 -> 객체 (시간은 예전처럼 ISO 문자열로 돌려준다)
function fromRow(spec, row) {
  const o = {};
  if (row.extra && typeof row.extra === "object") Object.assign(o, row.extra);
  for (const [key, col, kind, def] of spec.cols) {
    let v = row[col];
    if (kind === "ts") v = v == null ? null : new Date(v).toISOString();
    else if (kind === "json") v = v == null ? (def === undefined ? null : clone(def)) : v;
    else if (kind === "arr") v = Array.isArray(v) ? v : [];
    else if (kind === "bool") v = !!v;
    o[key] = v;
  }
  return o;
}
const pkValues = (spec, vals) => spec.pk.map(c => vals[spec.cols.findIndex(x => x[1] === c)]);
const placeholder = (kind, n) => kind === "json" ? `$${n}::jsonb` : kind === "ts" ? `$${n}::timestamptz` : kind === "arr" ? `$${n}::text[]` : `$${n}`;
const param = (kind, v) => kind === "json" ? (v === null ? null : JSON.stringify(v)) : v;

function createTableSql(spec) {
  const cols = spec.cols.map(c => `${q(c[1])} ${SQLTYPE[c[2]]}`);
  cols.push(`"extra" JSONB`, `"seq" BIGSERIAL`, `PRIMARY KEY (${spec.pk.map(q).join(",")})`);
  return `CREATE TABLE IF NOT EXISTS ${q(spec.table)} (${cols.join(", ")})`;
}
async function upsertRows(client, spec, rows) {
  const kinds = kindsOf(spec), names = namesOf(spec), nonPk = names.filter(n => !spec.pk.includes(n));
  for (let i = 0; i < rows.length; i += 200) {
    const params = [], tuples = [];
    for (const r of rows.slice(i, i + 200)) {
      const ps = [];
      r.forEach((v, j) => { params.push(param(kinds[j], v)); ps.push(placeholder(kinds[j], params.length)); });
      tuples.push("(" + ps.join(",") + ")");
    }
    await client.query(`INSERT INTO ${q(spec.table)} (${names.map(q).join(",")}) VALUES ${tuples.join(",")} ON CONFLICT (${spec.pk.map(q).join(",")}) DO UPDATE SET ${nonPk.map(n => `${q(n)}=EXCLUDED.${q(n)}`).join(",")}`, params);
  }
}
async function deleteRows(client, spec, pks) {
  for (let i = 0; i < pks.length; i += 1000) {
    const part = pks.slice(i, i + 1000);
    const arrays = spec.pk.map((_, j) => part.map(p => p[j]));
    const unnest = spec.pk.map((_, j) => `$${j + 1}::text[]`).join(",");
    const alias = spec.pk.map((_, j) => `c${j}`).join(",");
    await client.query(`DELETE FROM ${q(spec.table)} AS t USING unnest(${unnest}) AS d(${alias}) WHERE ${spec.pk.map((c, j) => `t.${q(c)}=d.c${j}`).join(" AND ")}`, arrays);
  }
}

// 예전 데이터에 같은 이메일(대소문자만 달라도 같은 것) 계정이 여러 개 있으면
// 유니크 인덱스(lower(email))에 걸려서 서버가 시작을 못 한다.
// 계정 하나만 이메일을 그대로 두고(이메일 인증된 것 > 이미 소문자인 것 > 먼저 만든 것 순서),
// 나머지는 이메일을 바꾸고 정지 상태로 옮긴다. 원래 이메일은 extra.original_email 에 남긴다.
// 예전 mysocial_data 테이블은 건드리지 않으니 원본은 그대로 있다.
function dedupeLegacyUsers(spec, rows, log) {
  const at = key => spec.cols.findIndex(c => c[0] === key);
  const iId = at("id"), iEmail = at("email"), iSusp = at("suspended"), iVer = at("email_verified"), iCreated = at("created_at");
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const time = v => { const n = v[iCreated] ? new Date(v[iCreated]).getTime() : NaN; return Number.isNaN(n) ? Infinity : n; };
  const groups = new Map();
  for (const vals of rows.values()) {
    const email = typeof vals[iEmail] === "string" ? vals[iEmail].trim().toLowerCase() : "";
    if (!email) continue;
    if (!groups.has(email)) groups.set(email, []);
    groups.get(email).push(vals);
  }
  let moved = 0;
  for (const [email, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => ((b[iVer] === true) - (a[iVer] === true)) || ((b[iEmail] === email) - (a[iEmail] === email)) || cmp(time(a), time(b)));
    const keep = list[0];
    for (const v of list.slice(1)) {
      const last = v.length - 1;
      v[last] = Object.assign({}, v[last] || {}, { original_email: v[iEmail], duplicate_of: keep[iId] });
      v[iEmail] = "dup-" + v[iId] + "@duplicate.invalid";
      v[iSusp] = true;
      moved++;
      log.warn("[경고] 예전 데이터에 같은 이메일 계정이 여러 개라 정지 상태로 옮겼어. 남긴 계정:", keep[iId], "/ 옮긴 계정:", v[iId]);
    }
  }
  return moved;
}

function createStorage({ pool, dataDir, log = console }) {
  const db = {}; for (const k of KEYS) db[k] = [];
  const queues = {}, snaps = {};
  for (const k of PERSISTED) snaps[k] = new Map();

  // ---- 파일 저장 모드 (DATABASE_URL 이 없을 때: 내 컴퓨터에서 테스트용) ----
  if (!pool) {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const k of PERSISTED) {
      const f = path.join(dataDir, k + ".json");
      if (!fs.existsSync(f)) fs.writeFileSync(f, "[]");
      db[k] = JSON.parse(fs.readFileSync(f, "utf8"));
    }
  }

  function snapshotOf(k) {
    const spec = SPECS[k], m = new Map();
    for (const obj of db[k]) {
      if (!obj || typeof obj !== "object") continue;
      const vals = toRow(spec, obj), pk = pkValues(spec, vals);
      if (pk.some(v => v == null)) continue;
      m.set(pk.join("\u0001"), { h: JSON.stringify(vals), pk, vals });
    }
    return m;
  }

  // 마지막으로 저장한 상태와 지금 배열을 비교해서 바뀐 행만 DB에 쓴다.
  async function syncCollection(k) {
    const spec = SPECS[k], prev = snaps[k], next = snapshotOf(k), up = [], del = [];
    for (const [key, e] of next) { const p = prev.get(key); if (!p || p.h !== e.h) up.push(e.vals); }
    for (const [key, e] of prev) if (!next.has(key)) del.push(e.pk);
    if (!up.length && !del.length) return;
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      if (up.length) await upsertRows(c, spec, up);
      if (del.length) await deleteRows(c, spec, del);
      await c.query("COMMIT");
    } catch (e) {
      try { await c.query("ROLLBACK"); } catch {}
      throw e;
    } finally { c.release(); }
    snaps[k] = next; // 성공했을 때만 기준 상태를 갱신 -> 실패하면 다음 save에서 다시 시도된다
  }

  /**
   * 컬렉션 저장.
   * - 같은 컬렉션은 큐로 직렬화
   * - 실패 시 반환 Promise는 reject (호출자가 await 해서 알 수 있음)
   * - 내부 큐는 다음 쓰기를 계속 받음
   */
  const save = k => {
    if (VOLATILE.has(k)) return Promise.resolve();
    if (!pool) {
      try {
        fs.writeFileSync(path.join(dataDir, k + ".json"), JSON.stringify(db[k], null, 2));
        return Promise.resolve();
      } catch (err) {
        log.error("파일 저장 실패:", k, err.message);
        return Promise.reject(err);
      }
    }
    const prev = queues[k] || Promise.resolve();
    // 이전 작업이 실패해도 다음 작업은 실행
    const next = prev.catch(() => {}).then(() => syncCollection(k));
    // 큐 체인은 에러를 흡수해서 이후 저장이 막히지 않게 함
    queues[k] = next.catch(err => {
      log.error("DB 저장 실패:", k, err && err.message ? err.message : err);
    });
    // 호출자에게는 실제 성공/실패를 그대로 전달
    return next;
  };
  // 서버가 꺼지기 전에 아직 끝나지 않은 저장을 마무리한다.
  const flushAll = () => Promise.all(Object.values(queues));

  async function ensureSchema(c) {
    await c.query("CREATE TABLE IF NOT EXISTS ms_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    for (const k of PERSISTED) await c.query(createTableSql(SPECS[k]));
    for (const sql of INDEXES) await c.query(sql);
    try { await c.query("CREATE UNIQUE INDEX IF NOT EXISTS ms_users_email_uniq ON ms_users (lower(email))"); }
    catch (e) {
      log.warn("[경고] 이메일 중복 데이터가 있어서 유니크 인덱스를 만들지 못했어:", e.message);
      await c.query("CREATE INDEX IF NOT EXISTS ms_users_email_idx ON ms_users (lower(email))");
    }
  }

  // 예전 mysocial_data(JSON 덩어리) -> 새 테이블. 딱 한 번만 실행되고, 예전 테이블은 지우지 않는다.
  async function importLegacyOnce(c) {
    const done = await c.query("SELECT 1 FROM ms_meta WHERE key='legacy_import_v1'");
    if (done.rowCount) return;
    const has = await c.query("SELECT to_regclass('mysocial_data') AS t");
    const imported = {};
    await c.query("BEGIN");
    try {
      if (has.rows[0].t) {
        for (const k of PERSISTED) {
          const spec = SPECS[k], r = await c.query("SELECT payload FROM mysocial_data WHERE collection=$1", [k]);
          let arr = r.rowCount && Array.isArray(r.rows[0].payload) ? r.rows[0].payload.slice() : [];
          if (spec.desc) arr.reverse(); // 최신순 배열은 오래된 것부터 넣어야 seq 순서가 맞는다
          const rows = new Map();
          for (const obj of arr) {
            if (!obj || typeof obj !== "object") continue;
            const vals = toRow(spec, obj), pk = pkValues(spec, vals);
            if (pk.some(v => v == null)) { log.warn("[경고] 키가 없는 예전 데이터를 건너뛰었어:", k); continue; }
            rows.set(pk.join("\u0001"), vals);
          }
          if (k === "users") dedupeLegacyUsers(spec, rows, log);
          await upsertRows(c, spec, [...rows.values()]);
          imported[k] = rows.size;
        }
      }
      await c.query("INSERT INTO ms_meta(key,value) VALUES('legacy_import_v1',$1)", [JSON.stringify(imported)]);
      await c.query("COMMIT");
    } catch (e) { try { await c.query("ROLLBACK"); } catch {} throw e; }
    log.log("예전 데이터를 새 테이블로 옮겼어:", JSON.stringify(imported));
  }

  async function loadAll() {
    for (const k of PERSISTED) {
      const spec = SPECS[k];
      const r = await pool.query(`SELECT * FROM ${q(spec.table)} ORDER BY "seq" ${spec.desc ? "DESC" : "ASC"}`);
      db[k] = r.rows.map(row => fromRow(spec, row));
      snaps[k] = snapshotOf(k);
    }
  }

  async function initStorage() {
    if (!pool) return;
    const c = await pool.connect();
    try {
      // 배포 중 서버가 잠깐 두 개 떠 있어도 스키마 생성/데이터 이전이 겹치지 않게 잠근다.
      await c.query("SELECT pg_advisory_lock($1)", [7731001]);
      try { await ensureSchema(c); await importLegacyOnce(c); }
      finally { try { await c.query("SELECT pg_advisory_unlock($1)", [7731001]); } catch {} }
    } finally { c.release(); }
    await loadAll();
  }

  return { db, keys: KEYS, save, flushAll, initStorage, pool, _t: { SPECS, toRow, fromRow, createTableSql, syncCollection, snapshotOf } };
}

let pool = null;
if (process.env.DATABASE_URL) {
  const { Pool } = require("pg");
  const sslMode = resolveDatabaseSslMode(process.env.DATABASE_SSL, process.env.RENDER === "true", process.env.DATABASE_SSL_CA);
  pool = new Pool({ ...databasePoolConfig(process.env.DATABASE_URL, sslMode, process.env.DATABASE_SSL_CA), max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
}
module.exports = { ...createStorage({ pool, dataDir: path.join(__dirname, "data") }), createStorage };
