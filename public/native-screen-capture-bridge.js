(function (root) {
  const pluginName = "MySocialScreenCapture";

  function getPlugin() {
    const capacitor = root.Capacitor;
    if (typeof capacitor?.isNativePlatform !== "function" || !capacitor.isNativePlatform()) {
      return null;
    }

    if (typeof capacitor.isPluginAvailable === "function" &&
        !capacitor.isPluginAvailable(pluginName)) {
      return null;
    }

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

  root.MySocialScreenCaptureBridge = { getPlugin };
})(window);
