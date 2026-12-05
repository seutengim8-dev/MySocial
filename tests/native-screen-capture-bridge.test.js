const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const bridgeSource = fs.readFileSync(
  path.join(__dirname, "..", "public", "native-screen-capture-bridge.js"),
  "utf8"
);

function createBridge(capacitor) {
  const window = { Capacitor: capacitor };
  vm.runInNewContext(bridgeSource, { window });
  return window.MySocialScreenCaptureBridge;
}

test("native screen capture bridge is unavailable in a regular browser", () => {
  assert.equal(createBridge(undefined).getPlugin(), null);
  assert.equal(createBridge({ isNativePlatform: () => false }).getPlugin(), null);
  assert.equal(createBridge({
    isNativePlatform: () => false,
    Plugins: { MySocialScreenCapture: { start() {}, stop() {}, addListener() {} } },
  }).getPlugin(), null);
});

test("native screen capture bridge adapts Capacitor's low-level native APIs", async () => {
  const calls = [];
  const capacitor = {
    isNativePlatform: () => true,
    isPluginAvailable: () => false,
    nativePromise: async (...args) => {
      calls.push(["nativePromise", ...args]);
    },
    addListener: (...args) => {
      calls.push(["addListener", ...args]);
      return { remove: async () => calls.push(["removeListener"]) };
    },
  };
  const plugin = createBridge(capacitor).getPlugin();
  const callback = () => {};
  const listener = plugin.addListener("frame", callback);

  await plugin.start();
  await plugin.stop();
  await listener.remove();

  assert.equal(calls[0][0], "addListener");
  assert.equal(calls[0][1], "MySocialScreenCapture");
  assert.equal(calls[0][2], "frame");
  assert.equal(calls[0][3], callback);
  assert.deepEqual(calls.slice(1, 3).map((call) => call.slice(0, 3)), [
    ["nativePromise", "MySocialScreenCapture", "start"],
    ["nativePromise", "MySocialScreenCapture", "stop"],
  ]);
  assert.deepEqual(calls[3], ["removeListener"]);
});

test("native screen capture bridge recognizes the injected native bridge without a platform flag", () => {
  const calls = [];
  const capacitor = {
    isNativePlatform: () => false,
    nativePromise: async (...args) => calls.push(args),
    addListener: (...args) => {
      calls.push(args);
      return { remove: async () => {} };
    },
  };
  const plugin = createBridge(capacitor).getPlugin();

  assert.ok(plugin);
  assert.equal(typeof plugin.start, "function");
  assert.equal(typeof plugin.stop, "function");
  assert.equal(typeof plugin.addListener, "function");
});

test("native screen capture bridge prefers a registered Capacitor plugin", () => {
  const plugin = { start() {}, stop() {}, addListener() {} };
  const bridge = createBridge({
    isNativePlatform: () => true,
    Plugins: { MySocialScreenCapture: plugin },
  });

  assert.equal(bridge.getPlugin(), plugin);
});
