// MySocial 설치 버튼 로직 (PWA)
// #installBtn 이 있는 페이지에서 동작: 크롬/엣지/안드로이드는 설치창, 아이폰은 안내창.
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

  // 서비스워커 등록 (로그인 전에도 설치 가능하게). 이미 등록돼 있으면 그대로 재사용됨.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function (e) {
        console.warn('SW 등록 실패', e);
      });
    });
  }

  // 이미 설치된 앱 안에서는 버튼 숨김
  function hideBtn() {
    if (btn) (btn.closest('.install-footer') || btn).style.display = 'none';
  }

  if (isStandalone) {
    hideBtn();
    return;
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'ms-install-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  // 크롬/엣지/안드로이드: 설치 가능 신호
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    hideBtn();
    toast('설치 완료! 바탕화면/홈 화면에서 MySocial 켜봐 🎉');
  });

  function showIOSGuide() {
    if (document.getElementById('msIosGuide')) return;
    var wrap = document.createElement('div');
    wrap.id = 'msIosGuide';
    wrap.className = 'ms-install-modal';
    wrap.innerHTML =
      '<div class="ms-install-card">' +
      '<h3>아이폰에 설치하는 법</h3>' +
      (isSafari
        ? '<ol><li>화면 아래(또는 위)의 <b>공유 버튼 ⬆️</b> 누르기</li>' +
          '<li><b>홈 화면에 추가</b> 누르기</li>' +
          '<li><b>추가</b> 누르면 끝!</li></ol>'
        : '<p>아이폰은 <b>Safari</b>로 열어야 설치할 수 있어. Safari에서 이 주소를 다시 열어줘!</p>') +
      '<button type="button" id="msIosClose">알겠어</button>' +
      '</div>';
    document.body.appendChild(wrap);
    document.getElementById('msIosClose').onclick = function () { wrap.remove(); };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.remove(); });
  }

  if (btn) {
    btn.addEventListener('click', function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; });
      } else if (isIOS) {
        showIOSGuide();
      } else {
        toast('주소창 오른쪽의 설치(⊕) 아이콘이나 브라우저 메뉴의 "앱 설치"를 눌러줘');
      }
    });
  }
})();
