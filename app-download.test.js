const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const script = fs.readFileSync(
  path.join(__dirname, "..", "public", "app-download.js"),
  "utf8"
);

const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
const ANDROID_SAMSUNG = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SamsungBrowser/23.0 Chrome/115.0 Mobile Safari/537.36";
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";

function runScript({
  userAgent,
  nativeInstalled = false,
  pwaInstalled = false,
}) {
  const buttons = [];
  let installListener;
  let installPromptListener;
  const window = {
    navigator: { userAgent },
    matchMedia: (query) => ({ matches: pwaInstalled && query.includes("standalone") }),
    Capacitor: { isNativePlatform: () => nativeInstalled },
    document: {
      body: { appendChild: () => {} },
      getElementById: () => null,
      querySelector: () => ({ appendChild: (button) => buttons.push(button) }),
      createElement: () => ({
        className: "",
        innerHTML: "",
        addEventListener: (event, callback) => {
          assert.equal(event, "click");
          window.downloadClick = callback;
        },
        remove: () => buttons.pop(),
      }),
    },
    addEventListener: (event, callback) => {
      if (event === "appinstalled") installListener = callback;
      if (event === "beforeinstallprompt") installPromptListener = callback;
    },
    location: { assign: (url) => { window.locationUrl = url; } },
    console: { warn() {} },
  };
  vm.runInNewContext(script, { window });
  return { buttons, installListener, installPromptListener, window };
}

test("Android Chrome shows an APK download button", () => {
  const { buttons } = runScript({ userAgent: ANDROID_CHROME });

  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, "📲 앱 다운로드 (APK)");
});

test("other Android browsers also get the APK button", () => {
  const { buttons } = runScript({ userAgent: ANDROID_SAMSUNG });
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, "📲 앱 다운로드 (APK)");
});

test("download button stays hidden in the native app or installed PWA", () => {
  const installed = runScript({ userAgent: ANDROID_CHROME, nativeInstalled: true });
  const installedPwa = runScript({ userAgent: ANDROID_CHROME, pwaInstalled: true });
  assert.equal(installed.buttons.length, 0);
  assert.equal(installedPwa.buttons.length, 0);
});

test("download button disappears after the browser reports installation", () => {
  const { buttons, installListener } = runScript({ userAgent: ANDROID_CHROME });

  assert.equal(buttons.length, 1);
  installListener();
  assert.equal(buttons.length, 0);
});

test("Android button downloads the APK instead of starting the PWA install prompt", async () => {
  const { buttons, installPromptListener, window } = runScript({ userAgent: ANDROID_CHROME });
  let prompted = false;
  let prevented = false;
  installPromptListener({
    preventDefault: () => { prevented = true; },
    prompt: () => { prompted = true; },
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  assert.equal(buttons.length, 1);
  await window.downloadClick();
  assert.equal(prevented, true);
  assert.equal(prompted, false);
  assert.equal(window.locationUrl, "/downloads/mysocial.apk");
});

test("iPhone Safari still shows home-screen installation guidance", () => {
  const { buttons, window } = runScript({ userAgent: IPHONE_SAFARI });
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, "📲 홈 화면에 설치");
  window.downloadClick();
  assert.equal(window.locationUrl, undefined);
});

test("download button stays hidden on desktop", () => {
  const { buttons } = runScript({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  });

  assert.equal(buttons.length, 0);
});
