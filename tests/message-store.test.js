"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMessageStore } = require("../lib/message-store");

function localStore() {
  const db = { messages: [], groupMessages: [] };
  const saved = [];
  const store = createMessageStore({ pool: null, db, save: async k => { saved.push(k); } });
  return { db, saved, store };
}

function fakePool(handler) {
  const queries = [];
  return {
    queries,
    async query(sql, params = []) {
      queries.push({ sql, params });
      return handler ? handler(sql, params) : { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        query: async (sql, params = []) => { queries.push({ sql, params }); return handler ? handler(sql, params) : { rows: [], rowCount: 0 }; },
        release() {},
      };
    },
  };
}

test("local listDirect: 양방향 메시지만 돌려준다", async () => {
  const { db, store } = localStore();
  db.messages.push(
    { id: "1", from: "a", to: "b", content: "hi" },
    { id: "2", from: "b", to: "a", content: "yo" },
    { id: "3", from: "a", to: "c", content: "no" }
  );
  const list = await store.listDirect("a", "b");
  assert.deepEqual(list.map(m => m.id).sort(), ["1", "2"]);
});

test("local markDirectRead: 내가 받은 메시지만 읽음 처리한다", async () => {
  const { db, store, saved } = localStore();
  db.messages.push({ id: "1", from: "b", to: "a" }, { id: "2", from: "a", to: "b" });
  await store.markDirectRead("a", "b");
  assert.ok(db.messages[0].read_at);
  assert.equal(db.messages[1].read_at, undefined);
  assert.ok(saved.includes("messages"));
});

test("local conversationSummaries: 상대별 마지막 메시지와 마지막 수신 메시지를 고른다", async () => {
  const { db, store } = localStore();
  db.messages.push(
    { id: "1", from: "a", to: "b", created_at: "1" },
    { id: "2", from: "b", to: "a", created_at: "2" },
    { id: "3", from: "a", to: "b", created_at: "3" },
    { id: "4", from: "c", to: "a", created_at: "4" }
  );
  const { last, incoming } = await store.conversationSummaries("a");
  assert.equal(last.get("b").id, "3");
  assert.equal(incoming.get("b").id, "2");
  assert.equal(last.get("c").id, "4");
  assert.equal(incoming.get("c").id, "4");
});

test("remote listDirect: SQL 컬럼을 쓰고 결과를 메시지 객체로 되돌린다", async () => {
  const pool = fakePool(() => ({
    rows: [{ id: "1", from_user: "a", to_user: "b", content: "hi", reactions: [], created_at: "2026-01-01T00:00:00.000Z" }],
    rowCount: 1,
  }));
  const store = createMessageStore({ pool, db: {}, save: async () => {} });
  const list = await store.listDirect("a", "b");
  assert.match(pool.queries[0].sql, /from_user=\$1 AND to_user=\$2/);
  assert.equal(list[0].from, "a");
  assert.equal(list[0].to, "b");
  assert.deepEqual(list[0].reactions, []);
});

test("remote conversationSummaries: 상대별 최신 메시지 두 종류를 한 번에 읽는다", async () => {
  const pool = fakePool(() => ({
    rows: [{ other: "b", id: "9", from_user: "b", to_user: "a", reactions: null }],
    rowCount: 1,
  }));
  const store = createMessageStore({ pool, db: {}, save: async () => {} });
  const { last, incoming } = await store.conversationSummaries("a");
  assert.equal(pool.queries.length, 2);
  assert.match(pool.queries[0].sql, /DISTINCT ON \(other\)/);
  assert.equal(last.get("b").id, "9");
  assert.equal(incoming.get("b").id, "9");
});

test("remote cleanupDeleted: 삭제 메시지의 첨부/반응을 비우고 URL을 중복 없이 돌려준다", async () => {
  const pool = fakePool(sql => sql.startsWith("SELECT")
    ? { rows: [{ id: "1", url: "/uploads/a.jpg" }, { id: "2", url: "/uploads/a.jpg" }], rowCount: 2 }
    : { rows: [], rowCount: 2 });
  const store = createMessageStore({ pool, db: {}, save: async () => {} });
  const urls = await store.cleanupDeleted();
  assert.deepEqual(urls, ["/uploads/a.jpg"]);
  assert.match(pool.queries[1].sql, /SET file=NULL, reactions='\[\]'::jsonb/);
});

test("remote urlInUse: 같은 URL을 쓰는 다른 메시지가 있는지 SQL로 확인한다", async () => {
  const pool = fakePool(() => ({ rows: [{}], rowCount: 1 }));
  const store = createMessageStore({ pool, db: {}, save: async () => {} });
  assert.equal(await store.urlInUse("/uploads/a.jpg", "self"), true);
  assert.match(pool.queries[0].sql, /file->>'url'/);
  assert.deepEqual(pool.queries[0].params, ["/uploads/a.jpg", "self"]);
});
