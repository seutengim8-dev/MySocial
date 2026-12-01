// MySocial Service Worker
// 목적: 설치 가능 조건 충족 + 오프라인 껍데기 캐시.
// API / 소켓 / 업로드는 절대 캐시하지 않음 (채팅은 항상 실시간).
const CACHE = 'mysocial-shell-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;            // 외부(Cloudinary 등) 패스
  if (url.pathname.startsWith('/api')) return;            // API 패스
  if (url.pathname.startsWith('/socket.io')) return;      // 실시간 패스
  if (url.pathname.startsWith('/uploads')) return;        // 업로드 패스

  // 페이지 이동: 네트워크 우선, 실패하면 캐시된 홈
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/')));
    return;
  }

  // 정적 파일: 캐시 우선 + 뒤에서 갱신
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
