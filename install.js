// MySocial 설치 버튼 로직
// HTML에 <button id="installBtn">앱 다운로드</button> 하나만 있으면 동작함.
(function () {
  var btn = document.getElementById('installBtn');
  var deferredPrompt = null;

  var isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  var ua = navigator.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isSafari = /^((?!chrome|crios|fxios|edgios|android).)*safari/i.test(ua);

  // 서비스워커 등록
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function (e) {
        console.warn('SW 등록 실패', e);
      });
    });
  }

  // 이미 설치된 앱 안에서는 버튼 숨김
  if (isStandalone) {
    if (btn) btn.style.display = 'none';
    return;
  }

  // 크롬/엣지/안드로이드: 설치 가능 신호
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    if (btn) btn.style.display = '';
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    if (btn) btn.style.display = 'none';
    toast('설치 완료! 바탕화면/홈 화면에서 MySocial 켜봐 🎉');
  });

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'ms-install-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }

  function showIOSGuide() {
    if (document.getElementById('msIosGuide')) return;
    var wrap = document.createElement('div');
    wrap.id = 'msIosGuide';
    wrap.className = 'ms-install-modal';
    wrap.innerHTML =
      '<div class="ms-install-card">' +
      '<h3>아이폰에 설치하는 법</h3>' +
      (isSafari
        ? '<ol><li>아래(또는 위) <b>공유 버튼 ⬆️</b> 누르기</li>' +
          '<li><b>홈 화면에 추가</b> 누르기</li>' +
          '<li><b>추가</b> 누르면 끝!</li></ol>'
        : '<p>아이폰은 <b>Safari</b>에서만 설치돼. Safari로 이 주소 다시 열어줘!</p>') +
      '<button type="button" id="msIosClose">알겠어</button>' +
      '</div>';
    document.body.appendChild(wrap);
    document.getElementById('msIosClose').onclick = function () { wrap.remove(); };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.remove(); });
  }

  function showFallbackGuide() {
    toast('브라우저 주소창 오른쪽 설치(⊕) 아이콘 또는 메뉴 > "앱 설치"를 눌러줘');
  }

  if (btn) {
    // 기본은 보이게 두고 (iOS / 설치 신호 전에도 안내 가능)
    btn.addEventListener('click', function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; });
      } else if (isIOS) {
        showIOSGuide();
      } else {
        showFallbackGuide();
      }
    });
  }
})();
