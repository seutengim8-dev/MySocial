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

// ---- 설치(PWA) + 오프라인 껍데기 ----
// 위쪽 push / notificationclick 코드는 기존 그대로야 (알림·수신 전화 유지).
// 채팅은 항상 실시간이라 네트워크 우선, API/업로드/다운로드는 캐시하지 않아.
const CACHE = "mysocial-shell-v2";
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (p.startsWith("/api") || p.startsWith("/uploads") || p.startsWith("/downloads") || p === "/sw.js" || p === "/admin") return;
  event.respondWith(
    fetch(req).then(res => {
      if (res && res.status === 200 && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      if (req.mode === "navigate") { const home = await caches.match("/"); if (home) return home; }
      return Response.error();
    })
  );
});
