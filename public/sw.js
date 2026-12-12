const CACHE_NAME = "mysocial-pwa-v14";
const CORE_ASSETS = [
  "/",
  "/app",
  "/guide",
  "/terms",
  "/privacy",
  "/download",
  "/index.html",
  "/app.js",
  "/documents.js",
  "/document-summary.js",
  "/i18n.js",
  "/nearby.js",
  "/pow.js",
  "/public-app-FIXED.js",
  "/screen-call.js",
  "/screen-share-audio.js",
  "/app-download.js",
  "/app-update.js",
  "/native-screen-capture-bridge.js",
  "/media-preview.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS)));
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
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  // APK 다운로드는 서비스워커가 건드리지 않는다. (큰 파일이 "/" 캐시를 덮어쓰는 것 방지)
  if (url.origin === self.location.origin && url.pathname.startsWith("/downloads/")) return;
  // 로그인한 사용자만 볼 수 있는 사진은 캐시에 남기지 않는다. (로그아웃 후 노출 방지)
  if (url.origin === self.location.origin && (url.pathname === "/media" || url.pathname.startsWith("/uploads/"))) return;
  if (url.origin === self.location.origin &&
      (url.pathname === "/api" || url.pathname.startsWith("/api/"))) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }
  if (event.request.mode === "navigate") {
    const cacheKey = url.origin === self.location.origin ? url.pathname : "/index.html";
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (response && response.ok && url.origin === self.location.origin) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(cacheKey, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(cacheKey)) || caches.match("/index.html");
      }
    })());
    return;
  }
  const isAppShell = url.origin === self.location.origin &&
    CORE_ASSETS.includes(url.pathname);
  if (isAppShell) {
    event.respondWith(fetch(event.request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request)));
    return;
  }
  // 앱 셸 밖의 동일 출처 파일도 네트워크 우선으로 받아야 새 배포가 즉시 반영된다.
  // (예전에는 app-update.js/download.html이 캐시에 박혀 업데이트 안내가 낡을 수 있었다)
  if (url.origin === self.location.origin) {
    event.respondWith(fetch(event.request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request)));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response && response.ok && response.type === "basic") {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    }
    return response;
  })));
});

self.addEventListener("push",event=>{
  let data={title:"MySocial",body:"새 알림이 도착했어.",url:"/app",tag:"mysocial",kind:"message"};
  try{if(event.data){const raw=event.data.json();data={...data,...raw}}}catch{try{data.body=event.data.text()}catch{}}
  const isCall=data.kind==="incoming-call";
  const options={
    body:data.body|| (isCall?"수신 전화":"새 메시지가 도착했어."),
    icon:"/icon-192.png",badge:"/icon-192.png",
    tag:data.tag||(isCall?"incoming-call":"mysocial-message"),renotify:true,
    silent:false,requireInteraction:isCall,
    vibrate:isCall?[500,250,500,250,900]:[250,120,250],
    timestamp:Date.now(),
    data:{url:data.url||"/app",kind:data.kind||"message",callId:data.callId||null}
  };
  if(isCall)options.actions=[{action:"open",title:"전화 화면 열기"}];
  event.waitUntil(self.registration.showNotification(data.title||"MySocial",options));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const data=event.notification.data||{};
  const url=!data.url||data.url==="/" ? "/app" : data.url.startsWith("/?") ? "/app"+data.url.slice(1) : data.url;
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
