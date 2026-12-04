/* Loads fixed client + screen share module */
(function () {
  function load(src, onErr) {
    var s = document.createElement("script");
    s.src = src;
    s.onerror = onErr || function () {};
    document.head.appendChild(s);
    return s;
  }
  load("https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@main/public-app-FIXED.js", function () {
    load("https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@fb81fb07917af906def7ffa1c343cbfa6206645d/public-app-FIXED.js", function () {
      document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">앱 스크립트를 불러오지 못했어. 새로고침 해줘.</p>';
    });
  });
  // same-origin first (after deploy), then CDN fallback
  load("/screen-call.js", function () {
    load("https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@main/public/screen-call.js");
  });
})();
