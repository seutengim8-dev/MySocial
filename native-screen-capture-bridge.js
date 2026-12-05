(function (root) {
  const pluginName = "MySocialScreenCapture";

  function cap() {
    return root.Capacitor;
  }

  // 설치형(APK/iOS) 앱 안에서 돌고 있는지
  function isNativeApp() {
    const c = cap();
    try {
      if (typeof c?.isNativePlatform === "function") return !!c.isNativePlatform();
      if (typeof c?.getPlatform === "function") return c.getPlatform() !== "web";
    } catch (_) {}
    return false;
  }

  // 홈 화면에 추가한 웹앱(PWA / Chrome "앱 설치")인지
  function isStandalone() {
    try {
      return (
        root.matchMedia("(display-mode: standalone)").matches ||
        root.navigator.standalone === true ||
        (root.document.referrer || "").includes("android-app://")
      );
    } catch (_) {
      return false;
    }
  }

  function isMobile() {
    return /Android|iPhone|iPad|iPod/i.test(root.navigator.userAgent || "");
  }

  function describeEnvironment() {
    const c = cap();
    let platform = "none";
    try { platform = c?.getPlatform?.() || "none"; } catch (_) {}
    return {
      native: isNativeApp(),
      platform,
      standalone: isStandalone(),
      mobile: isMobile(),
      hasDisplayMedia: typeof root.navigator.mediaDevices?.getDisplayMedia === "function",
      hasPlugin: !!c?.Plugins?.[pluginName],
    };
  }

  function getPlugin() {
    const capacitor = cap();
    if (!isNativeApp()) return null;

    const registeredPlugin = capacitor.Plugins?.[pluginName];
    if (registeredPlugin) return registeredPlugin;
    if (typeof capacitor.nativePromise !== "function" || typeof capacitor.addListener !== "function") {
      return null;
    }

    return {
      start: () => capacitor.nativePromise(pluginName, "start"),
      stop: () => capacitor.nativePromise(pluginName, "stop"),
      addListener: (eventName, listener) => capacitor.addListener(pluginName, eventName, listener),
    };
  }

  root.MySocialScreenCaptureBridge = { getPlugin, isNativeApp, isStandalone, describeEnvironment };
  root.MySocialEnv = describeEnvironment;

  /* 폰 브라우저/웹앱(PWA)에는 화면 캡처 기능(getDisplayMedia)이 아예 없다.
   * screen-call.js 는 이 함수가 없으면 "설치형 앱에서 이용해줘"라고만 말해서,
   * 이미 설치했다고 생각하는 사람은 뭘 해야 할지 알 수 없었다.
   * → 없을 때만, 지금 어떤 상태인지 알려주는 안내로 대신한다. (PC 브라우저와 네이티브 앱에는 영향 없음) */
  try {
    const md = root.navigator.mediaDevices;
    if (md && typeof md.getDisplayMedia !== "function" && isMobile() && !isNativeApp()) {
      md.getDisplayMedia = async function () {
        const env = describeEnvironment();
        const ios = /iPhone|iPad|iPod/i.test(root.navigator.userAgent || "");
        const where = env.standalone
          ? "지금 쓰는 건 홈 화면에 추가한 웹앱(PWA)이야. 웹앱은 폰 화면 공유를 지원하지 않아."
          : "지금은 폰 브라우저로 접속 중이야. 브라우저는 폰 화면 공유를 지원하지 않아.";
        const what = ios
          ? "iPhone은 화면 공유가 들어 있는 MySocial iOS 앱에서만 돼."
          : "화면 공유가 들어 있는 MySocial APK 앱을 설치해서 그 앱으로 열어줘. (설치: /download)";
        const diag = " [진단: 앱안=" + (env.native ? "예" : "아니오") +
          ", 웹앱모드=" + (env.standalone ? "예" : "아니오") + "]";
        console.warn("[screen]", env);
        const err = new Error(where + " " + what + diag);
        err.name = "MobileWebScreenShareUnsupported";
        throw err;
      };
    }
  } catch (e) {
    console.warn("[screen] 안내 대체 함수를 만들지 못했어", e);
  }
})(window);
