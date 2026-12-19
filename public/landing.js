(function () {
  "use strict";

  const ua = navigator.userAgent || "";
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);

  const cta = document.getElementById("cta");
  if (cta) {
    cta.classList.add(isIOS ? "platform-ios" : isAndroid ? "platform-android" : "platform-web");
  }

  const webBtn = document.getElementById("webBtn");
  if (webBtn) {
    if (isIOS) webBtn.textContent = "📱 MySocial 앱으로 열기 (홈 화면 추가)";
    else if (!isAndroid) webBtn.textContent = "💻 PC/Mac에 앱으로 설치";
  }

  const note = document.getElementById("platformNote");
  if (note) {
    if (isIOS) {
      note.textContent = "iPhone에서는 APK가 문서로 보여요. “앱으로 열기” → 공유 → 홈 화면에 추가를 누르면 앱처럼 설치되고, 네이티브 앱은 IPA를 사이드로드해서 설치해요.";
    } else if (isAndroid) {
      note.textContent = "Chrome에서 다운로드하면 설치 화면이 바로 열려요. \"기기 보호를 위해 앱이 차단되었습니다\"가 뜨면 아래 설치 안내를 확인해 주세요. 카카오톡·인스타그램 인앱 브라우저에서는 Chrome으로 다시 열어 주세요.";
    } else {
      note.textContent = "컴퓨터에서는 [PC/Mac에 앱으로 설치]를 누른 뒤 Chrome·Edge 주소창의 설치 아이콘 또는 앱 설정의 [앱으로 설치]를 누르면 바탕화면·작업표시줄·Dock에 설치돼요. (macOS Safari는 파일 → Dock에 추가) 더 빠른 선택 번역이 필요하면 아래 설치 섹션의 Windows 선택 번역 앱(Ctrl+Alt+T)을 사용할 수 있어요.";
    }
  }

  const metaEl = document.getElementById("apkMeta");
  if (!metaEl) return;

  function formatSize(bytes) {
    if (!Number.isFinite(bytes)) return "";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  fetch("/api/app-version", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((meta) => {
      if (!meta) {
        metaEl.textContent = "Android 8.0 이상 · 최신 APK";
        return;
      }
      const parts = [`v${meta.versionName}`];
      if (meta.size) parts.push(formatSize(meta.size));
      if (meta.sha256) parts.push("SHA-256 " + meta.sha256.slice(0, 10) + "…");
      if (meta.publishedAt) {
        try {
          parts.push(new Date(meta.publishedAt).toLocaleDateString("ko-KR"));
        } catch (e) {
          // ignore invalid date
        }
      }
      metaEl.textContent = parts.join(" · ");
      if (meta.notes) metaEl.title = meta.notes;
    })
    .catch(() => {
      metaEl.textContent = "Android 8.0 이상 · 최신 APK";
    });
})();
