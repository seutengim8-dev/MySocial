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

  const DEFAULT_SETTINGS = {
    myLang: "ko",
    partnerLang: "en",
    autoTranslate: true,
    tts: true,
    toneWarn: true
  };

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    status: null,
    voiceActive: false,
    translating: false,
    lastSharedText: ""
  };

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

  // ---------- tabs ----------
  function switchTab(name) {
    document.querySelectorAll(".tab").forEach((sec) => {
      sec.classList.toggle("active", sec.dataset.tab === name);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tabTarget === name);
    });
    window.scrollTo({ top: 0 });
    if (name === "translate" && isNative) refreshLog();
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

  function syncSettingsUI() {
    $("setMyLang").value = state.settings.myLang;
    $("setPartnerLang").value = state.settings.partnerLang;
    $("setAutoTranslate").checked = !!state.settings.autoTranslate;
    $("setTts").checked = !!state.settings.tts;
    $("setToneWarn").checked = !!state.settings.toneWarn;
  }

  function bindSettingsUI() {
    $("setMyLang").addEventListener("change", () => {
      state.settings.myLang = $("setMyLang").value;
      $("dstLang").value = state.settings.myLang;
      saveSettings();
    });
    $("setPartnerLang").addEventListener("change", () => {
      state.settings.partnerLang = $("setPartnerLang").value;
      $("srcLang").value = state.settings.partnerLang;
      saveSettings();
    });
    $("setAutoTranslate").addEventListener("change", () => {
      state.settings.autoTranslate = $("setAutoTranslate").checked;
      saveSettings();
    });
    $("setTts").addEventListener("change", () => {
      state.settings.tts = $("setTts").checked;
      saveSettings();
    });
    $("setToneWarn").addEventListener("change", () => {
      state.settings.toneWarn = $("setToneWarn").checked;
      saveSettings();
    });
  }

  // ---------- native status / permissions ----------
  function renderStatus(status) {
    const accessOk = !!(status && status.accessibility);
    const overlayOk = !!(status && status.overlay);
    const micOk = !!(status && status.mic);
    const notifOk = !!(status && status.notifications);

    const accessBadge = $("accessBadge");
    accessBadge.textContent = !isNative ? "웹 미리보기" : isIOS ? "공유·입력" : accessOk ? "켜짐" : "꺼짐";
    accessBadge.className = "badge " + (!isNative ? "" : isIOS || accessOk ? "ok" : "warn");

    $("accessHint").textContent = !isNative
      ? "웹 미리보기에서는 톤 검사와 관계 온도계를 바로 써볼 수 있어요. 자동 감지·번역은 앱에서 동작해요."
      : isIOS
        ? "iOS는 다른 앱 화면을 직접 읽을 수 없어요. 문장 통역·음성 통역·공유 시트(톤 검사)로 모든 SNS를 도와줘요."
        : accessOk
          ? "접근성 서비스가 켜져 있어요. 지원 앱에서 외국어 메시지를 감지하면 번역 창이 떠요."
          : "접근성 서비스를 켜야 다른 SNS의 메시지를 감지할 수 있어요.";

    setRow("stAccess", accessOk, isIOS ? "미지원" : null);
    setRow("stOverlay", overlayOk, isIOS ? "미지원" : null);
    setRow("stMic", micOk);
    setRow("stNotif", notifOk);

    const voiceBtn = $("voiceBtn");
    const voiceHint = $("voiceHint");
    state.voiceActive = !!(status && status.voiceActive);
    voiceBtn.disabled = !isNative;
    voiceBtn.textContent = state.voiceActive ? "음성 통역 중지" : "음성 통역 시작";
    voiceBtn.classList.toggle("danger", state.voiceActive);
    voiceBtn.classList.toggle("primary", !state.voiceActive);
    if (!isNative) {
      voiceHint.textContent = "MySocial 앱에서 마이크 권한과 함께 동작해요.";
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

    if (status && status.versionName) {
      $("appVersion").textContent = `MySocial ${status.versionName} (${status.versionCode || ""})`.trim();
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
      $("envBadge").textContent = "웹 미리보기";
      renderStatus(null);
      return;
    }
    $("envBadge").textContent = isIOS ? "iOS" : isAndroid ? "Android" : platform;
    try {
      state.status = await native.getStatus();
      renderStatus(state.status);
    } catch (e) {
      // keep UI usable even if the bridge is momentarily unavailable
    }
  }

  async function handleAction(action) {
    if (!isNative) {
      toast("MySocial 앱에서 열 수 있어요.");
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
        box.classList.remove("hidden");
        box.replaceChildren(
          h("div", "translated", "통역 엔진은 MySocial 앱(Android·iOS)에서 동작해요."),
          h("div", "meta", "웹 미리보기에서는 톤 검사와 관계 온도계를 바로 써볼 수 있어요. 앱을 설치하면 온디바이스 번역(ML Kit)을 사용할 수 있어요.")
        );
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
      if (!isNative) return;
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
    if (original) nodes.push(h("div", "meta", original));
    if (data.error) nodes.push(h("div", "meta", data.error));
    box.replaceChildren(...nodes);
  }

  async function refreshLog() {
    const box = $("translationLog");
    if (!isNative) {
      box.replaceChildren(h("p", "muted", "웹 미리보기에서는 기록이 없어요. 앱에서 감지되거나 음성 통역된 대화가 여기에 쌓여요."));
      return;
    }
    try {
      const res = await native.getLog();
      const entries = (res && res.entries) || [];
      if (!entries.length) {
        box.replaceChildren(h("p", "muted", isIOS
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
      "com.google.android.apps.messaging": "문자",
      "com.samsung.android.messaging": "문자",
      "com.microsoft.teams": "팀즈",
      "com.Slack": "슬랙",
      "com.nhn.android.band": "밴드",
      "voice": "음성 통역",
      "share": "공유한 문장"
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
    if (!isNative) {
      toast("웹 미리보기에서는 붙여넣기로 분석해 보세요.");
      return;
    }
    try {
      const res = await native.getLog();
      const entries = (res && res.entries) || [];
      if (entries.length === 0) {
        toast(isIOS ? "감지된 대화가 없어요. 음성 통역을 사용한 뒤 다시 시도해 주세요." : "감지된 대화가 없어요. 접근성 서비스를 켜고 대화한 뒤 다시 시도해 주세요.");
        return;
      }
      const messages = entries.map((e) => ({ fromMe: !!e.fromMe, text: e.text, at: e.t }));
      renderThermo(thermo.analyzeRelationship(messages));
      toast(`최근 감지 대화 ${messages.length}개로 측정했어요.`);
    } catch (e) {
      toast("감지된 대화를 불러오지 못했어요.");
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
        toast("MySocial 앱에서만 기록을 지울 수 있어요.");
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
      }
    });
    window.addEventListener("focus", () => {
      refreshStatus();
      checkSharedText();
    });
    setInterval(() => {
      if (!document.hidden) {
        checkSharedText();
        refreshStatus();
      }
    }, 3000);
  }

  // ---------- init ----------
  async function init() {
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
    await refreshStatus();
    if (isNative) {
      refreshLog();
      checkSharedText();
      $("translationLog").replaceChildren(h("p", "muted", "불러오는 중…"));
    }
  }

  init();
})();
