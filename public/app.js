/* temporary loader: loads last known-good app.js until full file is replaced */
(function () {
  var s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@8aa5f19fd8a0da353563455a14798e1f454561e1/public/app.js";
  s.onerror = function () {
    document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">앱 스크립트를 불러오지 못했어. 새로고침 해줘.</p>';
  };
  document.head.appendChild(s);
})();
