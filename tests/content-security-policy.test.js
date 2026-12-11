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
    "public/landing.html",
    "public/guide.html",
    "public/download.html",
    "legal/terms.html",
    "legal/privacy.html",
    "mysocial-admin.html",
  ]) {
    assert.doesNotMatch(read(file), /<script\b(?![^>]*\bsrc=)[^>]*>/i, file);
  }

  for (const file of [
    "public/landing.html",
    "public/guide.html",
    "public/download.html",
    "legal/terms.html",
    "legal/privacy.html",
  ]) {
    assert.match(read(file), /<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-2632904771538153"/, file);
  }
  assert.doesNotMatch(read("public/index.html"), /pagead2\.googlesyndication\.com/);

  assert.match(read("mysocial-admin.html"), /src="\/admin\.js"/);
});

test("public site separates informational pages from the logged-in app", () => {
  const server = read("server.js");
  assert.match(server, /app\.get\("\/",\s*\(q,\s*s\)\s*=>\s*s\.sendFile\(path\.join\(PUB,\s*"landing\.html"\)\)\);/);
  assert.match(server, /app\.get\("\/app",\s*\(q,\s*s\)\s*=>\s*s\.sendFile\(path\.join\(PUB,\s*"index\.html"\)\)\);/);
  assert.match(server, /app\.get\("\/guide",\s*\(q,\s*s\)\s*=>\s*s\.sendFile\(path\.join\(PUB,\s*"guide\.html"\)\)\);/);
  assert.ok(server.indexOf('app.get("/",') < server.indexOf("app.use(express.static(PUB))"));
  assert.match(read("public/manifest.webmanifest"), /"start_url":\s*"\/app"/);

  const robots = read("public/robots.txt");
  assert.match(robots, /^User-agent: \*\s+Allow: \/\s+Disallow: \/api\/\s+Disallow: \/admin\s+Disallow: \/app/m);
  assert.match(robots, /Sitemap: https:\/\/themysocialkorea\.com\/sitemap\.xml/);
  assert.match(read("public/sitemap.xml"), /https:\/\/themysocialkorea\.com\/guide/);
});

test("privacy policy explains Google advertising cookies and opt-out choices", () => {
  const privacy = read("legal/privacy.html");
  assert.match(privacy, /Google AdSense/);
  assert.match(privacy, /https:\/\/www\.google\.com\/settings\/ads/);
  assert.match(privacy, /https:\/\/www\.aboutads\.info\/choices/);
});

test("ads.txt authorizes the publisher used by public pages", () => {
  const publisher = read("public/landing.html").match(/client=ca-(pub-\d+)/)[1];
  assert.equal(read("public/ads.txt").trim(), `google.com, ${publisher}, DIRECT, f08c47fec0942fa0`);
});
