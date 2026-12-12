const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("reels are no longer available from the app or public feed APIs", () => {
  const html = read("public/index.html");
  const client = read("public/public-app-FIXED.js");
  const server = read("server.js");
  for (const id of ["railReels", "reelsView", "reelModal"]) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`));
    assert.doesNotMatch(client, new RegExp(`\\$\\("${id}"\\)`));
  }
  assert.doesNotMatch(server, /app\.(?:get|post)\("\/api\/reels(?:\/:rid\/like)?"/);
  assert.match(server, /app\.delete\("\/api\/reels\/:rid"/);
  assert.match(server, /app\.get\("\/api\/admin\/reels"/);
});
