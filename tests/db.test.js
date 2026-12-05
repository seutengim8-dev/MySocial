"use strict";
// db.js 저장 계층 테스트. 진짜 Postgres 없이 가짜 pool(쿼리를 기록만 함)로 동작을 확인한다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");

const { createStorage, _t } = require("../db");
const quiet = { log() {}, warn() {}, error() {} };

// 실행된 SQL을 기록하는 가짜 pool. failOn 에 문자열을 넣으면 그 SQL이 들어간 쿼리에서 에러를 낸다.
// failTimes 를 주면 그 횟수만큼만 실패하고 이후에는 정상 동작한다.
function fakePool() {
  const p = { queries: [], connects: 0, failOn: null, failTimes: Infinity };
  p.connect = async () => {
    p.connects++;
    return {
      query: async (sql, params) => {
        p.queries.push({ sql, params });
        if (p.failOn && sql.includes(p.failOn) && p.failTimes-- > 0) throw new Error("boom");
        return { rows: [], rowCount: 0 };
      },
      release() {},
    };
  };
  return p;
}
const inserts = p => p.queries.filter(x => x.sql.startsWith("INSERT"));
const deletes = p => p.queries.filter(x => x.sql.startsWith("DELETE"));

test("toRow/fromRow: 정해진 컬럼 밖의 키도 extra 로 보관되고 되돌아온다", () => {
  const spec = _t.SPECS.users;
  const user = { id: "u1", email: "a@b.c", display_name: "A", role: "user", profile: { bio: "hi" }, created_at: "2026-01-01T00:00:00.000Z", custom_flag: 42 };
  const vals = _t.toRow(spec, user);
  assert.deepEqual(vals[vals.length - 1], { custom_flag: 42 }); // 마지막 값이 extra
  const names = spec.cols.map(c => c[1]);
  const row = Object.fromEntries(names.map((n, i) => [n, vals[i]]));
  row.extra = vals[vals.length - 1];
  const back = _t.fromRow(spec, row);
  assert.equal(back.id, "u1");
  assert.equal(back.custom_flag, 42);
  assert.deepEqual(back.profile, { bio: "hi" });
  assert.equal(back.suspended, false);
  assert.equal(back.created_at, "2026-01-01T00:00:00.000Z");
});

test("toRow: 잘못된 날짜는 null, 배열 컬럼은 문자열 배열로 정리된다", () => {
  const ts = _t.toRow(_t.SPECS.messages, { id: "m1", created_at: "not-a-date" });
  const iCreated = _t.SPECS.messages.cols.findIndex(c => c[0] === "created_at");
  assert.equal(ts[iCreated], null);
  const g = _t.toRow(_t.SPECS.groups, { id: "g1", members: ["a", null, 3] });
  const iMembers = _t.SPECS.groups.cols.findIndex(c => c[0] === "members");
  assert.deepEqual(g[iMembers], ["a", "3"]);
});

test("createTableSql: 복합 키(blocks)도 PRIMARY KEY 에 둘 다 들어간다", () => {
  const sql = _t.createTableSql(_t.SPECS.blocks);
  assert.match(sql, /PRIMARY KEY \("owner","target"\)/);
});

test("save: 바뀐 행만 쓰고, 변화 없으면 DB에 접속도 안 한다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.users.push({ id: "u1", email: "a@b.c", display_name: "A" }, { id: "u2", email: "b@b.c", display_name: "B" });
  await save("users");
  assert.equal(inserts(pool).length, 1);                 // 한 번의 INSERT 로 2행
  assert.equal(inserts(pool)[0].params.length, 2 * 13);  // 컬럼 12 + extra 1

  const before = pool.connects;
  await save("users");                                    // 변화 없음
  assert.equal(pool.connects, before);

  db.users[0].display_name = "A2";
  await save("users");
  assert.equal(inserts(pool).length, 2);
  assert.equal(inserts(pool)[1].params.length, 13);       // 바뀐 1행만
});

test("save: 배열에서 빠진 행은 DELETE 된다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.users.push({ id: "u1", email: "a@b.c" }, { id: "u2", email: "b@b.c" });
  await save("users");
  db.users = db.users.filter(u => u.id !== "u1");
  await save("users");
  assert.equal(deletes(pool).length, 1);
  assert.deepEqual(deletes(pool)[0].params, [["u1"]]);
});

test("save: DB 오류면 reject 되고 ROLLBACK 한 뒤, 다음 save 에서 다시 시도된다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.selfMessages.push({ id: "s1", user: "u1", content: "memo" });
  pool.failOn = "INSERT";
  await assert.rejects(save("selfMessages"), /boom/);
  assert.ok(pool.queries.some(x => x.sql === "ROLLBACK"));

  pool.failOn = null;
  await save("selfMessages");                              // 실패했던 행이 다시 시도됨
  assert.equal(pool.queries.filter(x => x.sql === "COMMIT").length, 1);
});

test("save: 한 번 실패해도 같은 컬렉션의 다음 저장이 막히지 않는다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.selfMessages.push({ id: "s1", user: "a", content: "memo" });
  pool.failOn = "INSERT";
  pool.failTimes = 1;                                     // 첫 번째 INSERT 만 실패
  const first = save("selfMessages");
  const second = save("selfMessages");
  await assert.rejects(first);
  await second;                                           // 두 번째는 성공해야 한다
  assert.equal(pool.queries.filter(x => x.sql === "COMMIT").length, 1);
});

test("save: 메시지는 SQL 전용이라 메모리 저장 경로가 DB에 쓰지 않는다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.selfMessages.push({ id: "s1", user: "u1" });
  const before = pool.connects;
  await save("messages");
  assert.equal(pool.connects, before);
  assert.equal(inserts(pool).filter(x => x.sql.includes("ms_messages")).length, 0);
});

test("save: presence/calls 는 저장하지 않는다", async () => {
  const pool = fakePool();
  const { db, save } = createStorage({ pool, dataDir: "unused", log: quiet });
  db.presence.push({ user: "u1", last_seen: new Date().toISOString() });
  await save("presence");
  assert.equal(pool.connects, 0);
});

test("파일 모드(DATABASE_URL 없음): JSON 으로 저장하고 다시 읽는다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mysocial-db-"));
  try {
    const a = createStorage({ pool: null, dataDir: dir, log: quiet });
    a.db.selfMessages.push({ id: "s1", user: "u1", content: "memo" });
    await a.save("selfMessages");
    const b = createStorage({ pool: null, dataDir: dir, log: quiet });
    assert.equal(b.db.selfMessages.length, 1);
    assert.equal(b.db.selfMessages[0].content, "memo");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
