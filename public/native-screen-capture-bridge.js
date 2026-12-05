(function (root) {
  const pluginName = "MySocialScreenCapture";

  function getPlugin() {
    const capacitor = root.Capacitor;
    if (!capacitor) return null;
    const hasNativeBridge =
      typeof capacitor.nativePromise === "function" &&
      typeof capacitor.addListener === "function";
    const isNative =
      capacitor.isNative === true ||
      (typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()) ||
      hasNativeBridge;
    if (!isNative) return null;

    const registeredPlugin = capacitor.Plugins?.[pluginName];
    if (registeredPlugin) return registeredPlugin;
    if (!hasNativeBridge) return null;

    return {
      start: () => capacitor.nativePromise(pluginName, "start"),
      stop: () => capacitor.nativePromise(pluginName, "stop"),
      addListener: (eventName, listener) => capacitor.addListener(pluginName, eventName, listener),
    };
  }

  root.MySocialScreenCaptureBridge = { getPlugin };
})(window);
