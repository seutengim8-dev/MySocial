// APK가 실제로 준비돼 있을 때만 다운로드 버튼을 보여준다.
// (/downloads/mysocial.apk 는 GitHub Release 로 넘어갈 수 있어서 HEAD 로 확인하지 않고 서버에 물어본다.)
fetch("/api/apk-status", { cache: "no-store" })
  .then((response) => (response.ok ? response.json() : null))
  .then((data) => {
    if (!data || !data.available) return;
    document.getElementById("apkDownload").hidden = false;
    document.getElementById("apkUnavailable").hidden = true;
  })
  .catch((error) => console.warn("[app-download] Could not check APK availability", error));
