const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const JSZip = require("jszip");
const { createDocumentExportHandler, documentExportHandler } = require("../lib/document-export-http");

const app = express();
app.use(express.json());
app.post("/api/documents/export", (req, res, next) => {
  if (req.headers.authorization !== "test-session") return res.status(401).json({ error: "로그인이 필요해." });
  next();
}, documentExportHandler);

let server;
let endpoint;
test.before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  endpoint = `http://127.0.0.1:${server.address().port}/api/documents/export`;
});
test.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

const content = { title: "회의 자료", sections: [{ heading: "핵심", paragraphs: ["확인할 내용"] }] };

async function post(body, authenticated = true) {
  return fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", ...(authenticated ? { authorization: "test-session" } : {}) },
    body: JSON.stringify(body),
  });
}

for (const format of ["pptx", "docx", "xlsx"]) {
  test(`exports a ${format} attachment`, async () => {
    const response = await post({ format, content });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-disposition"), new RegExp(`mysocial-document\\.${format}`));
    assert.equal(response.headers.get("cache-control"), "no-store");
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    assert.ok(zip.file("[Content_Types].xml"));
  });
}

test("rejects malformed or unauthenticated export requests", async () => {
  assert.equal((await post({ format: "docx", content }, false)).status, 401);
  const invalidFormat = await post({ format: "pdf", content });
  assert.equal(invalidFormat.status, 400);
  assert.match((await invalidFormat.json()).error, /지원하지 않는/);
  const invalidContent = await post({ format: "docx", content: { title: "제목", sections: [] } });
  assert.equal(invalidContent.status, 400);
  assert.match((await invalidContent.json()).error, /제목과 내용/);
});

test("server attaches the real authentication and rate limiter", () => {
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(serverSource, /app\.post\("\/api\/documents\/export", documentExportLimiter, \(q, s\) =>\s*auth\(q, s,/);
});

test("limits concurrent exports and releases slots after completion", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const handler = createDocumentExportHandler(async () => {
    await gate;
    return { contentType: "application/octet-stream", extension: "docx", buffer: Buffer.from("ok") };
  });
  const response = () => ({
    code: 200, headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; return this; },
    send(value) { this.body = value; return this; },
  });
  const first = response(), second = response(), excess = response();
  const pending = [handler({ body: {} }, first), handler({ body: {} }, second)];
  await handler({ body: {} }, excess);
  assert.equal(excess.code, 503);
  assert.equal(excess.headers["Retry-After"], "5");
  release();
  await Promise.all(pending);
  const next = response();
  await handler({ body: {} }, next);
  assert.equal(next.code, 200);
});
