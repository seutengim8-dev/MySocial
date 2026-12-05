fetch("/downloads/mysocial.apk", { method: "HEAD", cache: "no-store" })
  .then((response) => {
    if (!response.ok) return;
    document.getElementById("apkDownload").hidden = false;
    document.getElementById("apkUnavailable").hidden = true;
  })
  .catch((error) => console.warn("[app-download] Could not check APK availability", error));
