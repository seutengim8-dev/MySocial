/* Loads fixed client: image preview + self-chat image upload */
(function () {
  var s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@main/public-app-FIXED.js";
  s.onerror = function () {
    // fallback to commit-pinned copy
    var s2 = document.createElement("script");
    s2.src = "https://cdn.jsdelivr.net/gh/seutengim8-dev/MySocial@fb81fb07c6e3f0e0e0e0e0e0e0e0e0e0e0e0e0e0/public-app-FIXED.js";
    s2.onerror = function () {
      document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">앱 스크립트를 불러오지 못했어. 새로고침 해줘.</p>';
    };
    document.head.appendChild(s2);
  };
  document.head.appendChild(s);
})();
