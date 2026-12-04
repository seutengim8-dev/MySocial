/* Loads main client + screen share module (same-origin only) */
(function () {
  function load(src, onErr) {
    var s = document.createElement("script");
    s.src = src;
    s.onerror = onErr || function () {};
    document.head.appendChild(s);
    return s;
  }
  load("/main-app.js", function () {
    document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">앱 스크립트를 불러오지 못했어. 새로고침 해줘.</p>';
  });
  load("/screen-call.js");
})();
