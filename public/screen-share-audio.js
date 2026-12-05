(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MySocialScreenShareAudio = api;
})(typeof window === "undefined" ? globalThis : window, function () {
  function collectSources(screen, microphone) {
    return {
      system: screen && typeof screen.getAudioTracks === "function" ? screen.getAudioTracks() : [],
      microphone: microphone && typeof microphone.getAudioTracks === "function"
        ? microphone.getAudioTracks()
        : [],
    };
  }

  function availableSources(sources) {
    return ["system", "microphone"].filter((name) =>
      Array.isArray(sources[name]) && sources[name].some((track) => track.readyState !== "ended")
    );
  }

  function initialSource(sources) {
    const available = availableSources(sources);
    return available.includes("system") ? "system" : available[0] || null;
  }

  function nextSource(sources, current) {
    const available = availableSources(sources);
    if (available.length < 2) return current === available[0] ? null : available[0] || null;
    const index = available.indexOf(current);
    return available[(index + 1 + available.length) % available.length];
  }

  function applySource(sources, selected) {
    for (const [name, tracks] of Object.entries(sources)) {
      for (const track of tracks) track.enabled = name === selected;
    }
  }

  function sourceLabel(source) {
    if (source === "system") return "🔊 컴퓨터 소리";
    if (source === "microphone") return "🎙️ 마이크";
    return "🔇 소리 꺼짐";
  }

  return { collectSources, availableSources, initialSource, nextSource, applySource, sourceLabel };
});
