(function () {
  function load(src, onErr, onLoad) {
    var s = document.createElement("script");
    s.src = src;
    s.onerror = onErr || function () {};
    s.onload = onLoad || function () {};
    document.head.appendChild(s);
  }
  function loadApp() {
    load("/public-app-FIXED.js", function () {
      document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">앱 스크립트를 불러오지 못했어. 새로고침 해줘.</p>';
    });
  }
  function loadMedia() {
    load("/media-preview.js", loadApp, loadApp);
  }
  load("/i18n.js");
  load("/nearby.js");
  load("/pow.js", loadMedia, loadMedia);
  function loadScreenCall() {
    load("/screen-call.js");
  }
  function loadScreenAudio() {
    load("/screen-share-audio.js", loadScreenCall, loadScreenCall);
  }
  load("/native-screen-capture-bridge.js", loadScreenAudio, loadScreenAudio);
  load("/app-download.js");
  load("/app-update.js");
  function loadDocuments() {
    load("/documents.js", function () { console.error("자료 만들기 스크립트를 불러오지 못했어."); });
  }
  load("/document-summary.js", function () {
    console.error("요약 스크립트를 불러오지 못했어.");
    loadDocuments();
  }, loadDocuments);
})();
