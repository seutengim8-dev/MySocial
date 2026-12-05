(function (root) {
  const displayModes = ["standalone", "fullscreen", "minimal-ui"];
  let deferredInstallPrompt = null;

  function isInstalled() {
    return !!root.Capacitor?.isNativePlatform?.() ||
      root.navigator?.standalone === true ||
      displayModes.some((mode) => root.matchMedia?.(`(display-mode: ${mode})`)?.matches);
  }

  function isAndroidChrome() {
    const userAgent = root.navigator?.userAgent || "";
    return /Android/i.test(userAgent) &&
      /Chrome\/\d+/i.test(userAgent) &&
      !/EdgA|OPR|SamsungBrowser/i.test(userAgent);
  }

  function isiOSSafari() {
    const userAgent = root.navigator?.userAgent || "";
    return /iPhone|iPad|iPod/i.test(userAgent) &&
      /Safari/i.test(userAgent) &&
      !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
  }

  function showIOSInstallGuide() {
    const existing = root.document.getElementById("iosInstallGuide");
    if (existing) {
      existing.classList.remove("hidden");
      return;
    }

    const guide = root.document.createElement("div");
    guide.id = "iosInstallGuide";
    guide.className = "modal";
    guide.innerHTML = [
      '<div class="panel modal-card stack">',
      '<h2>홈 화면에 MySocial 추가</h2>',
      '<p class="sub">Safari 아래의 공유 버튼을 누른 뒤 “홈 화면에 추가”를 선택해줘.</p>',
      '<div class="row" id="iosInstallGuideActions"></div>',
      '</div>',
    ].join("");
    root.document.body.appendChild(guide);
    const closeButton = root.document.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "확인";
    closeButton.addEventListener("click", () => {
      guide.remove();
    });
    const actions = guide.querySelector?.("#iosInstallGuideActions");
    if (actions) actions.appendChild(closeButton);
  }

  async function showDownloadButton() {
    if (isInstalled()) return;
    if (!isAndroidChrome() && !isiOSSafari()) return;

    const actions = root.document.querySelector(".top .actions");
    if (!actions) return;

    if (typeof root.navigator?.getInstalledRelatedApps === "function") {
      try {
        const relatedApps = await root.navigator.getInstalledRelatedApps();
        if (relatedApps.some((app) => app.platform === "play" && app.id === "com.seutengim8.mysocial")) {
          return;
        }
      } catch (_) {}
    }

    const button = root.document.createElement("button");
    button.type = "button";
    button.className = "ghost";
    button.textContent = "📲 홈 화면에 설치";
    button.addEventListener("click", async () => {
      if (isiOSSafari()) {
        showIOSInstallGuide();
        return;
      }
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        return;
      }
      root.location.assign("/download.html");
    });
    actions.appendChild(button);
    root.addEventListener("appinstalled", () => button.remove(), { once: true });
  }

  root.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  showDownloadButton();
})(window);
