"use strict";

(function () {
  const api = window.mysocialOverlay || {
    onResult() {},
    copy: async () => false,
    close() {},
    openApp() {}
  };

  const el = (id) => document.getElementById(id);
  const sourceEl = el("source");
  const translatedEl = el("translated");
  const errorEl = el("error");
  const langEl = el("lang");
  const countEl = el("count");
  const engineEl = el("engine");
  const privacyEl = el("privacy");
  const copyBtn = el("copyBtn");
  const appBtn = el("appBtn");
  const closeBtn = el("closeBtn");

  let current = null;
  let feedbackTimer = null;

  function setError(message) {
    errorEl.textContent = message || "";
    errorEl.classList.toggle("hidden", !message);
  }

  function setPrivacy(text) {
    privacyEl.textContent = text + " · 60초 후 닫힘";
  }

  function render(payload) {
    current = payload || {};
    const source = typeof current.source === "string" ? current.source : "";
    if (source) sourceEl.textContent = source;
    countEl.textContent = source ? source.length.toLocaleString("ko-KR") + "자" : "";
    setError("");
    copyBtn.disabled = true;

    if (current.status === "loading") {
      langEl.textContent = "번역 중…";
      translatedEl.classList.add("loading");
      translatedEl.textContent = "번역하고 있어요…";
      engineEl.textContent = "";
      setPrivacy("선택한 문장만 번역해요");
      return;
    }

    if (current.status === "error") {
      langEl.textContent = "번역 실패";
      translatedEl.classList.remove("loading");
      translatedEl.textContent = "번역 결과를 표시하지 못했어요.";
      engineEl.textContent = "";
      setError(current.error || "잠시 후 다시 시도해 주세요.");
      setPrivacy("선택한 문장은 저장되지 않아요");
      return;
    }

    if (current.status === "ok") {
      const from = current.detectedLabel || "자동";
      const to = current.targetLabel || "번역";
      langEl.textContent = from + " → " + to;
      translatedEl.classList.remove("loading");
      translatedEl.textContent = current.translated || source;
      engineEl.textContent = current.engine === "device" ? "기기 내 번역" : "Google 번역";
      copyBtn.disabled = !current.translated;
      setPrivacy(current.engine === "device" ? "이 기기에서 번역했어요" : "선택한 문장만 Google 번역으로 전송했어요");
    }
  }

  copyBtn.addEventListener("click", async () => {
    if (!current || !current.translated) return;
    const copied = await api.copy(current.translated);
    if (!copied) return;
    clearTimeout(feedbackTimer);
    copyBtn.textContent = "복사됨";
    copyBtn.disabled = true;
    feedbackTimer = setTimeout(() => {
      copyBtn.textContent = "복사";
      copyBtn.disabled = false;
    }, 1200);
  });

  appBtn.addEventListener("click", () => api.openApp());
  closeBtn.addEventListener("click", () => api.close());
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") api.close();
  });

  api.onResult(render);
})();