// MySocial Service Worker
// 1) 푸시 알림 (새 메시지 / 수신 전화 / 부재중)
// 2) 설치(PWA) + 오프라인 껍데기 캐시

// ---- 수신 전화: 받거나 거절하거나 상대가 끊을 때까지 알림을 계속 다시 울림 ----
const CALL_RING_MS = 58000;   // 서버가 1분 지난 전화는 부재중 처리하니까 그 직전까지만
const CALL_RING_GAP = 3500;   // 이 간격으로 알림 소리/진동을 다시 울림
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function isCallStillRinging(callId) {
  if (!callId) return true;
  try {
    const r = await fetch("/api/calls/" + encodeURIComponent(callId), { credentials: "same-origin", cache: "no-store" });
    if (r.status === 404) return false;
    if (!r.ok) return true;              // 로그인 만료 등으로 확인 못 하면 시간 제한까지는 계속 울림
    const d = await r.json();
    return !!d.call && d.call.status === "ringing";
  } catch { return true; }
}
async function closeNotifications(tag) {
  try { for (const n of await self.registration.getNotifications({ tag })) n.close(); } catch {}
}
async function appIsVisible() {
  try {
    const list = await clients.matchAll({ type: "window", includeUncontrolled: true });
    return list.some(c => c.visibilityState === "visible");
  } catch { return false; }
}

self.addEventListener("push", event => {
  let data = { title: "MySocial", body: "새 알림이 도착했어.", url: "/", tag: "mysocial", kind: "message" };
  try { if (event.data) { const raw = event.data.json(); data = { ...data, ...raw } } } catch { try { data.body = event.data.text() } catch {} }

  // 발신자가 먼저 끊음 → 울리던 알림을 닫고 부재중 전화로 바꿔 보여줌
  if (data.kind === "call-cancelled") {
    event.waitUntil((async () => {
      await closeNotifications("call-" + (data.callId || ""));
      await self.registration.showNotification(data.title || "📵 부재중 전화", {
        body: data.body || "전화를 놓쳤어.",
        icon: "/icon-192.png", badge: "/icon-192.png",
        tag: "missed-" + (data.callId || Date.now()),
        silent: true,
        data: { url: "/", kind: "missed-call", callId: data.callId || null }
      });
    })());
    return;
  }

  const isCall = data.kind === "incoming-call";
  const options = {
    body: data.body || (isCall ? "수신 전화" : "새 메시지가 도착했어."),
    icon: "/icon-192.png", badge: "/icon-192.png",
    tag: data.tag || (isCall ? "incoming-call" : "mysocial-message"), renotify: true,
    silent: false, requireInteraction: isCall,
    vibrate: isCall ? [500, 250, 500, 250, 900] : [250, 120, 250],
    timestamp: Date.now(),
    data: { url: data.url || "/", kind: data.kind || "message", callId: data.callId || null }
  };
  if (isCall) options.actions = [{ action: "open", title: "전화 화면 열기" }];

  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || "MySocial", options);
    if (!isCall) return;
    const started = Date.now();
    while (Date.now() - started < CALL_RING_MS) {
      await sleep(CALL_RING_GAP);
      if (!(await isCallStillRinging(data.callId))) { await closeNotifications(options.tag); return; }
      if (await appIsVisible()) continue;   // 앱 화면이 열려 있으면 앱 안 벨소리가 울리니까 알림 반복은 쉼
      await self.registration.showNotification(data.title || "MySocial", { ...options, renotify: true, timestamp: Date.now() });
    }
    await closeNotifications(options.tag);   // 끝까지 안 받으면 정리
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || "/";
  event.waitUntil((async () => {
    const list = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of list) {
      if ("focus" in client) {
        try { await client.navigate(url) } catch {}
        return client.focus();
      }
    }
    return clients.openWindow(url);
  })());
});
self.addEventListener("notificationclose", () => {});

// ---- 설치(PWA) + 오프라인 껍데기 ----
// 채팅은 항상 실시간이라 네트워크 우선, API/업로드/다운로드는 캐시하지 않아.
const CACHE = "mysocial-shell-v3";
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
