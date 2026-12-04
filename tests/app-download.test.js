const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const script = fs.readFileSync(
  path.join(__dirname, "..", "public", "app-download.js"),
  "utf8"
);

function runScript({
  userAgent,
  nativeInstalled = false,
  pwaInstalled = false,
}) {
  const buttons = [];
  let installListener;
  const window = {
    navigator: { userAgent },
    matchMedia: (query) => ({ matches: pwaInstalled && query.includes("standalone") }),
    Capacitor: { isNativePlatform: () => nativeInstalled },
    document: {
      querySelector: () => ({ appendChild: (button) => buttons.push(button) }),
      createElement: () => ({
        addEventListener: (event, callback) => {
          assert.equal(event, "click");
          window.downloadClick = callback;
        },
        remove: () => buttons.pop(),
      }),
    },
    addEventListener: (event, callback) => {
      assert.equal(event, "appinstalled");
      installListener = callback;
    },
    location: { assign: (url) => { window.locationUrl = url; } },
    console: { warn() {} },
  };
  vm.runInNewContext(script, { window });
  return { buttons, installListener, window };
}

test("download button appears in Android Chrome", () => {
  const { buttons, window } = runScript({
    userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
  });

  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, "📲 앱 다운로드");
  window.downloadClick();
  assert.equal(window.locationUrl, "/download.html");
});

test("download button stays hidden in the native app or installed PWA", () => {
  const installed = runScript({
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36",
    nativeInstalled: true,
  });
  const installedPwa = runScript({
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36",
    pwaInstalled: true,
  });
  assert.equal(installed.buttons.length, 0);
  assert.equal(installedPwa.buttons.length, 0);
});

test("download button disappears after the browser reports installation", () => {
  const { buttons, installListener } = runScript({
    userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36",
  });

  assert.equal(buttons.length, 1);
  installListener();
  assert.equal(buttons.length, 0);
});

test("download button stays hidden outside Android Chrome", () => {
  const { buttons } = runScript({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1",
  });

  assert.equal(buttons.length, 0);
});
