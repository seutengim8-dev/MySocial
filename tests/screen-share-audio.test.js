"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  applySource,
  availableSources,
  collectSources,
  decodePcmFrame,
  initialSource,
  nextSource,
  sourceLabel,
} = require("../public/screen-share-audio");

function track(readyState = "live") {
  return { enabled: true, readyState };
}

test("computer audio is the default when display audio and microphone are available", () => {
  const systemTrack = track();
  const micTrack = track();
  const sources = collectSources(
    { getAudioTracks: () => [systemTrack] },
    { getAudioTracks: () => [micTrack] }
  );

  assert.deepEqual(availableSources(sources), ["system", "microphone"]);
  assert.equal(initialSource(sources), "system");
  assert.equal(nextSource(sources, "system"), "microphone");
  assert.equal(nextSource(sources, "microphone"), "system");
  applySource(sources, "system");
  assert.equal(systemTrack.enabled, true);
  assert.equal(micTrack.enabled, false);
  applySource(sources, "microphone");
  assert.equal(systemTrack.enabled, false);
  assert.equal(micTrack.enabled, true);
});

test("microphone is used if display audio is unavailable; a single source can be muted", () => {
  const micTrack = track();
  const sources = collectSources(
    { getAudioTracks: () => [] },
    { getAudioTracks: () => [micTrack] }
  );

  assert.equal(initialSource(sources), "microphone");
  assert.equal(nextSource(sources, "microphone"), null);
  assert.equal(nextSource(sources, null), "microphone");
  assert.equal(sourceLabel(null), "🔇 소리 꺼짐");
});

test("ended audio tracks are not offered as switchable sources", () => {
  const sources = {
    system: [track("ended")],
    microphone: [track()],
  };
  assert.deepEqual(availableSources(sources), ["microphone"]);
});

test("PCM16 system audio frames decode as normalized mono samples", () => {
  const binary = String.fromCharCode(0x00, 0x40, 0x00, 0x80);
  const decoded = decodePcmFrame({ sampleRate: 24000, channels: 1 }, binary);

  assert.equal(decoded.sampleRate, 24000);
  assert.deepEqual(Array.from(decoded.channelData[0]), [0.5, -1]);
});

test("planar big-endian float audio frames preserve their channels", () => {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setFloat32(0, 0.25, false);
  view.setFloat32(4, -0.5, false);
  view.setFloat32(8, -1, false);
  view.setFloat32(12, 0.5, false);
  const binary = String.fromCharCode(...bytes);
  const decoded = decodePcmFrame({
    sampleRate: 48000,
    channels: 2,
    bitsPerSample: 32,
    isFloat: true,
    nonInterleaved: true,
    bigEndian: true,
  }, binary);

  assert.deepEqual(Array.from(decoded.channelData[0]), [0.25, -0.5]);
  assert.deepEqual(Array.from(decoded.channelData[1]), [-1, 0.5]);
});
