(function () {
  "use strict";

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
