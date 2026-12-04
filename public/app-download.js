(function (root) {
  const displayModes = ["standalone", "fullscreen", "minimal-ui"];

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

  function showDownloadButton() {
    if (isInstalled() || !isAndroidChrome()) return;

    const actions = root.document.querySelector(".top .actions");
    if (!actions) return;

    const button = root.document.createElement("button");
    button.type = "button";
    button.className = "ghost";
    button.textContent = "📲 앱 다운로드";
    button.addEventListener("click", () => root.location.assign("/download.html"));
    actions.appendChild(button);
    root.addEventListener("appinstalled", () => button.remove(), { once: true });
  }

  showDownloadButton();
})(window);
