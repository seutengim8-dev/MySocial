const CACHE_NAME = "mysocial-pwa-v3";
const CORE_ASSETS = [
  "/",
  "/index.html",
  "/app.js",
  "/public-app-FIXED.js",
  "/screen-call.js",
  "/app-download.js",
  "/native-screen-capture-bridge.js",
  "/media-preview.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png"
];

self.addEventListener("install", event => {
  // 파일 하나가 실패해도 설치 전체가 실패하지 않게 하나씩 담는다.
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    Promise.allSettled(CORE_ASSETS.map(path => cache.add(path)))
  ));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)));
    await clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // 다른 도메인(Cloudinary 사진/영상 등)은 서비스워커가 건드리지 않는다.
  // → 브라우저가 페이지의 CSP(imgSrc)대로 직접 불러온다.
  if (url.origin !== self.location.origin) return;

  // API, 업로드 파일, 다운로드 파일, 영상 구간 요청은 항상 네트워크로 직접 간다. (캐시하면 채팅/사진이 옛날 것으로 굳음)
  if (url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/uploads/") ||
      url.pathname.startsWith("/downloads/") ||
      request.headers.has("range")) return;

  // 페이지 이동: 네트워크 우선, 오프라인이면 저장해 둔 첫 화면
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      // 첫 화면만 저장한다. (약관 등 다른 페이지가 "/"를 덮어쓰지 않게)
      if (response && response.ok && url.pathname === "/") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put("/", copy));
      }
      return response;
    }).catch(() => caches.match("/index.html").then(r => r || caches.match("/"))));
    return;
  }

  // 앱 기본 파일: 네트워크 우선, 실패하면 저장본
  if (CORE_ASSETS.includes(url.pathname)) {
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request)));
  }
  // 그 외는 브라우저 기본 동작
});

self.addEventListener("push",event=>{
  let data={title:"MySocial",body:"새 알림이 도착했어.",url:"/",tag:"mysocial",kind:"message"};
  try{if(event.data){const raw=event.data.json();data={...data,...raw}}}catch{try{data.body=event.data.text()}catch{}}
  const isCall=data.kind==="incoming-call";
  const options={
    body:data.body|| (isCall?"수신 전화":"새 메시지가 도착했어."),
    icon:"/icon-192.png",badge:"/icon-192.png",
    tag:data.tag||(isCall?"incoming-call":"mysocial-message"),renotify:true,
    silent:false,requireInteraction:isCall,
    vibrate:isCall?[500,250,500,250,900]:[250,120,250],
    timestamp:Date.now(),
    data:{url:data.url||"/",kind:data.kind||"message",callId:data.callId||null}
  };
  if(isCall)options.actions=[{action:"open",title:"전화 화면 열기"}];
  event.waitUntil(self.registration.showNotification(data.title||"MySocial",options));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const data=event.notification.data||{};
  const url=data.url||"/";
  event.waitUntil((async()=>{
    const list=await clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of list){
      if("focus" in client){
        try{await client.navigate(url)}catch{}
        return client.focus();
      }
    }
    return clients.openWindow(url);
  })());
});
self.addEventListener("notificationclose",()=>{});
