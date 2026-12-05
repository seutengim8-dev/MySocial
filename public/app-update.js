(function () {
  "use strict";

  var cap = window.Capacitor;
  if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return;
  if (typeof cap.getPlatform === "function" && cap.getPlatform() !== "android") return;

  var plugin = cap.Plugins && cap.Plugins.MySocialUpdater;
  var SNOOZE_KEY = "mysocial.update.snoozeUntil";
  var CHECK_KEY = "mysocial.update.lastCheck";
  var SIX_HOURS = 6 * 60 * 60 * 1000;
  var DAY = 24 * 60 * 60 * 1000;
  var latest = null;
  var busy = false;
  var progressBound = false;

  function pluginAvailable() {
    if (typeof cap.isPluginAvailable === "function") {
      try { return cap.isPluginAvailable("MySocialUpdater"); } catch (_) { return false; }
    }
    return !!plugin;
  }

  function snoozed() {
    return Date.now() < Number(localStorage.getItem(SNOOZE_KEY) || 0);
  }

  function snooze() {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + DAY));
    removeBanner();
  }

  function removeBanner() {
    var old = document.getElementById("appUpdateBanner");
    if (old) old.remove();
  }

  function ensureStyle() {
    if (document.getElementById("appUpdateStyle")) return;
    var style = document.createElement("style");
    style.id = "appUpdateStyle";
    style.textContent = [
      "#appUpdateBanner{position:fixed;left:12px;right:12px;bottom:14px;z-index:45;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:13px 15px;background:#17223a;border:1px solid #25334f;border-radius:16px;box-shadow:0 12px 30px #0007;font:14px/1.4 Inter,system-ui,sans-serif;color:#edf3ff;max-width:560px;margin:0 auto}",
      "#appUpdateBanner .ms-update-copy{flex:1 1 240px;min-width:0}",
      "#appUpdateBanner strong{display:block;font-size:14px;margin-bottom:2px}",
      "#appUpdateBanner span{color:#93a4c2;font-size:12px}",
      "#appUpdateBanner .ms-update-actions{display:flex;gap:8px;flex:none}",
      "#appUpdateBanner button{border:0;border-radius:10px;padding:8px 12px;font:inherit;font-weight:700;background:linear-gradient(120deg,#6d8cff,#8b72f4);color:#fff;cursor:pointer}",
      "#appUpdateBanner button[data-ghost]{background:#0d1629;border:1px solid #25334f;color:#edf3ff}",
      "#appUpdateBanner button:disabled{opacity:.55;cursor:default}",
      "@media(max-width:420px){#appUpdateBanner{left:8px;right:8px;bottom:8px;padding:11px 12px}#appUpdateBanner .ms-update-actions{width:100%}#appUpdateBanner button{flex:1}}",
    ].join("");
    document.head.appendChild(style);
  }

  function buildBanner(titleText, descText, primaryText, onPrimary, onLater) {
    removeBanner();
    ensureStyle();
    var box = document.createElement("div");
    box.id = "appUpdateBanner";
    box.setAttribute("role", "status");

    var copy = document.createElement("div");
    copy.className = "ms-update-copy";
    var title = document.createElement("strong");
    title.textContent = titleText;
    var desc = document.createElement("span");
    desc.textContent = descText;
    copy.appendChild(title);
    copy.appendChild(desc);

    var actions = document.createElement("div");
    actions.className = "ms-update-actions";
    var primary = document.createElement("button");
    primary.type = "button";
    primary.textContent = primaryText;
    primary.addEventListener("click", onPrimary);
    var later = document.createElement("button");
    later.type = "button";
    later.dataset.ghost = "1";
    later.textContent = "나중에";
    later.addEventListener("click", onLater);
    actions.appendChild(primary);
    actions.appendChild(later);

    box.appendChild(copy);
    box.appendChild(actions);
    document.body.appendChild(box);
    return { box: box, title: title, desc: desc, primary: primary, later: later };
  }

  function showUpdate(info) {
    latest = info;
    if (snoozed()) return;
    var ui = buildBanner(
      "새 버전 " + info.versionName + "이 나왔어",
      "앱에서 바로 업데이트할 수 있어. 기존 데이터는 그대로 유지돼.",
      "지금 업데이트",
      function () { tryUpdate(ui); },
      snooze
    );
  }

  function tryUpdate(ui) {
    if (busy || !latest) return;
    plugin.canInstall().then(function (res) {
      if (res && res.allowed === false) {
        ui.desc.textContent = "설정에서 MySocial의 '알 수 없는 앱 설치'를 허용한 뒤 다시 눌러 줘.";
        ui.primary.textContent = "다시 시도";
        return plugin.openInstallSettings().catch(function () {});
      }
      startDownload(ui);
    }).catch(function () {
      startDownload(ui);
    });
  }

  function startDownload(ui) {
    if (busy || !latest) return;
    var url;
    try {
      url = new URL(latest.url, location.origin).toString();
    } catch (_) {
      fail(ui, "업데이트 주소를 확인하지 못했어.");
      return;
    }
    if (!/^https:\/\//i.test(url)) {
      fail(ui, "업데이트 주소가 안전하지 않아.");
      return;
    }
    busy = true;
    ui.primary.disabled = true;
    ui.later.disabled = true;
    ui.primary.textContent = "내려받는 중…";
    ui.desc.textContent = "업데이트 파일을 내려받고 있어…";
    bindProgress(ui);
    plugin.downloadAndInstall({ url: url, sha256: latest.sha256 }).then(function () {
      busy = false;
      ui.primary.disabled = true;
      ui.later.disabled = true;
      ui.primary.textContent = "설치 화면 열림";
      ui.desc.textContent = "설치 화면에서 '업데이트'를 눌러 줘. 기존 데이터는 그대로 유지돼.";
    }).catch(function (err) {
      fail(ui, (err && (err.message || err.error)) || "업데이트를 시작하지 못했어.");
    });
  }

  function fail(ui, message) {
    busy = false;
    ui.primary.disabled = false;
    ui.later.disabled = false;
    ui.primary.textContent = "다시 시도";
    ui.desc.textContent = message;
  }

  function bindProgress(ui) {
    if (progressBound || !plugin || typeof plugin.addListener !== "function") return;
    progressBound = true;
    try {
      plugin.addListener("progress", function (event) {
        if (!busy) return;
        var percent = Number(event && event.percent);
        if (Number.isFinite(percent)) ui.desc.textContent = "업데이트 내려받는 중… " + percent + "%";
      });
    } catch (_) {}
  }

  function showLegacy(info) {
    latest = info;
    if (snoozed()) return;
    var ui = buildBanner(
      "앱을 한 번만 새로 설치해 줘",
      "이번 한 번만 설치하면 다음 업데이트부터는 앱 안에서 바로 진행돼.",
      "설치 파일 받기",
      function () {
        var host = location.hostname.indexOf("www.") === 0 ? location.hostname : "www." + location.hostname;
        location.href = location.protocol + "//" + host + "/download.html";
      },
      snooze
    );
    ui.primary.addEventListener("click", function () { snooze(); });
  }

  function fetchLatest() {
    return fetch("/api/app-version", { cache: "no-store", credentials: "same-origin" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        var info = data && data.latest;
        if (!info || !Number.isFinite(Number(info.versionCode))) return null;
        return info;
      })
      .catch(function () { return null; });
  }

  function check(force) {
    var last = Number(localStorage.getItem(CHECK_KEY) || 0);
    if (!force && Date.now() - last < SIX_HOURS) return Promise.resolve();
    localStorage.setItem(CHECK_KEY, String(Date.now()));
    return fetchLatest().then(function (info) {
      if (!info) return;
      if (!pluginAvailable()) {
        showLegacy(info);
        return;
      }
      return plugin.getInfo().then(function (installed) {
        var current = Number(installed && installed.versionCode);
        if (Number(info.versionCode) > current) {
          showUpdate(info);
        } else {
          removeBanner();
          localStorage.removeItem(SNOOZE_KEY);
        }
      }).catch(function () {
        showLegacy(info);
      });
    });
  }

  function init() {
    check(true);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") check(false);
    });
  }

  window.MySocialUpdate = { check: function () { return check(true); } };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
