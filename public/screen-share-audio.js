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

  function decodePcmFrame(frame, binary) {
    if (!frame || typeof binary !== "string") return null;
    const channels = Math.max(1, Math.min(8, Number(frame.channels) || 1));
    const bitsPerSample = Number(frame.bitsPerSample) || 16;
    const bytesPerSample = bitsPerSample / 8;
    if (bytesPerSample !== 2 && bytesPerSample !== 4) return null;
    const sampleCount = Math.floor(binary.length / (bytesPerSample * channels));
    if (!sampleCount) return null;

    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    const isFloat = !!frame.isFloat;
    const nonInterleaved = !!frame.nonInterleaved;
    const bigEndian = !!frame.bigEndian;
    const channelData = [];
    for (let channel = 0; channel < channels; channel++) {
      const samples = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        const sampleIndex = nonInterleaved
          ? (channel * sampleCount + i) * bytesPerSample
          : (i * channels + channel) * bytesPerSample;
        if (sampleIndex + bytesPerSample > bytes.length) break;
        if (isFloat && bitsPerSample === 32) {
          samples[i] = view.getFloat32(sampleIndex, !bigEndian);
        } else if (bitsPerSample === 16) {
          samples[i] = view.getInt16(sampleIndex, !bigEndian) / 32768;
        } else {
          samples[i] = view.getInt32(sampleIndex, !bigEndian) / 2147483648;
        }
      }
      channelData.push(samples);
    }

    return {
      sampleRate: Number(frame.sampleRate) || 24000,
      channelData,
    };
  }

  function sourceLabel(source) {
    if (source === "system") return "🔊 컴퓨터 소리";
    if (source === "microphone") return "🎙️ 마이크";
    return "🔇 소리 꺼짐";
  }

  return {
    collectSources,
    availableSources,
    initialSource,
    nextSource,
    applySource,
    decodePcmFrame,
    sourceLabel,
  };
});
