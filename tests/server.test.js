"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createServer, APP_ID, APP_VERSION } = require("../server.js");

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

test("다운로드 껍데기 서버", async (t) => {
  const server = createServer();
  const port = await listen(server);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${port}`;

  await t.test("health는 새 앱 정보를 반환하고 E2E 기능은 없다", async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.app, APP_ID);
    assert.equal(body.version, APP_VERSION);
    assert.ok(body.features.includes("translate"));
    assert.ok(body.features.includes("tone-warning"));
    assert.ok(body.features.includes("relationship-thermometer"));
    assert.ok(body.features.includes("voice-interpreter"));
    assert.equal(body.features.includes("e2e"), false);
  });

  await t.test("랜딩 페이지를 제공한다", async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    const html = await res.text();
    assert.match(html, /MySocial/);
    assert.match(html, /mysocial\.apk/);
    assert.match(html, /releases\/download\/ios-latest\/mysocial\.ipa/);
    assert.match(html, /id="desktop"/);
    assert.match(html, /PC\/Mac에 앱으로 설치/);
    assert.match(html, /id="blocked-android"/);
    assert.match(html, /id="blocked-ios"/);
    assert.match(html, /Play Protect/);
    assert.match(html, /Play 프로텍트로 앱 검사/);
    assert.match(html, /개발자 모드/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  });

  await t.test("앱 미리보기 정적 자산을 제공한다", async () => {
    const res = await fetch(`${base}/app/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /core\/tone\.js/);
    assert.match(html, /core\/web-translate\.js/);
    assert.match(html, /manifest\.webmanifest/);
    assert.match(html, /id="installBtn"/);
    assert.match(html, /id="liveThermoCard"/);
    assert.match(html, /id="liveThermoValue"/);
    assert.match(html, /id="installHelpCard"/);
    assert.match(html, /id="restrictedHint"/);
    assert.match(html, /id="restrictedSettingsBtn"/);
    assert.match(html, /제한된 설정 허용/);
    assert.match(html, /Play 프로텍트로 앱 검사/);
    assert.match(html, /id="toggleTranslateAll"/);
    assert.match(html, /id="setTranslateAll"/);
    assert.match(html, /id="translateAllHint"/);
    assert.match(html, /전체 번역/);
    assert.match(html, /id="updateCard"/);
    assert.match(html, /id="checkUpdateBtn"/);
    assert.match(html, /자동 업데이트/);
    const appJs = await fetch(`${base}/app/app.js`);
    assert.equal(appJs.status, 200);
    const appJsText = await appJs.text();
    assert.match(appJsText, /renderLiveThermo/);
    assert.match(appJsText, /accessibilityBound/);
    assert.match(appJsText, /checkForUpdate/);
    assert.match(appJsText, /downloadAndInstallUpdate/);
    assert.match(appJsText, /updateProgress/);
    assert.match(appJsText, /translateAll/);
    assert.match(appJsText, /setTranslateAll/);
    const wt = await fetch(`${base}/app/core/web-translate.js`);
    assert.equal(wt.status, 200);
    const js = await fetch(`${base}/app/core/tone.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/);
    const manifest = await fetch(`${base}/app/manifest.webmanifest`);
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers.get("content-type"), /manifest\+json/);
    const manifestJson = await manifest.json();
    assert.equal(manifestJson.display, "standalone");
    assert.ok(manifestJson.icons.some((icon) => icon.sizes === "512x512"));
    assert.ok(manifestJson.shortcuts.length >= 2);
    const icon512 = await fetch(`${base}/app/icons/icon-512.png`);
    assert.equal(icon512.status, 200);
    assert.equal(icon512.headers.get("content-type"), "image/png");
    const sw = await fetch(`${base}/app/sw.js`);
    assert.equal(sw.status, 200);
    const swText = await sw.text();
    assert.match(swText, /fetch/);
    assert.match(swText, /web-translate\.js/);
  });

  await t.test("자동 업데이트용 버전 메타데이터를 제공한다", async () => {
    const res = await fetch(`${base}/api/app-version`);
    assert.equal(res.status, 200);
    const body = await res.json();
    const metaPath = path.join(__dirname, "..", "public", "downloads", "mysocial-version.json");
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    assert.deepEqual(body, meta);
    assert.ok(body.versionCode > 0);
    assert.ok(/^\d+\.\d+\.\d+$/.test(body.versionName));
    assert.match(body.url, /^\/downloads\/mysocial\.apk$/);
    assert.match(body.sha256, /^[0-9a-f]{64}$/);
    assert.ok(body.size > 0);
    const manifest = fs.readFileSync(path.join(__dirname, "..", "android", "app", "src", "main", "AndroidManifest.xml"), "utf8");
    assert.match(manifest, /REQUEST_INSTALL_PACKAGES/);
    assert.match(manifest, /UpdateInstallReceiver/);
    const javaRoot = path.join(__dirname, "..", "android", "app", "src", "main", "java", "com", "seutengim8", "mysocial");
    const prefs = fs.readFileSync(path.join(javaRoot, "AssistantPrefs.java"), "utf8");
    assert.match(prefs, /KEY_TRANSLATE_ALL/);
    assert.match(prefs, /boolean translateAll/);
    const access = fs.readFileSync(path.join(javaRoot, "SnsAccessibilityService.java"), "utf8");
    assert.match(access, /AssistantPrefs\.translateAll/);
    assert.match(access, /applyInline/);
    assert.match(access, /renderInline/);
    assert.match(access, /ALLOWED_PACKAGES/);
    assert.match(access, /isSupportedPackage/);
    assert.match(access, /isPassword/);
    assert.match(access, /isScrollable/);
    assert.match(access, /TYPE_ACCESSIBILITY_OVERLAY/);
    assert.match(access, /ChatLog\.add\(this, now, pkg, conv, text, fromMe, true\)/);
    assert.match(access, /presetStyle/);
    assert.match(access, /scheduleScrollScan/);
    assert.match(access, /arrivalLang/);
    const translation = fs.readFileSync(path.join(javaRoot, "TranslationHelper.java"), "utf8");
    assert.match(translation, /localizeNumbers/);
    assert.match(translation, /"만"/);
    const prefsArrival = fs.readFileSync(path.join(javaRoot, "AssistantPrefs.java"), "utf8");
    assert.match(prefsArrival, /KEY_ARRIVAL_LANG/);
    assert.match(prefsArrival, /arrivalLang/);
    const indexHtml = fs.readFileSync(path.join(__dirname, "..", "app", "index.html"), "utf8");
    assert.match(indexHtml, /id="setArrivalLang"/);
    assert.match(indexHtml, /실시간 도착 번역/);
    assert.match(indexHtml, /id="setAllowOtherApps"/);
    assert.match(indexHtml, /실시간 타 앱 번역/);
    assert.match(access, /allowOtherApps|isAllowedPackage/);
    assert.match(access, /isAllowedPackage/);
    assert.match(access, /refreshPackageFilter/);
    assert.match(access, /isSensitiveOtherPackage/);
    assert.match(access, /SENSITIVE_HINTS/);
    assert.match(access, /setServiceInfo/);
    assert.match(access, /packageNames = null/);
    assert.match(prefsArrival, /KEY_ALLOW_OTHER_APPS/);
    const privacyOther = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
    assert.match(privacyOther, /실시간 타 앱 번역/);
    assert.match(privacyOther, /기본값은 꺼짐/);
    assert.doesNotMatch(access, /takeScreenshot/);
    assert.doesNotMatch(access, /canTakeScreenshot/);
    assert.doesNotMatch(access, /sampleStyle/);
    assert.doesNotMatch(access, /lastShot/);
    assert.doesNotMatch(access, /styleCache/);
    assert.doesNotMatch(access, /showAllTranslations/);
    const a11yXml = fs.readFileSync(path.join(__dirname, "..", "android", "app", "src", "main", "res", "xml", "accessibility_service_config.xml"), "utf8");
    assert.match(a11yXml, /notificationTimeout="50"/);
    assert.doesNotMatch(a11yXml, /canTakeScreenshot/);
    const pkgMatch = a11yXml.match(/android:packageNames="([^"]+)"/);
    assert.ok(pkgMatch, "packageNames whitelist missing");
    const xmlPkgs = pkgMatch[1].split(",").map((s) => s.trim()).sort();
    const javaMatch = access.match(/ALLOWED_PACKAGES\s*=\s*Collections\.unmodifiableSet\(new HashSet<>\(Arrays\.asList\(([\s\S]*?)\)\)\)/);
    assert.ok(javaMatch, "ALLOWED_PACKAGES list missing");
    const javaPkgs = (javaMatch[1].match(/"[^"]+"/g) || []).map((s) => s.replace(/"/g, "")).sort();
    assert.deepEqual(javaPkgs, xmlPkgs);
    assert.ok(xmlPkgs.includes("com.kakao.talk"));
    assert.ok(xmlPkgs.includes("jp.naver.line.android"));
    assert.ok(xmlPkgs.includes("com.discord"));
    assert.ok(xmlPkgs.includes("org.telegram.messenger"));
    assert.ok(xmlPkgs.includes("com.instagram.android"));
    assert.equal(xmlPkgs.some((p) => /bank|messaging|sms/i.test(p)), false);
    const chatLog = fs.readFileSync(path.join(javaRoot, "ChatLog.java"), "utf8");
    assert.match(chatLog, /recent\(Context[^)]*String conv/);
    assert.match(chatLog, /approx/);
    const realtime = fs.readFileSync(path.join(javaRoot, "RealtimeAnalyzer.java"), "utf8");
    assert.match(realtime, /approx/);
    assert.match(realtime, /NEG_BEFORE/);
    assert.doesNotMatch(realtime, /Aggressive/);
    const privacy = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
    assert.match(privacy, /카카오톡/);
    assert.match(privacy, /비밀번호/);
    assert.match(privacy, /스크린샷/);
    assert.match(privacy, /허용 목록/);
    const overlay = fs.readFileSync(path.join(javaRoot, "SnsOverlayService.java"), "utf8");
    assert.match(overlay, /ACTION_SHOW/);
    assert.doesNotMatch(overlay, /ACTION_SHOW_INLINE/);
    assert.doesNotMatch(overlay, /showAllTranslations/);
  });

  await t.test("경로 traversal을 막는다", async () => {
    const res = await fetch(`${base}/..%2fserver.js`);
    assert.ok([400, 404].includes(res.status));
    const body = await res.text();
    assert.equal(body.includes("createServer"), false);
  });

  await t.test("지원하지 않는 메서드는 405", async () => {
    const res = await fetch(`${base}/api/health`, { method: "POST" });
    assert.equal(res.status, 405);
  });

  await t.test("HEAD 요청은 본문 없이 200", async () => {
    const res = await fetch(`${base}/api/health`, { method: "HEAD" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "");
  });

  await t.test("없는 경로는 404 JSON", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "not_found");
  });
});
