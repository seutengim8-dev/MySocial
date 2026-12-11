"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("active pages use only CSP-allowed external scripts", () => {
  const server = read("server.js");
  assert.doesNotMatch(server, /scriptSrc:\s*\[[^\]]*unsafe-inline/);
  assert.match(server, /scriptSrc:\s*\[[^\]]*"https:\/\/pagead2\.googlesyndication\.com"/);

  for (const file of [
    "public/index.html",
    "public/download.html",
    "legal/terms.html",
    "legal/privacy.html",
    "mysocial-admin.html",
  ]) {
    assert.doesNotMatch(read(file), /<script\b(?![^>]*\bsrc=)[^>]*>/i, file);
  }

  for (const file of ["public/index.html", "public/download.html", "legal/terms.html", "legal/privacy.html"]) {
    assert.match(read(file), /<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-2632904771538153"/, file);
  }

  assert.match(read("mysocial-admin.html"), /src="\/admin\.js"/);
});
