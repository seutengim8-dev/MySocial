"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  applySource,
  availableSources,
  collectSources,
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
