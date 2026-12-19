"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

test("PC 선택 번역 앱", async (t) => {
  const pkg = JSON.parse(read("desktop", "package.json"));

  await t.test("portable Windows 앱 설정", () => {
    assert.equal(pkg.main, "main.js");
    assert.equal(pkg.build.productName, "MySocial");
    assert.equal(pkg.build.compression, "normal");
    assert.equal(pkg.build.win.artifactName, "MySocial-PC.exe");
    assert.deepEqual(pkg.build.win.target, [{ target: "portable", arch: ["x64"] }]);
    assert.ok(pkg.build.files.includes("overlay/**/*"));
  });

  await t.test("단축키·오버레이·트레이만 사용하고 화면 캡처는 하지 않는다", () => {
    const main = read("desktop", "main.js");
    assert.match(main, /globalShortcut\.register/);
    assert.match(main, /CommandOrControl\+Alt\+T/);
    assert.match(main, /alwaysOnTop: true/);
    assert.match(main, /showInactive\(\)/);
    assert.match(main, /new Tray\(/);
    assert.match(main, /await clipboard\.readText\(\)/);
    assert.match(main, /await clipboard\.writeText\(/);
    assert.match(main, /WScript\.Shell/);
    assert.match(main, /osascript/);
    assert.match(main, /translateSelection/);
    assert.match(main, /readSelectedText/);
    assert.match(main, /https:\/\/themysocialkorea\.com\/app\//);
    assert.match(main, /contextIsolation: true/);
    assert.match(main, /sandbox: true/);
    assert.match(main, /setWindowOpenHandler/);
    assert.doesNotMatch(main, /desktopCapturer|capturePage|takeScreenshot|getUserMedia|mediaDevices/);
    assert.doesNotMatch(main, /nodeIntegration: true/);
  });

  await t.test("선택 문장만 번역하고 결과를 안전하게 표시한다", () => {
    const lib = read("desktop", "lib", "translate.js");
    assert.match(lib, /translate\.googleapis\.com/);
    assert.match(lib, /sl=auto/);
    assert.match(lib, /MAX_CHARS = 1800/);
    assert.match(lib, /AbortSignal\.timeout/);
    const overlay = read("desktop", "overlay", "index.html");
    assert.match(overlay, /id="translated"/);
    assert.match(overlay, /id="copyBtn"/);
    assert.match(overlay, /id="closeBtn"/);
    assert.match(overlay, /Content-Security-Policy/);
    const overlayJs = read("desktop", "overlay", "overlay.js");
    assert.match(overlayJs, /textContent/);
    assert.doesNotMatch(overlayJs, /innerHTML/);
    assert.match(overlayJs, /Google 번역/);
  });

  await t.test("랜딩·개인정보·README에 PC 앱과 전송 범위를 고지한다", () => {
    const landing = read("public", "index.html");
    assert.match(landing, /id="pcApp"/);
    assert.match(landing, /pc-latest\/MySocial-PC\.exe/);
    assert.match(landing, /MySocial-PC\.exe\.sha256/);
    assert.match(landing, /Ctrl<\/kbd>\+<kbd>Alt<\/kbd>\+<kbd>T/);
    assert.match(landing, /선택한 문장/);
    assert.match(landing, /Google 번역/);
    assert.match(landing, /화면을 자동으로 캡처하거나 다른 앱을 읽지 않아요/);
    const privacy = read("public", "privacy.html");
    assert.match(privacy, /PC 설치형 앱\(선택\)/);
    assert.match(privacy, /선택·복사된 문장만/);
    assert.match(privacy, /Google 번역 서비스로 전송/);
    assert.match(privacy, /화면 자동 캡처·OCR·다른 앱 자동 읽기는 하지 않습니다/);
    const readme = read("README.md");
    assert.match(readme, /Windows 선택 번역 앱/);
    assert.match(readme, /Ctrl\+Alt\+T/);
    assert.match(readme, /pc-latest/);
  });

  await t.test("CI가 EXE와 SHA-256을 pc-latest에 게시한다", () => {
    const workflow = read(".github", "workflows", "build-desktop.yml");
    assert.match(workflow, /windows-latest/);
    assert.match(workflow, /npm run dist:win/);
    assert.match(workflow, /sha256sum MySocial-PC\.exe/);
    assert.match(workflow, /gh release upload pc-latest/);
    assert.match(workflow, /contents: write/);
  });
});