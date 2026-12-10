"use strict";
/*
 * MySocial 저장소 계층
 *
 * - 컬렉션마다 진짜 테이블(ms_*)이 있고, save()는 마지막 저장 이후 실제로 바뀐 행만 쓴다.
 * - 메시지/그룹 메시지는 양이 가장 많아서 메모리에 올리지 않고 SQL에서 직접 읽고 쓴다.
 *   (db.messages / db.groupMessages 는 빈 배열이며, 서버는 lib/message-store.js 를 쓴다.)
 * - 나머지 컬렉션은 기존 코드 호환을 위해 메모리에 두되, 객체/배열 변경을 프록시로 추적한다.
 *   그래서 메시지가 아닌 저장에서도 전체 컬렉션을 다시 직렬화하지 않는다.
 * - presence/calls 는 일시 데이터라서 DB에 저장하지 않는다.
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
  trustedDevices: { table: "ms_trusted_devices", pk: ["id"], cols: [
    ["id", "id", "text"], ["user", "user_id", "text"], ["hash", "token_hash", "text"],
    ["created_at", "created_at", "ts"], ["expires_at", "expires_at", "ts"]] },
  // 운영자 로그는 배열이 최신순(unshift)이라서 desc: 불러올 때 seq 내림차순으로 읽는다.
  adminLogs: { table: "ms_admin_logs", pk: ["id"], desc: true, cols: [
    ["id", "id", "text"], ["actor", "actor", "text"], ["actorName", "actor_name", "text"], ["action", "action", "text"],
    ["target", "target", "text"], ["details", "details", "json", {}], ["created_at", "created_at", "ts"]] },
};
const PERSISTED = Object.keys(SPECS);
// 메시지류는 SQL 전용. (파일 저장 모드에서는 기존처럼 JSON에 보관한다)
const REMOTE_KEYS = new Set(["messages", "groupMessages"]);
const VOLATILE = new Set(["presence", "calls"]);
const KEYS = [...PERSISTED, "presence", "calls"];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS ms_messages_pair_idx ON ms_messages (from_user, to_user, seq)',
  'CREATE INDEX IF NOT EXISTS ms_messages_to_idx ON ms_messages (to_user, seq)',
  'CREATE INDEX IF NOT EXISTS ms_messages_from_idx ON ms_messages (from_user, seq)',
  'CREATE INDEX IF NOT EXISTS ms_messages_file_url_idx ON ms_messages ((file->>\'url\'))',
  'CREATE INDEX IF NOT EXISTS ms_friends_from_idx ON ms_friends (from_user)',
  'CREATE INDEX IF NOT EXISTS ms_friends_to_idx ON ms_friends (to_user)',
  'CREATE INDEX IF NOT EXISTS ms_groups_members_idx ON ms_groups USING GIN (members)',
  'CREATE INDEX IF NOT EXISTS ms_group_messages_group_idx ON ms_group_messages (group_id, seq)',
  'CREATE INDEX IF NOT EXISTS ms_group_messages_sender_idx ON ms_group_messages (sender)',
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

// ---- 변경 추적 ----------------------------------------------------------
// db.users 같은 배열을 프록시로 감싸서, 행이나 중첩 값이 바뀌면 그 행만 dirty 로 표시한다.
// 전체 배열을 매번 JSON.stringify/toRow 하지 않기 위한 장치다.
function createTracker(k, spec, db, getRaw) {
  const state = {
    dirty: new Set(), removed: new Set(), versions: new WeakMap(), version: 0,
    structureDirty: false, arr: null, entries: new Map(), saves: 0,
  };
  const rawOf = new WeakMap(), proxyOf = new WeakMap();
  const unwrap = v => (v && typeof v === "object" && rawOf.has(v)) ? rawOf.get(v) : v;
  const bump = root => {
    state.version++;
    state.dirty.add(root);
    state.removed.delete(root);
    state.versions.set(root, (state.versions.get(root) || 0) + 1);
  };
  const bumpRemoved = root => {
    state.version++;
    state.removed.add(root);
    state.dirty.delete(root);
    state.versions.set(root, (state.versions.get(root) || 0) + 1);
  };

  function wrap(value, root, topLevel) {
    if (value === null || typeof value !== "object") return value;
    const raw = unwrap(value);
    const cached = proxyOf.get(raw);
    if (cached) return cached;
    const isArray = Array.isArray(raw);
    const handler = isArray ? arrayHandler(raw, root, topLevel) : objectHandler(raw, root);
    const p = new Proxy(raw, handler);
    rawOf.set(p, raw);
    proxyOf.set(raw, p);
    return p;
  }
  function objectHandler(target, root) {
    return {
      get(t, prop, receiver) {
        const v = Reflect.get(t, prop, receiver);
        if (v instanceof Date || Buffer.isBuffer(v)) return v;
        return wrap(v, root, false);
      },
      set(t, prop, value) {
        const v = unwrap(value);
        if (Object.is(t[prop], v)) return true;
        t[prop] = v;
        bump(root);
        return true;
      },
      deleteProperty(t, prop) {
        const had = Object.prototype.hasOwnProperty.call(t, prop);
        const ok = Reflect.deleteProperty(t, prop);
        if (had) bump(root);
        return ok;
      },
    };
  }
  function arrayHandler(target, root, topLevel) {
    const markDirty = items => {
      if (topLevel) for (const item of items) bump(unwrap(item));
      else bump(root);
    };
    const markRemoved = items => {
      if (topLevel) for (const item of items) bumpRemoved(unwrap(item));
      else bump(root);
    };
    return {
      get(t, prop, receiver) {
        if (prop === "push") return (...items) => {
          const vals = items.map(unwrap);
          const n = t.push(...vals);
          markDirty(vals);
          return n;
        };
        if (prop === "unshift") return (...items) => {
          const vals = items.map(unwrap);
          const n = t.unshift(...vals);
          markDirty(vals);
          return n;
        };
        if (prop === "pop") return () => {
          const v = t.pop();
          if (v !== undefined) markRemoved([v]);
          return v;
        };
        if (prop === "shift") return () => {
          const v = t.shift();
          if (v !== undefined) markRemoved([v]);
          return v;
        };
        if (prop === "splice") return (...args) => {
          const normalized = args.map((v, i) => i >= 2 ? unwrap(v) : v);
          const removed = t.splice(...normalized);
          markRemoved(removed);
          markDirty(normalized.slice(2));
          return removed;
        };
        if (prop === "length") return t.length;
        const v = Reflect.get(t, prop, receiver);
        if (typeof v === "function") return v.bind(receiver);
        if (prop === "sort" || prop === "reverse") return () => { const r = Array.prototype[prop].call(t); return r; };
        return wrap(v, topLevel ? unwrap(v) : root, false);
      },
      set(t, prop, value) {
        if (prop === "length") {
          const old = t.length, v = Number(value) >>> 0;
          if (v < old) markRemoved(t.slice(v));
          t.length = v;
          if (v !== old) state.structureDirty = true;
          return true;
        }
        const old = t[prop], v = unwrap(value);
        if (prop === "0" || /^\d+$/.test(String(prop))) {
          if (old !== undefined) markRemoved([old]);
          t[prop] = v;
          markDirty([v]);
          return true;
        }
        if (Object.is(old, v)) return true;
        t[prop] = v;
        if (root) bump(root);
        return true;
      },
      deleteProperty(t, prop) {
        const old = t[prop];
        const ok = Reflect.deleteProperty(t, prop);
        if (old !== undefined) markRemoved([old]);
        return ok;
      },
    };
  }

  function wrapArray(arr) {
    if (!state.arr || state.arr !== arr) {
      const raw = Array.from(arr, unwrap);
      state.arr = new Proxy(raw, arrayHandler(raw, null, true));
    }
    return state.arr;
  }

  function snapshot() {
    const m = new Map();
    for (const obj of db[k]) {
      const raw = unwrap(obj);
      if (!raw || typeof raw !== "object") continue;
      const vals = toRow(spec, raw), pk = pkValues(spec, vals);
      if (pk.some(v => v == null)) continue;
      m.set(pk.join("\u0001"), { h: JSON.stringify(vals), pk, vals });
    }
    return m;
  }

  function captureDirty() {
    const map = new Map();
    for (const raw of state.dirty) map.set(raw, state.versions.get(raw) || 0);
    return map;
  }
  function captureRemoved() {
    const map = new Map();
    for (const raw of state.removed) map.set(raw, state.versions.get(raw) || 0);
    return map;
  }

  function rowsFrom(roots) {
    const out = [];
    for (const raw of roots) {
      if (!raw || typeof raw !== "object") continue;
      const vals = toRow(spec, raw), pk = pkValues(spec, vals);
      if (pk.some(v => v == null)) continue;
      out.push({ key: pk.join("\u0001"), pk, vals });
    }
    return out;
  }

  return { state, wrapArray, snapshot, captureDirty, captureRemoved, rowsFrom, unwrap };
}

function createStorage({ pool, dataDir, log = console }) {
  const db = {}; for (const k of KEYS) db[k] = [];
  const remote = pool ? REMOTE_KEYS : new Set();
  const localKeys = PERSISTED.filter(k => !remote.has(k));
  const queues = {}, trackers = {};
  for (const k of localKeys) trackers[k] = createTracker(k, SPECS[k], db, null);

  // ---- 파일 저장 모드 (DATABASE_URL 이 없을 때: 내 컴퓨터에서 테스트용) ----
  if (!pool) {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const k of PERSISTED) {
      const f = path.join(dataDir, k + ".json");
      if (!fs.existsSync(f)) fs.writeFileSync(f, "[]");
      db[k] = JSON.parse(fs.readFileSync(f, "utf8"));
    }
    for (const k of localKeys) db[k] = trackers[k].wrapArray(db[k]);
    // 예전 파일 저장 모드에 남아 있던 생년월일은 더 보관하지 않는다. (나이 검증은 가입 시점에만)
    for (const u of db.users) if (u && typeof u === "object" && "birth_date" in u) delete u.birth_date;
  }

  async function fullSync(k, tracker) {
    const spec = SPECS[k], state = tracker.state;
    const prev = state.entries, next = tracker.snapshot(), up = [], del = [];
    const versionAtStart = state.version, dirtyAtStart = tracker.captureDirty(), removedAtStart = tracker.captureRemoved();
    for (const [key, e] of next) { const p = prev.get(key); if (!p || p.h !== e.h) up.push(e.vals); }
    for (const [key, e] of prev) if (!next.has(key)) del.push(e.pk);
    if (!up.length && !del.length) {
      state.entries = next;
      state.structureDirty = false;
      if (state.version === versionAtStart) { state.dirty.clear(); state.removed.clear(); }
      return;
    }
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
    state.entries = next;
    // 저장 중에 또 바뀐 행은 다음 save 에서 다시 쓴다.
    for (const [raw, version] of dirtyAtStart) if ((state.versions.get(raw) || 0) === version) state.dirty.delete(raw);
    for (const [raw, version] of removedAtStart) if ((state.versions.get(raw) || 0) === version) state.removed.delete(raw);
    if (state.version === versionAtStart) state.structureDirty = false;
  }

  async function incrementalSync(k, tracker) {
    const spec = SPECS[k], state = tracker.state;
    const dirtyAtStart = tracker.captureDirty(), removedAtStart = tracker.captureRemoved();
    const versionAtStart = state.version;
    const upEntries = tracker.rowsFrom(dirtyAtStart.keys());
    const upKeys = new Set(upEntries.map(e => e.key));
    const del = tracker.rowsFrom(removedAtStart.keys()).filter(e => !upKeys.has(e.key)).map(e => e.pk);
    if (!upEntries.length && !del.length) return; // 키가 아직 없는 행 등은 다음 저장 때 다시 시도
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      if (upEntries.length) await upsertRows(c, spec, upEntries.map(e => e.vals));
      if (del.length) await deleteRows(c, spec, del);
      await c.query("COMMIT");
    } catch (e) {
      try { await c.query("ROLLBACK"); } catch {}
      throw e;
    } finally { c.release(); }
    for (const e of upEntries) state.entries.set(e.key, { h: JSON.stringify(e.vals), pk: e.pk, vals: e.vals });
    for (const e of tracker.rowsFrom(removedAtStart.keys())) if (!upKeys.has(e.key)) state.entries.delete(e.key);
    for (const [raw, version] of dirtyAtStart) if ((state.versions.get(raw) || 0) === version) state.dirty.delete(raw);
    for (const [raw, version] of removedAtStart) if ((state.versions.get(raw) || 0) === version) state.removed.delete(raw);
    if (state.version === versionAtStart) state.structureDirty = false;
    state.saves++;
    // 프록시 밖에서 원본 객체를 직접 고친 경우까지 잡기 위해 아주 가끔 전체 비교를 한다.
    if (state.saves % 500 === 0) state.structureDirty = true;
  }

  async function syncCollection(k) {
    const tracker = trackers[k];
    if (!tracker) return;
    try {
      if (db[k] !== tracker.state.arr || tracker.state.structureDirty) {
        const wrapped = tracker.wrapArray(db[k]);
        db[k] = wrapped;
        await fullSync(k, tracker);
      } else {
        await incrementalSync(k, tracker);
      }
    } catch (e) {
      // 저장이 실패했으면 다음 저장에서 전체 비교로 다시 시도한다(부분 저장 상태를 믿지 않는다).
      tracker.state.structureDirty = true;
      throw e;
    }
  }

  /**
   * 컬렉션 저장.
   * - 같은 컬렉션은 큐로 직렬화
   * - 실패 시 반환 Promise는 reject (호출자가 await 해서 알 수 있음)
   * - 내부 큐는 다음 쓰기를 계속 받음
   */
  const save = k => {
    if (VOLATILE.has(k) || remote.has(k) || !SPECS[k]) return Promise.resolve();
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
    const next = prev.catch(() => {}).then(() => syncCollection(k));
    queues[k] = next.catch(err => {
      log.error("DB 저장 실패:", k, err && err.message ? err.message : err);
    });
    return next;
  };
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
    for (const k of localKeys) {
      const spec = SPECS[k];
      const r = await pool.query(`SELECT * FROM ${q(spec.table)} ORDER BY "seq" ${spec.desc ? "DESC" : "ASC"}`);
      trackers[k].state.entries = new Map();
      const rows = r.rows.map(row => fromRow(spec, row));
      db[k] = trackers[k].wrapArray(rows);
      trackers[k].state.entries = trackers[k].snapshot();
      trackers[k].state.dirty.clear();
      trackers[k].state.removed.clear();
      trackers[k].state.structureDirty = false;
    }
    for (const u of db.users) if (u && typeof u === "object" && "birth_date" in u) delete u.birth_date;
    for (const k of remote) db[k] = [];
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

  return { db, keys: KEYS, save, flushAll, initStorage, reload: loadAll, pool, remoteKeys: remote, _t: { SPECS, toRow, fromRow, createTableSql, syncCollection, snapshotOf: k => trackers[k] && trackers[k].snapshot() } };
}

let pool = null;
if (process.env.DATABASE_URL) {
  const { Pool } = require("pg");
  const sslMode = resolveDatabaseSslMode(process.env.DATABASE_SSL, process.env.RENDER === "true");
  // 쓰기 잠금 전용 연결 1개를 상시 점유하므로 넉넉히 잡는다. keepAlive로 유휴 연결이 끊기지 않게 한다.
  pool = new Pool({ ...databasePoolConfig(process.env.DATABASE_URL, sslMode, process.env.DATABASE_SSL_CA), max: Math.max(5, Number(process.env.PG_POOL_MAX) || 10), idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, keepAlive: true, keepAliveInitialDelayMillis: 10000 });
}
module.exports = { ...createStorage({ pool, dataDir: path.join(__dirname, "data") }), createStorage, SPECS, toRow, fromRow, REMOTE_KEYS };
