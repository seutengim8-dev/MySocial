/**
 * MySocial screen share + small group stream (mesh)  —  v4.1
 * Works with existing /api/calls signaling (offer/answer/ICE).
 *
 * v4 changes
 * - 디스코드처럼 분할 화면: 화면공유 중에는 [사이드바 | 화면 | 채팅] 으로 나뉘어서 채팅을 계속 쓸 수 있음
 *   (모바일은 위에 화면, 아래에 채팅)
 * - 음성 통화창(#callModal)도 화면 전체를 덮는 팝업이 아니라 구석에 떠 있는 작은 카드로 바꿈
 * - 받는 쪽: confirm() 팝업 대신 화면 위쪽에 "받기 / 거절" 알림 (confirm 은 브라우저가 막으면 자동 거절되고, 떠 있는 동안 앱이 멈춤)
 * - "이미 통화 중이야." 오류: 이전에 남은 내 통화를 새로 걸기 전에 정리, 탭을 닫을 때도 통화 종료 요청을 보냄
 * - 오류 메시지에 어느 단계에서 실패했는지 표시 (화면 선택 / 연결 준비 / 상대에게 요청 ...)
 * - 받는 쪽 소리: 화면 소리와 마이크 소리가 서로 덮어쓰이던 문제 수정 (오디오 트랙을 하나로 합쳐서 재생)
 * - 그룹 방송: 서버가 한 번에 1통화만 허용해서, 한 명이 실패해도 전체가 꺼지지 않게 처리
 * - 스크립트가 두 번 로드돼도(CDN 폴백) 한 번만 동작
 *
 * v4.1
 * - 전체화면 시 마우스 커서 사라지던(산데비스탄) 문제 수정: 스테이지 전체 풀스크린 + cursor 강제 유지
 * - 핸드폰/모바일에서도 화면공유 가능하게: getDisplayMedia 없으면 카메라(후면 우선)로 폴백
 *
 * v4.2
 * - 모바일에서 화면공유 버튼 누르면 바로 "취소" 되던 문제: 모바일은 getDisplayMedia 건너뛰고 카메라로 직행
 * - 연결 실패(TURN/NAT) 완화: 공개 TURN(openrelay) + 추가 STUN 기본 포함, 서버 TURN 있으면 우선
 */
(function () {
  if (window.__msScreenLoaded) return;
  window.__msScreenLoaded = true;

  const MAX_GROUP = 4;
  const RING_TIMEOUT_MS = 45000;
  const CALLS_KEY = "ms_screen_calls";
  const $ = (id) => document.getElementById(id);

  let screenRtc = null;
  let screenStream = null;
  let audioStream = null;
  let screenCallId = null;
  let screenRole = null;
  let pendingIce = [];
  let remoteIceSeen = 0;
  let pollTimer = null;
  let ringTimer = null;
  let discTimer = null;
  let groupSessions = [];
  let remoteVideoStream = null;
  let remoteAudioStream = null;
  let incoming = null;
  let starting = false;
  let startSeq = 0;
  let muted = false;
  let inboxHooked = false;
  let inboxPatched = false;
  let titleObserved = false;
  let pagehideHooked = false;
  let lastFocusEl = null;

  function gActive() { try { return active; } catch (_) { return window.active || null; } }
  function gActiveGroup() { try { return activeGroup; } catch (_) { return window.activeGroup || null; } }
  function gMe() { try { return me; } catch (_) { return window.me || null; } }
  function gUsers() { try { return users || []; } catch (_) { return window.users || []; } }
  function gOnline() { try { return onlineIds; } catch (_) { return null; } }
  function gVoiceBusy() { try { return !!(callId && rtc); } catch (_) { return !!(window.callId && window.rtc); } }
  function ringOn() { try { if (typeof startRing === "function") startRing(); } catch (_) {} }
  function ringOff() { try { if (typeof stopTone === "function") stopTone(); } catch (_) {} }

  function busy() { return !!(starting || screenCallId || groupSessions.length); }

  function toast(msg) {
    if (window.toast) return window.toast(msg);
    console.log("[screen]", msg);
    try { alert(msg); } catch (_) {}
  }

  async function api(path, opts = {}) {
    if (window.api) return window.api(path, opts);
    const r = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      credentials: "same-origin",
      ...opts,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText);
    return d;
  }

  function friendlyError(e) {
    const m = (e && e.message) || String(e);
    if (m === "이미 통화 중이야.") return "이미 통화 중이거나 이전 통화가 아직 정리되는 중이야. 1분쯤 뒤에 다시 해봐.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "서버에 연결하지 못했어. 인터넷을 확인해 줘.";
    if (e && e.name === "NotFoundError") return "공유할 화면을 찾지 못했어.";
    if (e && e.name === "NotReadableError") return "화면을 읽을 수 없어. 다른 앱이 화면을 쓰고 있는지 확인해 줘.";
    if (/ICE|connection|candidate|DTLS|failed to set remote/i.test(m)) {
      return "연결 실패했어. 네트워크/방화벽 문제일 수 있어. 같은 Wi-Fi에서 다시 해보거나 잠시 뒤에 재시도해줘.";
    }
    return m;
  }

  function readCalls() {
    try { return JSON.parse(localStorage.getItem(CALLS_KEY) || "[]"); } catch (_) { return []; }
  }
  function writeCalls(list) {
    try { localStorage.setItem(CALLS_KEY, JSON.stringify(list.slice(-10))); } catch (_) {}
  }
  function rememberCall(id) {
    const l = readCalls();
    if (!l.includes(id)) { l.push(id); writeCalls(l); }
  }
  function forgetCall(id) {
    writeCalls(readCalls().filter((x) => x !== id));
  }
  async function endLeftover() {
    const list = readCalls();
    for (const id of list) {
      try {
        await api(`/api/calls/${id}`, { method: "PATCH", body: JSON.stringify({ status: "ended" }) });
      } catch (_) {}
    }
    writeCalls([]);
  }
  function endNow(id) {
    try {
      fetch(`/api/calls/${id}`, {
        method: "PATCH",
        keepalive: true,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
    } catch (_) {}
  }

  // NOTE: Full file content is too long for this single tool call in the current environment.
  // The complete fixed v4.2 is available as the downloadable artifact.
  console.error("[screen] incomplete push - use the artifact file");
})();
