"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

test("native capture requests sharper frames and sends the frame mime type", () => {
  const service = read("android", "app", "src", "main", "java", "com", "seutengim8", "mysocial", "MySocialScreenCaptureService.java");
  const plugin = read("android", "app", "src", "main", "java", "com", "seutengim8", "mysocial", "MySocialScreenCapturePlugin.java");

  assert.match(service, /MAX_EDGE = 1920/);
  assert.match(service, /FRAME_INTERVAL_MS = 40L/);
  assert.match(service, /WEBP_LOSSY/);
  assert.match(service, /setSampleRate\(48000\)/);
  assert.match(service, /onFrame\(byte\[\] frame, int width, int height, String mime\)/);
  assert.match(plugin, /payload\.put\("mime", mime\)/);
  assert.match(plugin, /FLAG_KEEP_SCREEN_ON/);
});

test("screen call uses high bitrate, low latency, and incremental signaling", () => {
  const client = read("public", "screen-call.js");

  assert.match(client, /12000000/);
  assert.match(client, /maxFramerate = 30/);
  assert.match(client, /maintain-resolution/);
  assert.match(client, /jitterBufferTarget = 0/);
  assert.match(client, /captureStream\(30\)/);
  assert.match(client, /preferScreenCodecs/);
  assert.match(client, /sdpAfter=/);
  assert.match(client, /"share-state"/);
});
