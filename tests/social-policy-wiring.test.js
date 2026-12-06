const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
const client = fs.readFileSync(path.join(root, "public", "public-app-FIXED.js"), "utf8");
const html = fs.readFileSync(path.join(root, "public", "index.html"), "utf8");
const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "build-android.yml"), "utf8");
const gradle = fs.readFileSync(path.join(root, "android", "app", "build.gradle"), "utf8");

test("server installs process-level rejection handlers and keeps push cleanup errors contained", () => {
  assert.match(server, /process\.on\("unhandledRejection"/);
  assert.match(server, /process\.on\("uncaughtException"[\s\S]{0,200}?process\.exit\(1\)/);
  assert.match(server, /Web Push 정리 실패/);
  assert.match(server, /FCM 정리 실패/);
  assert.match(server, /await adminAudit\(q\.user,\s*"report_status_changed"/);
  assert.match(server, /await adminAudit\(q\.user,\s*"reel_deleted"/);
});

test("direct messages and calls require an accepted friendship", () => {
  const checks =
    server.match(/if\s*\(!areFriends\(db\.friends,\s*q\.user\.id,\s*to\)\)\s*return s\.status\(403\)/g) || [];
  assert.equal(checks.length, 2);
  assert.match(server, /친구가 된 후에만 메시지를 보낼 수 있어/);
  assert.match(server, /친구가 된 후에만 통화할 수 있어/);
  assert.match(server, /friend:\s*areFriends\(db\.friends,\s*q\.user\.id,\s*u\.id\)/);
});

test("group creation sends invitations instead of forcing membership", () => {
  assert.match(server, /members:\s*\[q\.user\.id\],\s*invites:\s*createInvites\(invited/);
  assert.doesNotMatch(server, /let members=\[q\.user\.id,\.\.\.invited\]/);
  assert.match(server, /kind:\s*"group-invite"/);
  assert.match(server, /\/api\/groups\/:gid\/invite\/accept/);
  assert.match(server, /\/api\/groups\/:gid\/invite\/decline/);
  assert.match(server, /그룹을 만든 사람만 초대할 수 있어/);
});

test("registration checks age but does not store the birth date", () => {
  assert.match(server, /const birthDate\s*=\s*clean\(q\.body\.birthDate,\s*10\),\s*age\s*=\s*ageOn\(birthDate\)/);
  assert.match(server, /if\s*\(age\s*<\s*14\)\s*return s\.status\(400\).*만 14세 이상/);
  assert.doesNotMatch(server, /birth_date:c\.birth_date/);
  assert.doesNotMatch(server, /birth_date:birthDate/);
  assert.match(server, /생년월일 자체는 저장하지 않는다/);
  assert.doesNotMatch(server, /over14!==true/);
  assert.match(html, /id="birthDate" type="date"/);
  assert.doesNotMatch(html, /id="agreeAge"/);
  assert.match(client, /birthDate:\$\("birthDate"\)\.value/);
});

test("APNs is sent over the built-in client instead of the abandoned apn package", () => {
  assert.doesNotMatch(server, /require\("apn"\)/);
  assert.match(server, /createApnsProvider\(/);
  assert.match(server, /apnProvider\s*\.\s*send\(device/);
});

test("OTP attempts live server-side and passwords honor the bcrypt byte limit", () => {
  assert.doesNotMatch(server, /attempts:\s*0/);
  assert.doesNotMatch(server, /\+\+c\.attempts/);
  assert.match(server, /otpAttempts\.hit\(/);
  assert.match(server, /Buffer\.byteLength\(pw,\s*"utf8"\)\s*>\s*72/);
});

test("friend removal works from either side", () => {
  assert.match(server, /app\.delete\("\/api\/friends\/:fid"/);
  assert.match(server, /x\.from\s*===\s*q\.user\.id\s*\|\|\s*x\.to\s*===\s*q\.user\.id/);
  assert.match(html, /id="unfriendBtn"/);
  assert.match(client, /\/api\/friends\/"\+f\.id,\{method:"DELETE"\}/);
});

test("client shows group invitations and gates chat behind friendship", () => {
  assert.match(html, /id="groupInvites"/);
  assert.match(client, /renderGroupInvites/);
  assert.match(client, /invite\/accept/);
  assert.match(client, /invite\/decline/);
  assert.match(client, /friendIds\.has\(u\.id\)/);
  assert.match(client, /친구가 된 후에만 메시지와 통화/);
  assert.match(client, /friendUsers\.map/);
});

test("switching back to a conversation repaints it even with cached messages", () => {
  assert.match(client, /if\(lastPaintKey===key&&lastPaintSignatures\.get\(key\)===paintSignature\)return/);
});

test("polling is tiered and pauses while the tab is hidden", () => {
  assert.match(client, /if\(!me\)return/);
  assert.match(client, /if\(document\.visibilityState==="hidden"\)\{/);
  assert.match(client, /if\(callId&&!pollBusy\)/);
  assert.match(client, /pollTick%4===1/);
  assert.match(client, /pollTick%6===1/);
  assert.match(client, /addEventListener\("visibilitychange"/);
});

test("keep-alive workflow pings the health endpoint without touching the database", () => {
  const keepalive = fs.readFileSync(path.join(root, ".github", "workflows", "keepalive.yml"), "utf8");
  assert.match(keepalive, /cron:\s*"\*\/5 \* \* \* \*"/);
  assert.match(keepalive, /https:\/\/themysocialkorea\.com\/api\/health/);
});

test("Android CI builds a release APK with the published signing key", () => {
  assert.match(workflow, /assembleRelease/);
  assert.doesNotMatch(workflow, /assembleDebug/);
  assert.doesNotMatch(workflow, /DEBUG_KEYSTORE/);
  assert.match(workflow, /RELEASE_KEYSTORE_BASE64/);
  assert.match(workflow, /RELEASE_STORE_PASSWORD/);
  assert.match(workflow, /RELEASE_KEY_ALIAS/);
  assert.match(workflow, /RELEASE_KEY_PASSWORD/);
  assert.match(workflow, /apksigner/);
  assert.match(workflow, /EXPECTED_CERT_SHA256/);
  assert.match(workflow, /CN=Android Debug/);
  assert.match(workflow, /app-release\.apk/);
  assert.doesNotMatch(workflow, /storepass android|keypass android/);
});

test("Gradle only signs release builds when a release key is configured", () => {
  assert.match(gradle, /signingConfigs\s*\{/);
  assert.match(gradle, /system\.getenv|System\.getenv/);
  assert.match(gradle, /RELEASE_KEYSTORE_FILE/);
  assert.match(gradle, /RELEASE_KEY_ALIAS/);
  assert.match(gradle, /if \(hasReleaseSigning\) signingConfig signingConfigs\.release/);
  assert.equal(fs.existsSync(path.join(root, "make-keystore.yml")), false);
  const ignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
  assert.match(ignore, /\*\.jks/);
  assert.match(ignore, /keystore\.properties/);
});
