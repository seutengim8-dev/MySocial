(function () {
  "use strict";

  const langs = window.MS.languages;
  const tone = window.MS.tone;
  const thermo = window.MS.thermometer;

  const $ = (id) => document.getElementById(id);
  const native = getNative();
  const isNative = !!native;
  const platform = (() => {
    try {
      if (window.Capacitor && typeof window.Capacitor.getPlatform === "function") {
        return window.Capacitor.getPlatform();
      }
    } catch (e) {
      // ignore
    }
    return "web";
  })();
  const isIOS = platform === "ios";
  const isAndroid = platform === "android";
  const webTranslate = window.MS.webTranslate;
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const hasWebSpeech = !isNative && !!SpeechRecognitionCtor;
  const WEB_LOG_KEY = "ms_web_log";

  const DEFAULT_SETTINGS = {
    myLang: "ko",
    partnerLang: "en",
    arrivalLang: "ko",
    translateAll: true,
    allowOtherApps: false,
    tts: true,
    toneWarn: true
  };

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    status: null,
    voiceActive: false,
    webMic: false,
    translating: false,
    lastSharedText: "",
    update: null,
    updateProgress: 0,
    updateDownloading: false,
    updateStarted: false
  };
  let lastUpdateCheckAt = 0;
  const UPDATE_DISMISS_KEY = "ms_update_dismissed";

  const webVoice = { active: false, recognition: null, restartTimer: null, lastFinal: "", lastFinalAt: 0 };
  let deferredInstallPrompt = null;

  function getNative() {
    try {
      const cap = window.Capacitor;
      if (!cap || !cap.Plugins || !cap.Plugins.SnsAssistant) return null;
      if (typeof cap.isNativePlatform === "function" && !cap.isNativePlatform()) return null;
      return cap.Plugins.SnsAssistant;
    } catch (e) {
      return null;
    }
  }

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function toast(message) {
    const box = $("toasts");
    const item = h("div", "toast", message);
    box.appendChild(item);
    setTimeout(() => item.remove(), 2800);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("복사했어요.");
    } catch (e) {
      toast("복사에 실패했어요.");
    }
  }

  function isStandalone() {
    try {
      const standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
      return !!standalone || navigator.standalone === true;
    } catch (e) {
      return false;
    }
  }

  // ---------- web/desktop local log ----------
  function readWebLog() {
    try {
      const raw = localStorage.getItem(WEB_LOG_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function addWebLog(entry) {
    const list = readWebLog();
    list.push({
      t: Date.now(),
      pkg: entry.pkg || "web",
      conv: entry.conv || entry.pkg || "web",
      text: String(entry.text || ""),
      fromMe: !!entry.fromMe,
      approx: false
    });
    if (list.length > 400) list.splice(0, list.length - 400);
    try {
      localStorage.setItem(WEB_LOG_KEY, JSON.stringify(list));
    } catch (e) {
      // storage may be unavailable in private mode
    }
  }

  function entriesForThermo(entries) {
    const list = (entries || []).filter((e) => e && String(e.text || "").trim());
    if (!list.length) return [];
    const lastConv = list[list.length - 1].conv || "";
    if (!lastConv) return list;
    return list.filter((e) => (e.conv || "") === lastConv);
  }

  function clearWebLog() {
    try {
      localStorage.removeItem(WEB_LOG_KEY);
    } catch (e) {
      // ignore
    }
  }

  async function getLogEntries() {
    if (!isNative) return readWebLog();
    const res = await native.getLog();
    return (res && res.entries) || [];
  }

  // ---------- tabs ----------
  function switchTab(name) {
    document.querySelectorAll(".tab").forEach((sec) => {
      sec.classList.toggle("active", sec.dataset.tab === name);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tabTarget === name);
    });
    window.scrollTo({ top: 0 });
    if (name === "translate") refreshLog();
  }

  document.querySelectorAll("[data-tab-target]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tabTarget));
  });

  // ---------- settings ----------
  function populateLanguageSelects() {
    const options = langs.LANGUAGES;
    const fill = (select, list) => {
      select.replaceChildren();
      for (const item of list) {
        const opt = document.createElement("option");
        opt.value = item.code;
        opt.textContent = item.name;
        select.appendChild(opt);
      }
    };
    fill($("setMyLang"), options);
    fill($("setArrivalLang"), options);
    fill($("setPartnerLang"), options);
    fill($("srcLang"), [{ code: "auto", name: "자동 감지" }, ...options]);
    fill($("dstLang"), options);
    $("srcLang").value = state.settings.partnerLang;
    $("dstLang").value = state.settings.myLang;
  }

  async function loadSettings() {
    let stored = null;
    try {
      const raw = localStorage.getItem("ms_settings");
      if (raw) stored = JSON.parse(raw);
    } catch (e) {
      stored = null;
    }
    if (isNative) {
      try {
        stored = { ...(stored || {}), ...(await native.getSettings()) };
      } catch (e) {
        // ignore native read failure, fall back to local cache
      }
    }
    state.settings = { ...DEFAULT_SETTINGS, ...(stored || {}) };
    syncSettingsUI();
  }

  async function saveSettings() {
    try {
      localStorage.setItem("ms_settings", JSON.stringify(state.settings));
    } catch (e) {
      // ignore storage quota errors
    }
    if (isNative) {
      try {
        await native.setSettings({ ...state.settings });
      } catch (e) {
        toast("설정 저장에 실패했어요.");
      }
    }
  }

  function renderTranslateAllHint() {
    const hint = $("translateAllHint");
    if (!hint) return;
    const on = !!state.settings.translateAll;
    if (!isNative || !isAndroid) {
      hint.textContent = "SNS 화면 자동 전체 번역은 Android 앱에서 동작해요. 이 기기에서는 설정만 저장돼요.";
      return;
    }
    hint.textContent = on
      ? "ON: MySocial 내장 훅이 지원 SNS의 상대·내 메시지를 번역해요. 앱이 텍스트 변경을 허용하면 원문을 바꾸고, 아니면 같은 위치에 번역을 덧그려요. LSPosed·루트는 필요하지 않아요."
      : "OFF: 화면 자동 번역을 멈춰요. 톤 경고와 실시간 관계 온도만 동작해요.";
  }

  function syncSettingsUI() {
    $("setMyLang").value = state.settings.myLang;
    $("setArrivalLang").value = state.settings.arrivalLang;
    $("setPartnerLang").value = state.settings.partnerLang;
    const translateAll = !!state.settings.translateAll;
    $("setTranslateAll").checked = translateAll;
    if ($("toggleTranslateAll")) $("toggleTranslateAll").checked = translateAll;
    $("setAllowOtherApps").checked = !!state.settings.allowOtherApps;
    $("setTts").checked = !!state.settings.tts;
    $("setToneWarn").checked = !!state.settings.toneWarn;
    renderTranslateAllHint();
  }

  function setTranslateAll(on, notify) {
    state.settings.translateAll = !!on;
    syncSettingsUI();
    const saved = saveSettings();
    if (notify) toast(on ? "전체 번역을 켰어요." : "전체 번역을 껐어요.");
    return saved;
  }

  function bindSettingsUI() {
    $("setMyLang").addEventListener("change", () => {
      state.settings.myLang = $("setMyLang").value;
      $("dstLang").value = state.settings.myLang;
      saveSettings();
    });
    $("setArrivalLang").addEventListener("change", () => {
      state.settings.arrivalLang = $("setArrivalLang").value;
      saveSettings();
    });
    $("setPartnerLang").addEventListener("change", () => {
      state.settings.partnerLang = $("setPartnerLang").value;
      $("srcLang").value = state.settings.partnerLang;
      saveSettings();
    });
    $("setTranslateAll").addEventListener("change", () => {
      setTranslateAll($("setTranslateAll").checked, true);
    });
    if ($("toggleTranslateAll")) {
      $("toggleTranslateAll").addEventListener("change", () => {
        setTranslateAll($("toggleTranslateAll").checked, true);
      });
    }
    $("setAllowOtherApps").addEventListener("change", () => {
      state.settings.allowOtherApps = $("setAllowOtherApps").checked;
      saveSettings();
      toast(state.settings.allowOtherApps ? "SNS 외 앱 번역을 켰어요." : "SNS 외 앱 번역을 껐어요.");
    });
    $("setTts").addEventListener("change", () => {
      state.settings.tts = $("setTts").checked;
      saveSettings();
    });
    $("setToneWarn").addEventListener("change", () => {
      state.settings.toneWarn = $("setToneWarn").checked;
      saveSettings();
    });
    const enableHookBtn = $("enableMySocialHookBtn");
    if (enableHookBtn) {
      enableHookBtn.addEventListener("click", async () => {
        if (!isNative || !isAndroid || !native) {
          toast("내장 MySocial 훅은 Android 앱에서 사용할 수 있어요.");
          return;
        }
        enableHookBtn.disabled = true;
        try {
          await setTranslateAll(true, false);
          await refreshStatus();
          if (state.status && state.status.accessibility && state.status.accessibilityBound !== false) {
            toast("MySocial 훅이 켜졌어요. 지원 SNS 앱에서 자동 번역이 동작해요.");
            return;
          }
          await native.openAccessibilitySettings();
          toast("Android 설정에서 MySocial 접근성 서비스를 켜고 허용해 주세요.");
        } catch (e) {
          toast("MySocial 훅 설정을 열지 못했어요.");
        } finally {
          enableHookBtn.disabled = false;
        }
      });
    }
  }

  // ---------- native status / permissions ----------
  function renderStatus(status) {
    const accessOk = !!(status && status.accessibility);
    const hasBoundInfo = !!(status && typeof status.accessibilityBound === "boolean");
    const accessBlocked = accessOk && hasBoundInfo && !status.accessibilityBound;
    const accessReady = accessOk && !accessBlocked;
    const overlayOk = !!(status && status.overlay);
    const micOk = isNative ? !!(status && status.mic) : !!state.webMic;
    const notifOk = isNative
      ? !!(status && status.notifications)
      : typeof Notification !== "undefined" && Notification.permission === "granted";

    const accessBadge = $("accessBadge");
    accessBadge.textContent = !isNative
      ? isStandalone() ? "설치된 앱" : "웹·PC 앱"
      : isIOS ? "공유·입력" : accessBlocked ? "차단됨" : accessOk ? "켜짐" : "꺼짐";
    accessBadge.className = "badge " + (!isNative ? "ok" : isIOS || accessReady ? "ok" : accessBlocked ? "danger" : "warn");

    $("accessHint").textContent = !isNative
      ? "웹·PC 앱에서는 문장 통역(브라우저 내장 번역), 음성 통역, 톤 검사, 관계 온도계를 사용할 수 있어요. 다른 앱 메시지 자동 감지는 Android 앱에서 동작해요."
      : isIOS
        ? "iOS는 다른 앱 화면을 직접 읽을 수 없어요. 문장 통역·음성 통역·공유 시트(톤 검사)로 모든 SNS를 도와줘요."
        : accessBlocked
          ? "설정에는 켜져 있지만 Android가 실제 동작을 막고 있어요. [앱 정보 열기] → 우측 상단 ⋮ → 제한된 설정 허용 후 접근성 서비스를 껐다 다시 켜 주세요."
          : accessOk
            ? "접근성 서비스가 켜져 있어요. 지원 앱에서 메시지를 감지하면 번역 창이 떠요."
            : "접근성 서비스를 켜야 다른 SNS의 메시지를 감지할 수 있어요.";

    setRow("stAccess", accessReady, !isNative ? "앱 전용" : isIOS ? "미지원" : null);
    setRow("stOverlay", overlayOk, !isNative ? "앱 전용" : isIOS ? "미지원" : null);
    setRow("stMic", micOk);
    setRow("stNotif", notifOk, !isNative ? "앱 전용" : null);
    const restrictedHint = $("restrictedHint");
    const restrictedBtn = $("restrictedSettingsBtn");
    if (restrictedHint) {
      const showRestricted = isNative && isAndroid && !accessReady;
      restrictedHint.classList.toggle("hidden", !showRestricted);
      restrictedHint.textContent = showRestricted
        ? accessBlocked
          ? "켜짐으로 보여도 실제로는 Android 제한된 설정에 막혀 있어요. [앱 정보 열기] → 우측 상단 ⋮ → 제한된 설정 허용(지문/PIN) → 접근성에서 MySocial을 껐다가 다시 켜세요."
          : "켜지지 않거나 설정이 제한되면: 먼저 접근성에서 MySocial을 한 번 켜 봐 '제한된 설정' 창이 뜨게 한 뒤 확인 → [앱 정보 열기] → 우측 상단 ⋮ → 제한된 설정 허용(지문/PIN) → 접근성에서 다시 켜세요."
        : "";
      if (restrictedBtn) restrictedBtn.classList.toggle("hidden", !showRestricted);
    }

    const voiceBtn = $("voiceBtn");
    const voiceHint = $("voiceHint");
    state.voiceActive = isNative ? !!(status && status.voiceActive) : webVoice.active;
    voiceBtn.disabled = isNative ? false : !hasWebSpeech;
    voiceBtn.textContent = state.voiceActive ? "음성 통역 중지" : "음성 통역 시작";
    voiceBtn.classList.toggle("danger", state.voiceActive);
    voiceBtn.classList.toggle("primary", !state.voiceActive);
    if (!isNative) {
      if (!hasWebSpeech) {
        voiceHint.textContent = "이 브라우저에서는 음성 인식을 지원하지 않아요. 최신 Chrome·Edge(PC)나 MySocial 앱에서 사용해 주세요.";
      } else if (state.voiceActive) {
        voiceHint.textContent = "상대 언어 음성을 듣고 있어요. 통역 결과는 아래와 소리로 나와요.";
      } else {
        voiceHint.textContent = `${langName(state.settings.partnerLang)} 음성을 인식해 ${langName(state.settings.myLang)}로 통역해요. 시작을 누르고 마이크 권한을 허용해 주세요. (브라우저 음성 인식 사용)`;
      }
    } else if (state.voiceActive) {
      voiceHint.textContent = isIOS
        ? "상대 언어 음성을 듣고 있어요. 통역 결과는 아래와 소리로 나와요."
        : "상대 언어 음성을 듣고 있어요. 플로팅 창 또는 위 버튼으로 중지할 수 있어요.";
    } else if (isIOS) {
      voiceHint.textContent = `${langName(state.settings.partnerLang)} 음성을 인식해 ${langName(state.settings.myLang)}로 번역하고 소리로 읽어줘요. 통화 시 스피커폰으로 사용해 주세요.`;
    } else if (!overlayOk) {
      voiceHint.textContent = "먼저 오버레이 권한을 켜 주세요. (통화 중 화면 위에 번역 창 표시)";
    } else if (!micOk) {
      voiceHint.textContent = "시작을 누르면 마이크 권한을 요청해요.";
    } else {
      voiceHint.textContent = `상대 언어(${langName(state.settings.partnerLang)}) 음성을 인식해 ${langName(state.settings.myLang)}로 번역해요.`;
    }

    if (isNative && status && status.versionName) {
      $("appVersion").textContent = `MySocial ${status.versionName} (${status.versionCode || ""})`.trim();
    }
    const hookHint = $("hookHint");
    if (hookHint) {
      if (!isNative || !isAndroid) {
        hookHint.textContent = "기본 자동 번역에는 필요하지 않아요. 이 고급 선택 기능은 루팅 + LSPosed 기기에서만 설치할 수 있어요.";
      } else if (status && status.hookInstalled) {
        hookHint.textContent = `설치됨: v${status.hookVersionName || status.hookVersionCode}. 앱 업데이트 시 훅도 함께 업데이트돼요.`;
      } else {
        hookHint.textContent = "기본 MySocial 번역에는 필요하지 않아요. 이 고급 모듈은 루팅 + LSPosed 기기에서만 동작하며, 설치 후 LSPosed에서 모듈을 켜고 범위를 선택하세요.";
      }
    }
  }

  function setRow(id, ok, unsupportedLabel) {
    const el = $(id);
    if (unsupportedLabel) {
      el.textContent = unsupportedLabel;
      el.className = "badge";
      return;
    }
    el.textContent = ok ? "허용됨" : "필요";
    el.className = "badge " + (ok ? "ok" : "warn");
  }

  async function refreshStatus() {
    if (!isNative) {
      try {
        if (navigator.permissions && navigator.permissions.query) {
          const perm = await navigator.permissions.query({ name: "microphone" });
          state.webMic = perm.state === "granted";
        }
      } catch (e) {
        // microphone permission query is optional
      }
      $("envBadge").textContent = isStandalone() ? "설치된 앱" : "웹·PC";
      renderStatus(null);
      return;
    }
    $("envBadge").textContent = isIOS ? "iOS" : isAndroid ? "Android" : platform;
    try {
      state.status = await native.getStatus();
      if (isAndroid && state.status.accessibility && state.status.accessibilityBound === false) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        state.status = await native.getStatus();
      }
      renderStatus(state.status);
    } catch (e) {
      // keep UI usable even if the bridge is momentarily unavailable
    }
    if (isAndroid) checkForUpdate(false);
  }

  // ---------- android in-app update ----------
  function renderUpdate() {
    const card = $("updateCard");
    if (!card) return;
    const info = state.update;
    if (!info) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    const hookOnly = !!info.hookUpdateAvailable && info.mainUpdateAvailable === false;
    if (hookOnly) {
      $("updateTitle").textContent = `훅 모듈 새 버전 v${info.hookLatestVersionName || info.hookLatestVersionCode}이 있어요`;
      $("updateNotes").textContent = "루팅 + LSPosed 기기에 설치된 MySocial 번역 훅을 최신 버전으로 업데이트해요.";
    } else {
      $("updateTitle").textContent = `새 버전 v${info.versionName || info.versionCode}이 있어요`;
      $("updateNotes").textContent = info.notes || "업데이트하면 최신 기능과 수정 사항이 적용돼요.";
    }
    const btn = $("updateBtn");
    const hint = $("updateHint");
    btn.disabled = state.updateDownloading;
    if (state.updateDownloading) {
      btn.textContent = state.updateProgress > 0 ? `내려받는 중 ${state.updateProgress}%` : "내려받는 중…";
      hint.textContent = hookOnly
        ? "훅 모듈을 내려받아 확인하는 중이에요. 잠시만 기다려 주세요."
        : "앱 안에서 새 버전과 훅 모듈을 내려받아 확인하는 중이에요. 잠시만 기다려 주세요.";
      return;
    }
    if (state.updateStarted) {
      btn.textContent = "설치 화면 다시 열기";
      hint.textContent = hookOnly
        ? "열린 Android 설치 화면에서 [업데이트]를 누르면 훅 모듈이 업데이트돼요."
        : "열린 Android 설치 화면에서 [업데이트]를 누르면 끝나요. 앱 재시작 후 설치된 훅 모듈도 함께 업데이트돼요.";
      return;
    }
    btn.textContent = hookOnly ? "훅 업데이트" : "지금 업데이트";
    if (!info.installAllowed) {
      hint.textContent = "처음 한 번만 MySocial의 '출처를 알 수 없는 앱 설치'를 허용해 주세요. [지금 업데이트]를 누르면 설정 화면이 열려요.";
      return;
    }
    if (hookOnly) {
      const hookKb = Math.max(1, Math.round((info.hookSize || 0) / 1024));
      hint.textContent = `훅 모듈 약 ${hookKb}KB를 내려받은 뒤 설치 화면이 열려요. [업데이트] 한 번만 누르면 돼요.`;
      return;
    }
    const base = `약 ${Math.max(1, Math.round((info.size || 0) / 1048576))}MB를 앱 안에서 내려받은 뒤 설치 화면이 열려요. [업데이트] 한 번만 누르면 다시 설치할 필요 없이 최신 버전으로 바뀌어요.`;
    hint.textContent = info.hookUpdateAvailable
      ? `${base} 설치된 훅 모듈도 함께 업데이트돼요.`
      : base;
  }

  async function checkForUpdate(force) {
    if (!isNative || !isAndroid || !native || typeof native.checkUpdate !== "function") return "skip";
    if (!force && Date.now() - lastUpdateCheckAt < 30000) return "throttled";
    lastUpdateCheckAt = Date.now();
    try {
      const info = await native.checkUpdate();
      if (!info || !info.updateAvailable) {
        state.update = null;
        state.updateStarted = false;
        state.updateProgress = 0;
        renderUpdate();
        return "latest";
      }
      let dismissed = 0;
      try {
        dismissed = Number(localStorage.getItem(UPDATE_DISMISS_KEY) || 0);
      } catch (e) {
        dismissed = 0;
      }
      if (dismissed === info.versionCode && !state.updateStarted) {
        state.update = null;
      } else {
        if (!state.update || state.update.versionCode !== info.versionCode) {
          state.updateStarted = false;
          state.updateProgress = 0;
        }
        state.update = info;
      }
      renderUpdate();
      return "update";
    } catch (e) {
      // offline or update server unreachable: silently skip
      return "error";
    }
  }

  async function startUpdate() {
    const info = state.update;
    if (!info || state.updateDownloading) return;
    if (!info.installAllowed) {
      try {
        await native.openInstallPermissionSettings();
      } catch (e) {
        // settings screen may be unavailable
      }
      $("updateHint").textContent = "MySocial의 '출처를 알 수 없는 앱 설치'를 허용하고 뒤로 돌아오면 업데이트를 계속할 수 있어요.";
      return;
    }
    state.updateDownloading = true;
    state.updateProgress = 0;
    renderUpdate();
    const hookOnly = !!info.hookUpdateAvailable && info.mainUpdateAvailable === false;
    try {
      if (hookOnly) {
        const res = await native.downloadAndInstallHook();
        state.updateDownloading = false;
        if (res && res.upToDate) {
          state.update = null;
          toast(`훅 모듈이 이미 최신 버전이에요${res.versionName ? ` (v${res.versionName})` : ""}.`);
        } else {
          state.updateStarted = true;
          toast("훅 모듈 설치 화면을 열었어요. [업데이트]를 눌러 주세요.");
        }
        renderUpdate();
        return;
      }
      await native.downloadAndInstallUpdate({
        url: info.url,
        sha256: info.sha256 || "",
        hookUpdate: !!info.hookUpdateAvailable,
        hookUrl: info.hookUrl || "",
        hookSha256: info.hookSha256 || ""
      });
      state.updateStarted = true;
      state.updateDownloading = false;
      renderUpdate();
    } catch (e) {
      state.updateDownloading = false;
      if (e && e.code === "INSTALL_PERMISSION_REQUIRED") {
        try {
          await native.openInstallPermissionSettings();
        } catch (err) {
          // settings screen may be unavailable
        }
        $("updateHint").textContent = "MySocial의 '출처를 알 수 없는 앱 설치'를 허용하고 뒤로 돌아오면 업데이트를 계속할 수 있어요.";
        renderUpdate();
      } else {
        renderUpdate();
        toast((e && e.message) || "업데이트를 시작하지 못했어요.");
      }
    }
  }

  function bindUpdate() {
    const btn = $("updateBtn");
    const later = $("updateLaterBtn");
    if (btn) btn.addEventListener("click", startUpdate);
    const checkBtn = $("checkUpdateBtn");
    if (checkBtn) {
      checkBtn.addEventListener("click", async () => {
        if (!isNative || !isAndroid) {
          toast(isNative ? "iPhone은 Sideloadly로 다시 서명해 업데이트해요." : "웹·PC 앱은 열 때 자동으로 최신 버전이 적용돼요.");
          return;
        }
        try {
          localStorage.removeItem(UPDATE_DISMISS_KEY);
        } catch (e) {
          // ignore
        }
        checkBtn.disabled = true;
        const result = await checkForUpdate(true);
        checkBtn.disabled = false;
        if (result === "error") {
          toast("업데이트 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
        } else if (state.update) {
          toast(`새 버전 v${state.update.versionName || state.update.versionCode}이 있어요.`);
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          toast("이미 최신 버전이에요.");
        }
      });
    }
    if (later) {
      later.addEventListener("click", () => {
        if (state.update) {
          try {
            localStorage.setItem(UPDATE_DISMISS_KEY, String(state.update.versionCode));
          } catch (e) {
            // storage may be unavailable
          }
        }
        state.update = null;
        renderUpdate();
      });
    }
    if (isNative && isAndroid && native && typeof native.addListener === "function") {
      native.addListener("updateProgress", (data) => {
        if (data && typeof data.percent === "number") state.updateProgress = data.percent;
        if (state.updateDownloading) renderUpdate();
      });
    }
    const hookBtn = $("hookInstallBtn");
    if (hookBtn) {
      hookBtn.addEventListener("click", async () => {
        if (!isNative || !isAndroid || !native || typeof native.downloadAndInstallHook !== "function") {
          toast("기본 번역에는 필요하지 않은 선택 기능이에요. 루팅 + LSPosed Android 기기에서만 설치할 수 있어요.");
          return;
        }
        hookBtn.disabled = true;
        try {
          const res = await native.downloadAndInstallHook();
          if (res && res.upToDate) {
            toast(`훅 모듈이 이미 최신 버전이에요${res.versionName ? ` (v${res.versionName})` : ""}.`);
          } else {
            toast("훅 모듈 설치 화면을 열었어요. [설치]를 눌러 주세요.");
          }
        } catch (e) {
          if (e && e.code === "INSTALL_PERMISSION_REQUIRED") {
            try {
              await native.openInstallPermissionSettings();
            } catch (err) {
              // settings screen may be unavailable
            }
            toast("MySocial의 '출처를 알 수 없는 앱 설치'를 허용한 뒤 다시 눌러 주세요.");
          } else {
            toast((e && e.message) || "훅 모듈을 설치하지 못했어요.");
          }
        } finally {
          hookBtn.disabled = false;
        }
      });
    }
  }

  async function handleAction(action) {
    if (!isNative) {
      if (action === "accessibility") toast("다른 앱 메시지 자동 감지는 Android 앱에서 동작해요.");
      else if (action === "overlay") toast("다른 앱 위 플로팅 창은 Android 앱에서 동작해요.");
      else if (action === "appSettings") toast("브라우저 주소창의 사이트 설정에서 마이크 권한을 바꿀 수 있어요.");
      else toast("MySocial 앱에서 열 수 있어요.");
      return;
    }
    try {
      if (action === "accessibility") {
        if (isIOS) {
          toast("iOS는 접근성 자동 감지를 지원하지 않아요.");
          return;
        }
        await native.openAccessibilitySettings();
      } else if (action === "overlay") {
        if (isIOS) {
          toast("iOS는 다른 앱 위 오버레이를 지원하지 않아요.");
          return;
        }
        await native.openOverlaySettings();
      } else if (action === "appSettings") await native.openAppSettings();
    } catch (e) {
      toast("설정 화면을 열지 못했어요.");
    }
  }

  document.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => handleAction(btn.dataset.action));
  });

  // ---------- translate ----------
  function langName(code) {
    const item = langs.byCode(code);
    return item ? item.name : code;
  }

  function bindTranslate() {
    $("swapBtn").addEventListener("click", () => {
      const src = $("srcLang");
      const dst = $("dstLang");
      const a = src.value === "auto" ? state.settings.partnerLang : src.value;
      const b = dst.value;
      src.value = b;
      dst.value = a;
    });

    $("translateBtn").addEventListener("click", async () => {
      const text = $("translateInput").value.trim();
      const box = $("translateResult");
      if (!text) {
        toast("번역할 문장을 입력해 주세요.");
        return;
      }
      if (!isNative) {
        if (state.translating) return;
        if (!webTranslate.isSupported()) {
          box.classList.remove("hidden");
          box.replaceChildren(
            h("div", "translated", "이 브라우저에서는 내장 번역을 사용할 수 없어요."),
            h("div", "meta", "최신 Chrome·Edge(PC)에서 열면 브라우저 내장 번역으로 통역할 수 있어요. Android·iOS MySocial 앱은 온디바이스 ML Kit 번역을 사용해요.")
          );
          return;
        }
        state.translating = true;
        $("translateBtn").disabled = true;
        $("translateBtn").textContent = "번역 중…";
        try {
          const res = await webTranslate.translate({
            text,
            source: $("srcLang").value,
            target: $("dstLang").value,
            onProgress: (p) => {
              $("translateBtn").textContent = `번역 모델 준비 중… ${Math.round(p * 100)}%`;
            }
          });
          box.classList.remove("hidden");
          const meta = res.skipped
            ? "이미 번역 대상 언어예요."
            : `${langName(res.sourceLang)} → ${langName(res.targetLang)} · 브라우저 내장 번역`;
          box.replaceChildren(h("div", "translated", res.text), h("div", "meta", meta));
          if (!res.skipped) {
            addWebLog({ pkg: "web", text: res.text || text });
            refreshLog();
          }
        } catch (e) {
          box.classList.remove("hidden");
          box.replaceChildren(
            h("div", "translated", "번역하지 못했어요."),
            h("div", "meta", (e && e.message) || "브라우저 내장 번역을 사용할 수 없어요.")
          );
        } finally {
          state.translating = false;
          $("translateBtn").disabled = false;
          $("translateBtn").textContent = "번역하기";
        }
        return;
      }
      if (state.translating) return;
      state.translating = true;
      $("translateBtn").disabled = true;
      $("translateBtn").textContent = "번역 중…";
      try {
        const res = await native.translate({
          text,
          source: $("srcLang").value,
          target: $("dstLang").value
        });
        box.classList.remove("hidden");
        const meta = res.skipped
          ? "이미 번역 대상 언어예요."
          : `${langName(res.sourceLang)} → ${langName(res.targetLang)}`;
        box.replaceChildren(h("div", "translated", res.text), h("div", "meta", meta));
      } catch (e) {
        box.classList.remove("hidden");
        box.replaceChildren(
          h("div", "translated", "번역하지 못했어요."),
          h("div", "meta", (e && e.message) || "첫 번역 시 번역 모델을 내려받느라 시간이 걸릴 수 있어요. 인터넷 연결을 확인해 주세요.")
        );
      } finally {
        state.translating = false;
        $("translateBtn").disabled = false;
        $("translateBtn").textContent = "번역하기";
      }
    });

    $("voiceBtn").addEventListener("click", async () => {
      if (!isNative) {
        if (!hasWebSpeech) return;
        if (webVoice.active) {
          stopWebVoice();
          toast("음성 통역을 중지했어요.");
        } else {
          startWebVoice();
        }
        return;
      }
      try {
        if (state.voiceActive) {
          await native.stopVoiceInterpreter();
          toast("음성 통역을 중지했어요.");
        } else {
          const res = await native.startVoiceInterpreter();
          if (res && res.started) {
            toast("음성 통역을 시작했어요. 스피커폰으로 상대 목소리를 들려주세요.");
          } else if (res && res.reason === "overlay") {
            toast("오버레이 권한이 필요해요. 설정에서 켜 주세요.");
            await handleAction("overlay");
          } else if (res && res.reason === "permission") {
            toast("마이크·음성 인식 권한이 필요해요.");
          } else if (res && res.reason === "unavailable") {
            toast("이 기기에서는 음성 인식을 사용할 수 없어요.");
          }
        }
      } catch (e) {
        toast("음성 통역을 시작하지 못했어요.");
      }
      refreshStatus();
    });

    $("refreshLogBtn").addEventListener("click", refreshLog);
    if (isNative && typeof native.addListener === "function") {
      native.addListener("voiceState", renderVoiceState);
    }
  }

  function renderVoiceState(data) {
    const box = $("voiceLive");
    if (!box || !data) return;
    if (data.type === "stopped") {
      box.classList.add("hidden");
      return;
    }
    const original = (data.original || "").trim();
    const translated = (data.translated || "").trim();
    if (!original && !translated) return;
    box.classList.remove("hidden");
    const nodes = [];
    if (translated) nodes.push(h("div", "translated", translated));
    if (original) nodes.push(h("div", "meta", translated ? original : "듣는 중… " + original));
    if (data.error) nodes.push(h("div", "meta", data.error));
    box.replaceChildren(...nodes);
  }

  function startWebVoice() {
    if (!SpeechRecognitionCtor) return;
    let rec;
    try {
      rec = new SpeechRecognitionCtor();
    } catch (e) {
      toast("음성 인식을 시작하지 못했어요.");
      return;
    }
    rec.lang = langs.speechLocale(state.settings.partnerLang);
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    webVoice.recognition = rec;
    webVoice.active = true;

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = ((result[0] && result[0].transcript) || "").trim();
        if (!transcript) continue;
        if (result.isFinal) handleWebVoiceFinal(transcript);
        else interim += (interim ? " " : "") + transcript;
      }
      if (interim) renderVoiceState({ type: "partial", original: interim, translated: "" });
    };
    rec.onerror = (event) => {
      const code = event && event.error;
      if (code === "not-allowed" || code === "service-not-allowed") {
        toast("마이크 권한이 필요해요.");
        stopWebVoice();
      } else if (code === "language-not-supported") {
        toast("이 브라우저에서는 선택한 언어의 음성 인식을 지원하지 않아요.");
        stopWebVoice();
      } else if (code === "audio-capture") {
        toast("마이크를 찾을 수 없어요.");
        stopWebVoice();
      }
    };
    rec.onend = () => {
      if (!webVoice.active) return;
      clearTimeout(webVoice.restartTimer);
      webVoice.restartTimer = setTimeout(() => {
        if (!webVoice.active) return;
        try {
          rec.start();
        } catch (e) {
          // already restarting
        }
      }, 350);
    };
    try {
      rec.start();
      toast("음성 통역을 시작했어요. 스피커폰으로 상대 목소리를 들려주세요.");
    } catch (e) {
      stopWebVoice();
      toast("음성 인식을 시작하지 못했어요.");
      return;
    }
    refreshStatus();
  }

  function stopWebVoice() {
    webVoice.active = false;
    clearTimeout(webVoice.restartTimer);
    webVoice.restartTimer = null;
    const rec = webVoice.recognition;
    webVoice.recognition = null;
    if (rec) {
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch (e) {
        // ignore stop errors
      }
    }
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {
        // ignore
      }
    }
    renderVoiceState({ type: "stopped" });
    refreshStatus();
  }

  async function handleWebVoiceFinal(text) {
    const now = Date.now();
    if (text === webVoice.lastFinal && now - webVoice.lastFinalAt < 2500) return;
    webVoice.lastFinal = text;
    webVoice.lastFinalAt = now;
    renderVoiceState({ type: "partial", original: text, translated: "" });
    const partner = state.settings.partnerLang;
    const mine = state.settings.myLang;
    let translated = "";
    let error = "";
    try {
      if (webTranslate.isSupported()) {
        const res = await webTranslate.translate({ text, source: partner, target: mine });
        if (!res.skipped) translated = res.text;
      } else {
        error = "브라우저 내장 번역을 사용할 수 없어 원문만 표시해요.";
      }
    } catch (e) {
      error = (e && e.message) || "번역하지 못했어요.";
    }
    if (!webVoice.active) return;
    renderVoiceState({ type: "final", original: text, translated, error });
    addWebLog({ pkg: "voice", text: translated || text });
    refreshLog();
    if (translated && state.settings.tts) speakWeb(translated, mine);
  }

  function speakWeb(text, langCode) {
    try {
      if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = langs.speechLocale(langCode);
      window.speechSynthesis.speak(utter);
    } catch (e) {
      // speech output is optional
    }
  }

  function renderLiveThermo(entries) {
    const val = $("liveThermoValue");
    if (!val) return;
    const label = $("liveThermoLabel");
    const marker = $("liveThermoMarker");
    const count = $("liveThermoCount");
    const hint = $("liveThermoHint");
    hint.textContent = !isNative
      ? "문장 통역·음성 통역으로 대화가 쌓일 때마다 자동으로 다시 계산돼요. 다른 앱 화면 자동 감지는 Android 앱에서 동작해요."
      : isIOS
        ? "음성 통역으로 감지된 대화가 쌓일 때마다 자동으로 다시 계산돼요. (iOS는 다른 앱 화면을 직접 읽지 못해요)"
        : "접근성 서비스가 카톡·라인·디스코드 메시지를 감지할 때마다 실시간으로 다시 계산하고, 플로팅 창에도 표시해요.";
    const list = entriesForThermo(entries);
    if (!list.length) {
      val.textContent = "--°C";
      label.textContent = "대화를 기다리는 중";
      marker.style.left = "50%";
      count.textContent = "대기 중";
      count.className = "badge";
      return;
    }
    const recent = list.slice(-40);
    const result = thermo.analyzeRelationship(recent.map((e) => ({ fromMe: !!e.fromMe, text: e.text, at: e.t, approx: !!e.approx })));
    val.textContent = `${result.temperature}°C`;
    label.textContent = `${result.icon} ${result.label}`;
    marker.style.left = `${result.temperature}%`;
    count.textContent = `최근 ${recent.length}개`;
    count.className = "badge " + (result.temperature <= 45 ? "warn" : "ok");
  }

  async function refreshLog() {
    const box = $("translationLog");
    try {
      const entries = await getLogEntries();
      renderLiveThermo(entries);
      if (!entries.length) {
        box.replaceChildren(h("p", "muted", !isNative
          ? "아직 기록이 없어요. 문장 통역이나 음성 통역을 사용하면 여기에 쌓여요."
          : isIOS
            ? "아직 기록이 없어요. 음성 통역을 사용하면 인식된 대화가 여기에 쌓여요."
            : "아직 감지된 대화가 없어요. 접근성 서비스를 켜고 카톡·라인·디스코드에서 대화해 보세요."));
        return;
      }
      const recent = entries.slice(-20).reverse();
      box.replaceChildren();
      for (const e of recent) {
        const item = h("div", "log-item");
        item.appendChild(h("span", e.fromMe ? "mine" : "", (e.fromMe ? "나 · " : "") + e.text));
        const when = e.t ? new Date(e.t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "";
        item.appendChild(h("small", "", [appLabel(e.pkg), when].filter(Boolean).join(" · ")));
        box.appendChild(item);
      }
    } catch (e) {
      box.replaceChildren(h("p", "muted", "기록을 불러오지 못했어요."));
    }
  }

  function appLabel(pkg) {
    const map = {
      "com.kakao.talk": "카카오톡",
      "jp.naver.line.android": "라인",
      "com.discord": "디스코드",
      "org.telegram.messenger": "텔레그램",
      "com.whatsapp": "왓츠앱",
      "com.instagram.android": "인스타그램",
      "com.facebook.orca": "메신저",
      "com.facebook.katana": "페이스북",
      "com.microsoft.teams": "팀즈",
      "com.Slack": "슬랙",
      "com.nhn.android.band": "밴드",
      "voice": "음성 통역",
      "share": "공유한 문장",
      "web": "웹 번역"
    };
    return map[pkg] || pkg || "SNS";
  }

  // ---------- tone ----------
  function renderTone(result) {
    const card = $("toneResult");
    card.classList.remove("hidden");
    card.replaceChildren();

    const levelText = { safe: "안전", caution: "주의", warning: "경고" }[result.level] || "안전";
    const levelClass = "level-" + result.level;

    const head = h("div", "tone-head");
    head.appendChild(h("span", "tone-title " + levelClass, result.empty ? "문장을 입력해 주세요" : `톤 ${levelText}`));
    head.appendChild(h("span", "badge", `${result.score}점`));
    card.appendChild(head);

    const meter = h("div", "meter");
    const bar = document.createElement("i");
    bar.style.width = `${Math.max(4, result.score)}%`;
    meter.appendChild(bar);
    card.appendChild(meter);

    if (result.empty) {
      card.appendChild(h("p", "muted", "메시지를 입력하면 상대에게 까칠하게 들릴 수 있는 부분을 알려줘요."));
      return;
    }

    for (const reason of result.reasons) {
      const box = h("div", "reason");
      box.appendChild(h("strong", "", reason.label));
      if (reason.matches && reason.matches.length) {
        const chips = h("div", "chips");
        for (const m of reason.matches) chips.appendChild(h("span", "chip", m));
        box.appendChild(chips);
      }
      box.appendChild(h("p", "", reason.suggestion));
      card.appendChild(box);
    }

    if (result.softened) {
      const soft = h("div", "softened");
      soft.appendChild(h("strong", "", "이렇게 바꾸면 부드러워요"));
      soft.appendChild(h("p", "", result.softened));
      const copyBtn = h("button", "btn ghost small", "순화 문장 복사");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", () => copyText(result.softened));
      soft.appendChild(copyBtn);
      card.appendChild(soft);
    }

    const tips = h("ul", "advice");
    for (const s of result.suggestions) tips.appendChild(h("li", "", s));
    card.appendChild(tips);
  }

  function runTone() {
    renderTone(tone.analyzeTone($("toneInput").value));
  }

  function bindTone() {
    let timer = null;
    $("toneInput").addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if ($("toneInput").value.trim()) runTone();
        else $("toneResult").classList.add("hidden");
      }, 260);
    });
    $("toneCheckBtn").addEventListener("click", runTone);
    $("toneClearBtn").addEventListener("click", () => {
      $("toneInput").value = "";
      $("toneResult").classList.add("hidden");
      $("toneInput").focus();
    });
  }

  // ---------- thermometer ----------
  function renderThermo(result) {
    const card = $("thermoResult");
    card.classList.remove("hidden");
    card.replaceChildren();

    const hero = h("div", "temp-hero");
    hero.appendChild(h("span", "temp-value", `${result.temperature}°C`));
    hero.appendChild(h("span", "temp-label", `${result.icon} ${result.label}`));
    const confBadge = h("span", "badge", `신뢰도 ${result.confidenceText || result.confidence}`);
    hero.appendChild(confBadge);
    card.appendChild(hero);

    const gauge = h("div", "temp-gauge");
    const marker = document.createElement("i");
    marker.style.left = `${result.temperature}%`;
    gauge.appendChild(marker);
    card.appendChild(gauge);

    card.appendChild(h("p", "muted", result.summary));

    if (result.factors && result.factors.length) {
      for (const f of result.factors) {
        const row = h("div", "factor");
        const top = h("div", "factor-top");
        top.appendChild(h("b", "", f.label));
        const sign = f.impact > 0 ? "+" : "";
        const cls = f.impact > 0 ? "impact-pos" : f.impact < 0 ? "impact-neg" : "impact-zero";
        top.appendChild(h("span", cls, `${sign}${f.impact}`));
        row.appendChild(top);
        row.appendChild(h("small", "", f.detail));
        card.appendChild(row);
      }
    }

    const tips = h("ul", "advice");
    for (const a of result.advice) tips.appendChild(h("li", "", a));
    card.appendChild(tips);
  }

  async function loadThermoFromLog() {
    try {
      const entries = entriesForThermo(await getLogEntries());
      if (entries.length === 0) {
        toast(!isNative
          ? "기록이 없어요. 문장 통역이나 음성 통역을 사용한 뒤 다시 시도해 주세요."
          : isIOS
            ? "감지된 대화가 없어요. 음성 통역을 사용한 뒤 다시 시도해 주세요."
            : "감지된 대화가 없어요. 접근성 서비스를 켜고 대화한 뒤 다시 시도해 주세요.");
        return;
      }
      const messages = entries.slice(-40).map((e) => ({ fromMe: !!e.fromMe, text: e.text, at: e.t, approx: !!e.approx }));
      renderThermo(thermo.analyzeRelationship(messages));
      toast(`최근 대화 ${messages.length}개로 측정했어요.`);
    } catch (e) {
      toast(isNative ? "감지된 대화를 불러오지 못했어요." : "기록을 불러오지 못했어요.");
    }
  }

  function bindThermo() {
    $("thermoBtn").addEventListener("click", () => {
      const raw = $("thermoInput").value;
      if (!raw.trim()) {
        toast("대화 내용을 먼저 붙여넣어 주세요.");
        return;
      }
      const parsed = thermo.parseChatLog(raw, { myNames: ["나", "me", "내가"] });
      renderThermo(thermo.analyzeRelationship(parsed));
    });
    $("thermoLogBtn").addEventListener("click", loadThermoFromLog);
  }

  // ---------- shared text (Android share sheet) ----------
  async function checkSharedText() {
    if (!isNative) return;
    try {
      const res = await native.getSharedText();
      const text = ((res && res.text) || "").trim();
      if (!text || text === state.lastSharedText) return;
      state.lastSharedText = text;
      await native.clearSharedText();
      $("toneInput").value = text;
      switchTab("tone");
      runTone();
      toast("공유한 문장의 톤을 검사했어요.");
    } catch (e) {
      // ignore share polling errors
    }
  }

  // ---------- data / misc ----------
  function bindMisc() {
    $("clearLogBtn").addEventListener("click", async () => {
      if (!isNative) {
        clearWebLog();
        toast("대화 기록을 지웠어요.");
        refreshLog();
        return;
      }
      try {
        await native.clearLog();
        toast("감지된 대화 기록을 지웠어요.");
        refreshLog();
      } catch (e) {
        toast("기록을 지우지 못했어요.");
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        refreshStatus();
        checkSharedText();
        if (isAndroid) checkForUpdate(true);
      }
    });
    window.addEventListener("focus", () => {
      refreshStatus();
      checkSharedText();
      if (isAndroid) checkForUpdate(true);
    });
    setInterval(() => {
      if (!document.hidden) {
        checkSharedText();
        refreshStatus();
        const active = document.querySelector(".tab.active");
        if (active && active.dataset.tab === "translate") refreshLog();
      }
    }, 3000);
  }

  // ---------- install (desktop PWA / home screen) ----------
  function setupInstall() {
    const card = $("installCard");
    const topBtn = $("installTop");
    const btn = $("installBtn");
    const hint = $("installHint");
    if (!card) return;
    if (isNative) {
      card.classList.add("hidden");
      if (topBtn) topBtn.classList.add("hidden");
      return;
    }

    const ua = navigator.userAgent || "";
    const uaIsIOS = /iPad|iPhone|Pod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const uaIsAndroid = /Android/i.test(ua);
    const desktop = !uaIsIOS && !uaIsAndroid;

    const syncButtons = () => {
      const standalone = isStandalone();
      if (topBtn) topBtn.classList.toggle("hidden", standalone || !desktop);
      if (btn) {
        btn.classList.toggle("hidden", standalone);
        btn.textContent = deferredInstallPrompt ? "PC에 앱으로 설치" : "앱으로 설치";
      }
    };

    const guidance = () => {
      if (isStandalone()) return "이미 설치된 앱으로 실행 중이에요.";
      if (uaIsIOS) return "Safari 공유 버튼 → 홈 화면에 추가를 누르면 앱처럼 설치돼요.";
      if (uaIsAndroid) return "Chrome 메뉴(⋮) → 앱 설치를 누르면 홈 화면·앱 목록에 추가돼요.";
      return "Chrome·Edge에서 설치 버튼이 보이면 누르세요. 안 보이면 주소창 오른쪽의 설치 아이콘이나 브라우저 메뉴 → 앱 설치(앱으로 설치)를 선택하세요. (macOS Safari: 파일 → Dock에 추가)";
    };

    syncButtons();
    if (hint) hint.textContent = guidance();

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      syncButtons();
      if (hint) hint.textContent = "설치하면 바탕화면·작업표시줄·Dock에서 MySocial을 앱처럼 열 수 있어요.";
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      syncButtons();
      if (hint) hint.textContent = "설치 완료! 바탕화면·작업표시줄·Dock의 MySocial 아이콘으로 실행할 수 있어요.";
      toast("MySocial을 이 기기에 설치했어요.");
      refreshStatus();
    });

    const clickInstall = async () => {
      if (isStandalone()) {
        toast("이미 앱으로 실행 중이에요.");
        return;
      }
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try {
          promptEvent.prompt();
          await promptEvent.userChoice;
        } catch (e) {
          // prompt may be dismissed
        }
        syncButtons();
        return;
      }
      if (uaIsIOS) toast("Safari 공유 버튼 → 홈 화면에 추가를 눌러 주세요.");
      else if (uaIsAndroid) toast("Chrome 메뉴(⋮) → 앱 설치를 눌러 주세요.");
      else toast("주소창의 설치 아이콘이나 브라우저 메뉴 → 앱 설치를 사용해 주세요. (Safari: 파일 → Dock에 추가)");
    };
    if (topBtn) topBtn.addEventListener("click", clickInstall);
    if (btn) btn.addEventListener("click", clickInstall);
  }

  async function loadWebVersion() {
    if (isNative) return;
    try {
      const res = await fetch("/api/app-version", { cache: "no-store" });
      if (!res.ok) return;
      const meta = await res.json();
      if (meta && meta.versionName) $("appVersion").textContent = `MySocial ${meta.versionName}`;
    } catch (e) {
      // keep default version label
    }
  }

  // ---------- init ----------
  async function init() {
    if (isNative) {
      const helpId = isIOS ? "iosHelp" : isAndroid ? "androidHelp" : "";
      const helpEl = helpId ? $(helpId) : null;
      if (helpEl) helpEl.setAttribute("open", "");
    }
    if (!isNative && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      try {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      } catch (e) {
        // pwa shell is optional
      }
    }
    populateLanguageSelects();
    await loadSettings();
    bindSettingsUI();
    bindTranslate();
    bindTone();
    bindThermo();
    bindMisc();
    bindUpdate();
    setupInstall();
    await refreshStatus();
    if (isNative && isAndroid && native && typeof native.applyPendingHookUpdate === "function") {
      try {
        const pending = await native.applyPendingHookUpdate();
        if (pending && pending.started) {
          toast("훅 모듈 설치 화면을 열었어요. [업데이트]를 눌러 주세요.");
        }
      } catch (e) {
        // pending hook install is optional
      }
    }
    if (isNative) {
      refreshLog();
      checkSharedText();
      $("translationLog").replaceChildren(h("p", "muted", "불러오는 중…"));
    } else {
      loadWebVersion();
      refreshLog();
      const params = new URLSearchParams(location.search);
      const tab = params.get("tab");
      if (tab && ["translate", "tone", "thermo", "settings"].includes(tab)) switchTab(tab);
    }
  }

  init();
})();
