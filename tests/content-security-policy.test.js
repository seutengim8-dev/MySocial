"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("active pages use external scripts compatible with a self-only script policy", () => {
  const server = read("server-AWAIT-FIXED-with-self-image.js");
  assert.doesNotMatch(server, /scriptSrc:\[[^\]]*unsafe-inline/);

  for (const file of ["public/index.html", "public/download.html", "mysocial-admin.html"]) {
    assert.doesNotMatch(read(file), /<script\b(?![^>]*\bsrc=)[^>]*>/i, file);
  }

  assert.match(read("public/download.html"), /src="\/download-page\.js"/);
  assert.match(read("mysocial-admin.html"), /src="\/admin\.js"/);
});
