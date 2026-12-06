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
      "@media(max-width:420px){#appUpdateBanner{left:8px;right:8px;bottom:8px;padding:11px 12px}#appUpdateBanner .ms-update-actions{width:100%}#appUpdateBanner button{flex:1}}",
    ].join("");
    document.head.appendChild(style);
  }

  function downloadUrl() {
    var host = location.hostname.indexOf("www.") === 0 ? location.hostname : "www." + location.hostname;
    return location.protocol + "//" + host + "/download.html";
  }

  function showBanner(info, force) {
    if (!force && snoozed()) return;
    removeBanner();
    ensureStyle();

    var box = document.createElement("div");
    box.id = "appUpdateBanner";
    box.setAttribute("role", "status");

    var copy = document.createElement("div");
    copy.className = "ms-update-copy";
    var title = document.createElement("strong");
    title.textContent = "새 버전 " + info.versionName + "이 나왔어";
    var desc = document.createElement("span");
    desc.textContent = "설치할 때 '유해한 파일' 경고가 뜨면 '무시하고 다운로드'를 눌러줘. 데이터는 그대로 유지돼.";
    copy.appendChild(title);
    copy.appendChild(desc);

    var actions = document.createElement("div");
    actions.className = "ms-update-actions";
    var primary = document.createElement("button");
    primary.type = "button";
    primary.textContent = "다운로드 열기";
    primary.addEventListener("click", function () {
      snooze();
      location.href = downloadUrl();
    });
    var later = document.createElement("button");
    later.type = "button";
    later.dataset.ghost = "1";
    later.textContent = "나중에";
    later.addEventListener("click", snooze);
    actions.appendChild(primary);
    actions.appendChild(later);

    box.appendChild(copy);
    box.appendChild(actions);
    document.body.appendChild(box);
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
        showBanner(info, force);
        return;
      }
      return plugin.getInfo().then(function (installed) {
        var current = Number(installed && installed.versionCode);
        if (Number(info.versionCode) > current) {
          showBanner(info, force);
        } else {
          removeBanner();
          localStorage.removeItem(SNOOZE_KEY);
        }
      }).catch(function () {
        showBanner(info, force);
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
