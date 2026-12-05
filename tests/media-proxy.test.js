"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { resolveTarget } = require("../lib/media-proxy");

const opts = { cloudName: "mysocial-cloud", uploadsDir: "C:/uploads" };

test("serves local uploads by basename only", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  assert.deepEqual(resolveTarget(`/uploads/${id}.jpg`, opts), {
    file: path.join("C:/uploads", `${id}.jpg`),
  });
  assert.equal(resolveTarget("/uploads/../../server.js", opts), null);
  assert.equal(resolveTarget(`/uploads/${id}.exe`, opts), null);
});

test("allows only this cloud's Cloudinary image URLs", () => {
  const url = "https://res.cloudinary.com/mysocial-cloud/image/upload/v1/mysocial/photo.jpg";
  assert.equal(resolveTarget(url, opts).remote.toString(), url);
  assert.equal(resolveTarget("https://res.cloudinary.com/other-cloud/image/upload/v1/a.jpg", opts), null);
  assert.equal(
    resolveTarget("http://res.cloudinary.com/mysocial-cloud/image/upload/v1/a.jpg", opts).remote.toString(),
    "https://res.cloudinary.com/mysocial-cloud/image/upload/v1/a.jpg"
  );
  assert.equal(resolveTarget("https://evil.example/mysocial-cloud/image/upload/a.jpg", opts), null);
});

test("converts HEIC and AVIF delivery URLs to JPEG", () => {
  const heic = resolveTarget(
    "https://res.cloudinary.com/mysocial-cloud/image/upload/v1/mysocial/photo.heic",
    opts
  ).remote.toString();
  assert.match(heic, /\/image\/upload\/f_jpg,q_auto\/v1\/mysocial\/photo\.heic$/);
  const avif = resolveTarget(
    "https://mysocial-cloud.res.cloudinary.com/image/upload/v1/mysocial/photo.avif",
    opts
  ).remote.toString();
  assert.match(avif, /\/image\/upload\/f_jpg,q_auto\/v1\/mysocial\/photo\.avif$/);
});

test("client falls back to the same-origin media proxy", () => {
  const fs = require("node:fs");
  const root = path.join(__dirname, "..");
  const preview = fs.readFileSync(path.join(root, "public", "media-preview.js"), "utf8");
  const server = fs.readFileSync(path.join(root, "server-AWAIT-FIXED-with-self-image.js"), "utf8");
  assert.match(preview, /\/media\?u=/);
  assert.match(server, /app\.get\("\/media"/);
});
