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
 *
 * v4.2
 * - 화면 공유는 OS 화면 선택창에서 직접 승인한 화면만 전송하고 카메라로 대체하지 않음
 * - 모바일 브라우저의 getDisplayMedia와 Capacitor 네이티브 캡처 브리지를 지원
 * - STUN 직접 연결을 유지하고 TURN은 배포 서버 설정만 사용 (공용 릴레이 fallback 없음)
 * - 카메라 권한: 큰 버튼 하나 누르면 브라우저 네이티브 권한 팝업이 바로 뜨게 (MZ 친화)
 *   거부된 경우에만 설정 안내 표시
 */
(function () {
  if (window.__msScreenLoaded) return;
  window.__msScreenLoaded = true;

  const MAX_GROUP = 4;
  const RING_TIMEOUT_MS = 45000;
  const CALLS_KEY = "ms_screen_calls";
  const SHARE_PREF_KEY = "ms_screen_share_allowed";
  const $ = (id) => document.getElementById(id);

  let screenRtc = null;
  let screenTurnConfigured = false;
  let screenTurnPortOne = false;
  let screenTurnIceError = null;
  let screenTurnConfigError = null;
  let outgoingScreenShareAllowed = true;
  let sharePreferenceLoaded = false;
  let outgoingScreenShareStarting = false;
  let screenStream = null;
  let audioStream = null;
  let audioSources = { system: [], microphone: [] };
  let activeAudioSource = null;
  let screenCallId = null;
  let screenRole = null; // "caller" | "callee"
  let pendingIce = [];
  let remoteIceSeen = 0;
  let pollTimer = null;
  let ringTimer = null;
  let discTimer = null;
  let groupSessions = [];
  let remoteVideoStream = null;
  let remoteAudioStream = null;
  let localSharing = false;
  let localShareSenders = [];
  let negotiationArmed = false;
  let makingOffer = false;
  let seenSignals = new Set();
  let sdpCursor = "";
  let signalBusy = false;
  let incoming = null;
  let starting = false;
  let startSeq = 0;
  let inboxHooked = false;
  let inboxPatched = false;
  let titleObserved = false;
  let pagehideHooked = false;
  let lastFocusEl = null;

  /* ---------- 메인 앱 상태 읽기 ----------
   * public-app-FIXED.js 는 일반 <script> 라서 최상위 let 변수가 window 속성이 아님.
   * 그래도 같은 전역 렉시컬 스코프라서 변수 이름으로는 읽을 수 있어. */
  function gActive() { try { return active; } catch (_) { return window.active || null; } }
  function gActiveGroup() { try { return activeGroup; } catch (_) { return window.activeGroup || null; } }
  function gMe() { try { return me; } catch (_) { return window.me || null; } }
  function gUsers() { try { return users || []; } catch (_) { return window.users || []; } }
  function gOnline() { try { return onlineIds; } catch (_) { return null; } }
  function gVoiceBusy() { try { return !!(callId && rtc); } catch (_) { return !!(window.callId && window.rtc); } }
  function ringOn() { try { if (typeof startRing === "function") startRing(); } catch (_) {} }
  function ringOff() { try { if (typeof stopTone === "function") stopTone(); } catch (_) {} }

  function busy() { return !!(starting || screenCallId || groupSessions.length); }

  function getAudioTools() {
    return window.MySocialScreenShareAudio || {
      collectSources: (screen, microphone) => ({
        system: screen?.getAudioTracks?.() || [],
        microphone: microphone?.getAudioTracks?.() || [],
      }),
      availableSources: (sources) => ["system", "microphone"].filter((name) =>
        (sources[name] || []).some((track) => track.readyState !== "ended")
      ),
      initialSource: (sources) => {
        const available = ["system", "microphone"].filter((name) =>
          (sources[name] || []).some((track) => track.readyState !== "ended")
        );
        return available.includes("system") ? "system" : available[0] || null;
      },
      nextSource: (sources, current) => {
        const available = ["system", "microphone"].filter((name) =>
          (sources[name] || []).some((track) => track.readyState !== "ended")
        );
        if (available.length < 2) return current === available[0] ? null : available[0] || null;
        return available[(available.indexOf(current) + 1 + available.length) % available.length];
      },
      applySource: (sources, selected) => {
        for (const [name, tracks] of Object.entries(sources)) {
          for (const track of tracks) track.enabled = name === selected;
        }
      },
      sourceLabel: (source) => source === "system"
        ? "🔊 컴퓨터 소리"
        : source === "microphone" ? "🎙️ 마이크" : "🔇 소리 꺼짐",
    };
  }

  function setAudioSource(source) {
    const tools = getAudioTools();
    activeAudioSource = source;
    tools.applySource(audioSources, source);
    const button = $("ssMute");
    if (!button) return;
    button.textContent = tools.sourceLabel(source);
    button.title = "눌러서 컴퓨터 소리와 마이크를 전환";
    button.setAttribute("aria-label", button.title);
  }

  function toggleAudioSource() {
    const tools = getAudioTools();
    setAudioSource(tools.nextSource(audioSources, activeAudioSource));
  }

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
    // WebRTC 연결 실패만 (넓은 "connection" 단어는 쓰지 않음)
    if (/ICE failed|iceConnectionState|DTLS|failed to set remote description|PeerConnection/i.test(m)) {
      return connectionFailureMessage();
    }
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) {
      return "화면 공유 권한이 필요해. 시스템 화면 공유 창에서 허용해줘.";
    }
    if (e && (e.name === "NotFoundError" || e.name === "DevicesNotFoundError")) {
      return "공유할 화면을 찾지 못했어.";
    }
    if (e && (e.name === "NotReadableError" || e.name === "TrackStartError")) {
      return "화면을 공유할 수 없어. 다른 화면 공유를 종료하고 다시 시도해줘.";
    }
    if (e && e.name === "OverconstrainedError") {
      return "이 기기에서 지원하지 않는 카메라 설정이야. 다시 시도해줘.";
    }
    if (/카메라 권한|Permission denied|permission/i.test(m)) {
      return "카메라 권한이 필요해. 허용 후 다시 시도해줘.";
    }
    return m;
  }

  function loadSharePreference() {
    if (sharePreferenceLoaded) return;
    sharePreferenceLoaded = true;
    try {
      outgoingScreenShareAllowed = localStorage.getItem(SHARE_PREF_KEY) !== "false";
    } catch (e) {
      console.warn("[screen] could not read screen-share preference", e);
    }
  }

  function canStartOutgoingScreenShare() {
    if (outgoingScreenShareAllowed) return true;
    toast("내 화면 공유가 꺼져 있어. 프로필 설정에서 허용해줘.");
    return false;
  }

  /* 카메라 권한 — MZ 친화적 UX
   * - 버튼 누르면 getUserMedia 호출 → 브라우저가 허용 가능하면 네이티브 팝업 뜸
   * - 이미 거부된 상태(웹앱 포함)면 시스템 설정 안내 (JS로는 강제 허용 불가)
   */
  function isIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  }
  function isAndroid() {
    return /Android/i.test(navigator.userAgent || "");
  }
  function isStandaloneApp() {
    try {
      return (
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true ||
        document.referrer.includes("android-app://")
      );
    } catch (_) {
      return false;
    }
  }

  async function getCameraPermissionState() {
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const st = await navigator.permissions.query({ name: "camera" });
        return st.state; // "granted" | "denied" | "prompt"
      }
    } catch (_) {}
    return "unknown";
  }

  function showCameraPermissionHelp(opts = {}) {
    const { onGranted, alreadyBlocked } = opts;
    let m = $("msCamPermModal");
    if (m) m.remove();

    m = document.createElement("div");
    m.id = "msCamPermModal";
    m.className = "modal";

    // 웹앱(홈화면 추가) 기준 안내
    const blockedGuide = isIOS()
      ? "아이폰 웹앱에서 권한 켜는 법:<br><br>" +
        "1. 홈 화면 <strong>설정</strong> 앱 열기<br>" +
        "2. 아래로 내려서 <strong>Safari</strong> 찾기<br>" +
        "3. <strong>카메라</strong> → <strong>허용</strong><br>" +
        "4. MySocial 앱 <strong>완전히 종료</strong> 후 다시 켜기<br>" +
        "5. 화면공유 다시 누르기"
      : isAndroid()
      ? "안드로이드 웹앱에서 권한 켜는 법:<br><br>" +
        "1. 핸드폰 <strong>설정</strong> → <strong>앱</strong><br>" +
        "2. <strong>MySocial</strong> (또는 Chrome) 찾기<br>" +
        "3. <strong>권한</strong> → <strong>카메라</strong> → <strong>허용</strong><br>" +
        "4. 앱 완전히 종료 후 다시 켜기<br>" +
        "5. 화면공유 다시 누르기"
      : "권한이 막혀 있어. 기기 설정에서 카메라를 허용한 뒤<br>앱을 다시 실행해줘.";

    m.innerHTML =
      '<div class="panel modal-card stack" role="dialog" aria-modal="true" style="max-width:340px;text-align:center">' +
      '<div style="font-size:42px;line-height:1;margin-bottom:8px">📷</div>' +
      '<h2 id="msCamPermTitle" style="margin:0 0 6px">카메라 권한이 필요해</h2>' +
      '<p id="msCamPermDesc" class="sub" style="margin:0 0 16px">아래 버튼 누르면<br>허용 창이 뜰 거야. <strong>허용</strong>만 눌러줘!</p>' +
      '<button id="msCamPermAllow" type="button" style="width:100%;padding:14px 16px;font-size:16px;font-weight:600">카메라 허용하고 시작</button>' +
      '<button id="msCamPermClose" class="ghost" type="button" style="width:100%;margin-top:8px">나중에</button>' +
      '<p id="msCamPermHint" class="sub" style="display:none;margin-top:14px;font-size:14px;text-align:left;line-height:1.55"></p>' +
      "</div>";
    document.body.appendChild(m);

    const close = () => m.classList.add("hidden");
    $("msCamPermClose").onclick = close;
    m.addEventListener("click", (e) => {
      if (e.target === m) close();
    });

    const showBlockedUI = () => {
      $("msCamPermTitle").textContent = "권한이 막혀 있어 🔒";
      $("msCamPermDesc").innerHTML =
        "예전에 카메라를 거부해서<br>앱에서 다시 못 켜.<br><strong>핸드폰 설정</strong>에서 직접 허용해야 해.";
      $("msCamPermAllow").style.display = "none";
      $("msCamPermHint").style.display = "block";
      $("msCamPermHint").innerHTML = blockedGuide;
      $("msCamPermClose").textContent = "알겠어";
    };

    if (alreadyBlocked) {
      showBlockedUI();
      return;
    }

    getCameraPermissionState().then((state) => {
      if (state === "denied") showBlockedUI();
    });

    $("msCamPermAllow").onclick = async () => {
      const btn = $("msCamPermAllow");
      btn.disabled = true;
      btn.textContent = "권한 요청 중...";
      try {
        // 브라우저/웹뷰가 허용 가능한 상태면 여기서 네이티브 팝업이 뜸
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        stream.getTracks().forEach((t) => t.stop());
        close();
        toast("카메라 허용됐어! 바로 시작할게.");
        if (typeof onGranted === "function") onGranted();
        else {
          setTimeout(() => {
            try {
              if ($("screenCallBtn")) $("screenCallBtn").click();
              else startScreenCall1to1();
            } catch (_) {}
          }, 300);
        }
      } catch (e) {
        // 이미 거부된 상태 → JS로는 강제 허용 불가, 설정 안내만 가능
        showBlockedUI();
        toast("권한이 막혀 있어. 아래 방법대로 핸드폰 설정에서 허용해줘.");
      }
    };
  }

  /* ---------- 남은 통화 정리 ---------- */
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
  // 새로 걸기 전에: 예전에 내가 걸었다가 안 끝난 통화가 서버에 남아 있으면 "이미 통화 중이야." 가 뜸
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

  /* ---------- 스타일 (분할 화면 + 떠 있는 통화창) ---------- */
  function injectStyle() {
    if ($("msScreenStyle")) return;
    const st = document.createElement("style");
    st.id = "msScreenStyle";
    st.textContent = [
      /* 통화창: 화면을 덮지 않고 왼쪽 아래에 떠 있음 → 통화 중에도 채팅 가능 */
      "#callModal.modal{inset:auto auto 16px 16px;display:block;padding:0;background:transparent;width:min(320px,calc(100vw - 32px));z-index:45;pointer-events:none}",
      "#callModal .modal-card{pointer-events:auto;width:100%;padding:14px;gap:8px;box-shadow:0 14px 44px #000b}",
      "#callModal h2{font-size:16px;margin:0}",
      /* 화면공유 무대 */
      "#screenStage{display:flex;flex-direction:column;min-height:690px;overflow:hidden;padding:0}",
      "#screenStage .ss-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}",
      "#screenStage .ss-body{position:relative;flex:1;min-height:0;background:#050914;display:grid;place-items:center}",
      "#screenStage video#remoteVideo{width:100%;height:100%;object-fit:contain;background:#000;display:none}",
      "#screenStage #localScreenPreview{position:absolute;right:10px;bottom:10px;width:30%;max-width:240px;border-radius:10px;border:2px solid var(--line);background:#000;display:none;z-index:2}",
      "#screenStage.ss-solo #localScreenPreview{position:static;width:100%;max-width:none;height:100%;border:0;border-radius:0;object-fit:contain}",
      "#screenStage .ss-wait{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted);text-align:center;padding:20px;pointer-events:none}",
      "#screenStage .ss-end{background:linear-gradient(120deg,#e5484d,#c93b64)}",
      /* 전체화면일 때 커서 숨김(산데비스탄) 방지 + 컨트롤 유지 */
      "#screenStage:fullscreen, #screenStage:-webkit-full-screen{cursor:default !important; background:#050914;}",
      "#screenStage:fullscreen .ss-head, #screenStage:-webkit-full-screen .ss-head{display:flex;}",
      "#screenStage:fullscreen .ss-body, #screenStage:-webkit-full-screen .ss-body{flex:1; min-height:0;}",
      /* 분할 */
      "body.ms-split .shell{max-width:1760px}",
      "#appView.ms-split{grid-template-columns:64px 250px minmax(0,1fr) 360px}",
      "#appView.ms-split.ms-wide-chat{grid-template-columns:64px 250px minmax(0,1fr) minmax(0,1fr)}",
      "#appView.ms-split .chathead{flex-wrap:wrap;gap:8px}",
      /* 받는 쪽 알림 */
      "#screenIncoming{position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:70;display:flex;gap:14px;align-items:center;justify-content:space-between;padding:14px 18px;box-shadow:0 14px 44px #000b;width:min(460px,calc(100vw - 24px))}",
      "@media(max-width:850px){",
      "#callModal.modal{inset:8px 8px auto 8px;width:auto}",
      "#appView.ms-split{grid-template-columns:1fr}",
      "#appView.ms-split #screenStage{order:-1;min-height:0;height:38dvh}",
      "#appView.ms-split .chat{height:calc(100dvh - 38dvh - 120px);min-height:240px}",
      "}",
    ].join("\n");
    document.head.appendChild(st);
  }

  /* ---------- 화면 무대 (분할 화면의 화면 쪽) ---------- */
  function ensureStage() {
    let st = $("screenStage");
    if (st) return st;
    const app = $("appView");
    if (!app) return null;
    st = document.createElement("section");
    st.id = "screenStage";
    st.className = "panel hidden";
    st.innerHTML =
      '<div class="ss-head">' +
      '<div><strong id="ssTitle"></strong><div id="ssStatus" class="sub"></div></div>' +
      '<div class="actions">' +
      '<button id="ssShare" class="ghost mini hidden" type="button">🖥️ 내 화면도 공유</button>' +
      '<button id="ssSound" class="ghost mini hidden" type="button">🔊 소리 켜기</button>' +
      '<button id="ssMute" class="ghost mini hidden" type="button">🔊 컴퓨터 소리</button>' +
      '<button id="ssWide" class="ghost mini" type="button" title="채팅 영역 넓히기/줄이기">↔ 비율</button>' +
      '<button id="ssFull" class="ghost mini" type="button">⛶ 전체화면</button>' +
      '<button id="ssEnd" class="mini ss-end" type="button">종료</button>' +
      "</div></div>" +
      '<div class="ss-body" id="ssBody">' +
      '<video id="remoteVideo" autoplay playsinline muted></video>' +
      '<video id="localScreenPreview" autoplay playsinline muted></video>' +
      '<audio id="screenRemoteAudio" autoplay playsinline></audio>' +
      '<div id="ssWait" class="ss-wait"></div>' +
      "</div>";
    app.insertBefore(st, $("chatPanel") || null);

    $("ssEnd").onclick = () => hangupScreen();
    $("ssWide").onclick = () => { const a = $("appView"); if (a) a.classList.toggle("ms-wide-chat"); };
    $("ssFull").onclick = () => {
      // 전체 스테이지(헤더+영상)를 풀스크린 → 컨트롤 유지 + 커서 안 사라지게
      const stage = $("screenStage");
      try {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        } else if (stage) {
          const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
          if (req) req.call(stage);
        }
      } catch (_) {}
    };
    $("ssMute").onclick = toggleAudioSource;
    $("ssShare").onclick = toggleLocalShare;
    $("ssSound").onclick = async () => {
      const a = $("screenRemoteAudio");
      try { if (a) await a.play(); $("ssSound").classList.add("hidden"); } catch (_) { toast("소리 재생을 허용해 줘."); }
    };
    const rv = $("remoteVideo");
    if (rv) rv.ondblclick = () => $("ssFull").click();
    return st;
  }

  function setStatus(t) {
    if ($("ssStatus")) $("ssStatus").textContent = t;
  }

  function showStage(title, status, role) {
    const st = ensureStage();
    if (!st) return;
    $("ssTitle").textContent = title;
    setStatus(status);
    st.classList.remove("hidden");
    if ($("ssWait")) $("ssWait").textContent = "화면을 불러오는 중...";
    updateStageLayout();
    updateShareButton();
    if ($("ssMute")) {
      setAudioSource(activeAudioSource);
      $("ssMute").classList.toggle(
        "hidden",
        !(role === "sender" && getAudioTools().availableSources(audioSources).length)
      );
    }
    if ($("ssSound")) $("ssSound").classList.add("hidden");
    const app = $("appView");
    if (app) app.classList.add("ms-split");
    document.body.classList.add("ms-split");
  }

  function hideStage() {
    const st = $("screenStage");
    if (st) st.classList.add("hidden");
    const app = $("appView");
    if (app) app.classList.remove("ms-split", "ms-wide-chat");
    document.body.classList.remove("ms-split");
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (_) {}
  }

  /* ---------- 1:1 양방향 화면 공유 ---------- */
  function updateStageLayout() {
    const st = $("screenStage");
    if (!st) return;
    const remoteEl = $("remoteVideo");
    const hasRemote = !!(remoteVideoStream && remoteVideoStream.getVideoTracks().some((t) => t.readyState === "live") && remoteEl && remoteEl.style.display !== "none");
    const hasLocal = !!(screenStream && screenStream.getVideoTracks().some((t) => t.readyState === "live"));
    st.classList.toggle("ss-solo", !hasRemote && hasLocal);
    const wait = $("ssWait");
    if (wait) wait.style.display = hasRemote || hasLocal ? "none" : "grid";
  }

  function updateShareButton() {
    const b = $("ssShare");
    if (!b) return;
    b.classList.toggle("hidden", !(screenCallId && screenRole === "callee"));
    b.textContent = localSharing ? "🛑 내 화면 공유 중지" : "🖥️ 내 화면도 공유";
  }

  function applySenderQuality(pc) {
    if (!pc) return;
    for (const sender of pc.getSenders()) {
      const track = sender.track;
      if (!track || track.kind !== "video") continue;
      // 화면 속 글자를 우선하는 힌트. "detail"은 카메라용이라 텍스트가 뭉개지기 쉽다.
      try { track.contentHint = "text"; } catch (_) {}
      try {
        const params = sender.getParameters();
        if (!params.encodings || !params.encodings.length) params.encodings = [{}];
        params.encodings[0].maxBitrate = Math.max(params.encodings[0].maxBitrate || 0, 12000000);
        params.encodings[0].maxFramerate = 30;
        params.degradationPreference = "maintain-resolution";
        sender.setParameters(params).catch(() => {});
      } catch (_) {}
    }
  }

  // 화면 공유는 카메라와 달리 CPU 여유가 중요해서, 네이티브 앱은 하드웨어 H.264를 먼저 쓰고
  // 웹은 화면 텍스트에 유리한 VP9를 먼저 쓴다. 목록을 재정렬만 하므로 지원 안 되는 코덱은 자동 제외된다.
  // H.264는 High→Main→Baseline 순으로 두어 같은 비트레이트에서 더 선명하게 보낸다.
  function preferScreenCodecs(pc, nativeFirst) {
    if (!pc || typeof RTCRtpSender === "undefined" ||
        typeof RTCRtpSender.getCapabilities !== "function" ||
        typeof pc.getTransceivers !== "function") return;
    let codecs;
    try { codecs = RTCRtpSender.getCapabilities("video")?.codecs; } catch (_) { return; }
    if (!Array.isArray(codecs) || !codecs.length) return;
    const h264Profile = (codec) => {
      const m = /profile-level-id=([0-9a-f]{6})/i.exec(String(codec.sdpFmtpLine || ""));
      if (!m) return 3;
      const id = m[1].toLowerCase();
      if (id.startsWith("64")) return 0; // High
      if (id.startsWith("4d")) return 1; // Main
      if (id.startsWith("42")) return 2; // Baseline/Constrained Baseline
      return 3;
    };
    const rank = (codec) => {
      const mime = String(codec.mimeType || "").toLowerCase();
      if (mime === "video/h264") return (nativeFirst ? 10 : 20) + h264Profile(codec);
      if (mime === "video/vp9") return nativeFirst ? 20 : 0;
      if (mime === "video/vp8") return 30;
      return -1;
    };
    // RTX/FEC 같은 보조 코덱은 직접 넣지 않는다(브라우저가 자동으로 붙여 준다).
    const sorted = codecs.filter((c) => rank(c) >= 0).sort((a, b) => rank(a) - rank(b));
    if (!sorted.length) return;
    for (const tr of pc.getTransceivers()) {
      try { if (typeof tr.setCodecPreferences === "function") tr.setCodecPreferences(sorted); } catch (_) {}
    }
  }

  async function postSdp(type, desc) {
    if (!screenCallId || !desc) return;
    await api(`/api/calls/${screenCallId}/sdp`, {
      method: "POST",
      body: JSON.stringify({ type, sdp: { type: desc.type, sdp: desc.sdp } }),
    });
  }

  async function postShareState(sharing) {
    if (!screenCallId || !screenRtc) return;
    try {
      await api(`/api/calls/${screenCallId}/sdp`, {
        method: "POST",
        body: JSON.stringify({ type: "share-state", sharing: !!sharing }),
      });
    } catch (_) {}
  }

  // 상대가 화면 공유를 멈추면 마지막 정지 화면을 계속 보여주지 않고 즉시 안내로 바꾼다.
  function applyRemoteShareState(sharing) {
    const rv = $("remoteVideo");
    if (!rv) return;
    if (!sharing) {
      rv.style.display = "none";
      try { rv.pause(); } catch (_) {}
      if (!localSharing && $("ssWait")) $("ssWait").textContent = "상대가 화면 공유를 중지했어.";
      setStatus(localSharing ? "내 화면 공유 중" : "상대가 화면 공유를 중지했어");
    } else if (remoteVideoStream) {
      rv.srcObject = remoteVideoStream;
      rv.style.display = "block";
      rv.play().catch(() => {});
      setStatus(localSharing ? "서로 화면 공유 중" : "화면 공유 중 · 연결됨");
    }
    updateStageLayout();
  }

  function armNegotiation() {
    if (!screenRtc || negotiationArmed) return;
    const pc = screenRtc;
    negotiationArmed = true;
    pc.onnegotiationneeded = async () => {
      if (!negotiationArmed || pc !== screenRtc || pc.signalingState !== "stable") return;
      try {
        makingOffer = true;
        await pc.setLocalDescription(await pc.createOffer());
        await postSdp("offer", pc.localDescription);
        setStatus("내 화면 연결 중...");
      } catch (e) {
        console.warn("[screen] renegotiation failed", e);
      } finally {
        makingOffer = false;
      }
    };
  }

  async function processSignals(list) {
    if (signalBusy || !screenRtc) return false;
    const pc = screenRtc;
    signalBusy = true;
    let ok = true;
    try {
      for (const signal of list) {
        if (!signal || !signal.id || seenSignals.has(signal.id)) continue;
        if (signal.from === gMe()?.id) { seenSignals.add(signal.id); continue; }
        if (signal.type === "answer") {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(signal.sdp);
            applySenderQuality(pc);
            setStatus(localSharing ? "서로 화면 공유 중" : "화면 공유 중 · 연결됨");
          }
          seenSignals.add(signal.id);
          continue;
        }
        if (signal.type === "share-state") {
          applyRemoteShareState(!!signal.sharing);
          seenSignals.add(signal.id);
          continue;
        }
        if (signal.type !== "offer") { seenSignals.add(signal.id); continue; }
        const alreadyApplied = pc.remoteDescription && pc.remoteDescription.sdp === signal.sdp.sdp;
        if (!alreadyApplied) {
          const collision = makingOffer || pc.signalingState !== "stable";
          // 초대한 쪽(impolite)이 자기 offer를 유지하고, 받은 쪽(polite)이 rollback 후 응답한다.
          if (collision && screenRole === "caller") { seenSignals.add(signal.id); continue; }
          if (collision) {
            try { await pc.setLocalDescription({ type: "rollback" }); } catch (_) {}
          }
          await pc.setRemoteDescription(signal.sdp);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
        }
        await postSdp("answer", pc.localDescription);
        seenSignals.add(signal.id);
        if (pc !== screenRtc) return;
      }
    } catch (e) {
      ok = false;
      console.warn("[screen] sdp signal failed", e);
    } finally {
      signalBusy = false;
    }
    return ok;
  }

  async function startLocalShare() {
    if (!screenRtc || screenRole !== "callee" || localSharing) return;
    if (!outgoingScreenShareAllowed) {
      toast("프로필 설정에서 내 화면 공유를 허용해줘.");
      return;
    }
    const button = $("ssShare");
    if (button) { button.disabled = true; button.textContent = "화면 선택..."; }
    try {
      const { screen, mic } = await captureScreenAndMic();
      screenStream = screen;
      audioStream = mic;
      const tracks = [...screen.getTracks(), ...(mic ? mic.getTracks() : [])];
      for (const track of tracks) {
        let sender = localShareSenders.find((s) => s._msKind === track.kind && !s.track);
        if (sender) {
          try { await sender.replaceTrack(track); } catch (_) { sender = null; }
        }
        if (!sender) {
          sender = screenRtc.addTrack(track, track.kind === "video" ? screen : mic);
          sender._msKind = track.kind;
          localShareSenders.push(sender);
        }
        if (track.kind === "video") track.onended = () => stopLocalShare("화면 공유가 종료됐어.");
      }
      preferScreenCodecs(screenRtc, !!window.Capacitor?.isNativePlatform?.());
      applySenderQuality(screenRtc);
      localSharing = true;
      const local = $("localScreenPreview");
      if (local) { local.srcObject = screen; local.style.display = "block"; }
      updateStageLayout();
      setStatus("내 화면도 공유 중 · 상대 화면 보는 중");
      postShareState(true);
    } catch (e) {
      console.error("[screen] local share", e);
      stopLocalShare();
      toast(isCancel(e) ? "화면 공유가 취소됐어." : "화면 공유 실패: " + friendlyError(e));
    } finally {
      if (button) button.disabled = false;
      updateShareButton();
    }
  }

  function stopLocalShare(message) {
    if (!localSharing) { updateShareButton(); return; }
    localSharing = false;
    for (const sender of localShareSenders) {
      try { sender.replaceTrack(null); } catch (_) {}
    }
    if (screenStream) { screenStream.getTracks().forEach((t) => t.stop()); screenStream = null; }
    if (audioStream) { audioStream.getTracks().forEach((t) => t.stop()); audioStream = null; }
    const local = $("localScreenPreview");
    if (local) { local.srcObject = null; local.style.display = "none"; }
    updateStageLayout();
    updateShareButton();
    setStatus(remoteVideoStream ? "상대 화면 보는 중" : "화면 공유 중");
    postShareState(false);
    if (message) toast(message);
  }

  function toggleLocalShare() {
    if (screenRole !== "callee") return;
    if (localSharing) stopLocalShare("내 화면 공유를 멈췄어.");
    else startLocalShare();
  }

  /* ---------- 받는 쪽 알림 (confirm 대신) ---------- */
  function ensureIncoming() {
    let b = $("screenIncoming");
    if (b) return b;
    b = document.createElement("div");
    b.id = "screenIncoming";
    b.className = "panel hidden";
    b.setAttribute("role", "alertdialog");
    b.innerHTML =
      '<div><strong id="siTitle"></strong><div class="sub">화면을 공유하려고 해.</div></div>' +
      '<div class="actions"><button id="siAccept" type="button">받기</button>' +
      '<button id="siReject" class="ghost" type="button">거절</button></div>';
    document.body.appendChild(b);
    $("siAccept").onclick = () => {
      const c = incoming;
      hideIncoming();
      if (c) acceptIncomingScreen(c);
    };
    $("siReject").onclick = async () => {
      const c = incoming;
      hideIncoming();
      if (!c) return;
      try {
        await api(`/api/calls/${c.id}`, { method: "PATCH", body: JSON.stringify({ status: "rejected" }) });
      } catch (_) {}
    };
    return b;
  }

  function showIncoming(c) {
    const b = ensureIncoming();
    incoming = c;
    const name = gUsers().find((u) => u.id === c.from)?.display_name || "친구";
    $("siTitle").textContent = "🖥️ " + name + " 님";
    b.classList.remove("hidden");
    ringOn();
  }

  function hideIncoming() {
    incoming = null;
    ringOff();
    const b = $("screenIncoming");
    if (b) b.classList.add("hidden");
  }

  /* ---------- UI 버튼 ---------- */
  function updateOutgoingShareControls() {
    const disabled = !outgoingScreenShareAllowed;
    for (const id of ["screenCallBtn", "groupStreamBtn"]) {
      const button = $(id);
      if (!button) continue;
      button.disabled = disabled;
      if (disabled) button.title = "프로필 설정에서 내 화면 공유를 허용해줘.";
    }
  }

  function ensureSharePreferenceControl() {
    const modal = $("profileModal");
    if (!modal || $("allowOutgoingScreenShare")) return;
    const actions = modal.querySelector(".row");
    if (!actions) return;

    const setting = document.createElement("div");
    setting.className = "stack";
    setting.style.margin = "8px 0";
    const label = document.createElement("label");
    label.className = "row sub";
    label.style.cursor = "pointer";
    const checkbox = document.createElement("input");
    checkbox.id = "allowOutgoingScreenShare";
    checkbox.type = "checkbox";
    checkbox.style.width = "auto";
    checkbox.checked = outgoingScreenShareAllowed;
    const text = document.createElement("span");
    text.textContent = "내 화면 공유 허용";
    label.append(checkbox, text);
    const note = document.createElement("small");
    note.className = "sub";
    note.textContent = "끄면 다른 사람 화면은 계속 볼 수 있지만, 내 화면은 공유되지 않아. 이 기기에만 저장돼.";
    setting.append(label, note);
    actions.parentNode.insertBefore(setting, actions);

    checkbox.onchange = () => {
      outgoingScreenShareAllowed = checkbox.checked;
      updateOutgoingShareControls();
      if (!outgoingScreenShareAllowed &&
          (outgoingScreenShareStarting || screenRole === "caller" || groupSessions.length)) {
        hangupScreen("내 화면 공유를 껐어.");
      }
      try {
        localStorage.setItem(SHARE_PREF_KEY, String(outgoingScreenShareAllowed));
      } catch (e) {
        console.error("[screen] could not save screen-share preference", e);
        toast("설정을 이 기기에 저장하지 못했어. 현재 탭에서만 적용돼.");
      }
    };
  }

  function ensureUi() {
    injectStyle();
    ensureStage();
    ensureSharePreferenceControl();

    if (!$("screenCallBtn") && $("callBtn")) {
      const btn = document.createElement("button");
      btn.id = "screenCallBtn";
      btn.className = "ghost mini";
      btn.type = "button";
      btn.textContent = "🖥️ 화면공유";
      btn.title = "화면을 실시간으로 공유해";
      btn.setAttribute("aria-label", "화면 공유 시작");
      $("callBtn").parentNode.insertBefore(btn, $("callBtn").nextSibling);
      // 인자 없이 호출: DM 열려 있으면 바로 시작, 아니면 친구 선택 팝업
      btn.onclick = () => startScreenCall1to1();
    }

    if (!$("groupStreamBtn") && $("callBtn")) {
      const gbtn = document.createElement("button");
      gbtn.id = "groupStreamBtn";
      gbtn.className = "ghost mini hidden";
      gbtn.type = "button";
      gbtn.textContent = "📡 그룹 방송";
      gbtn.title = "그룹 멤버에게 화면 방송 (최대 " + MAX_GROUP + "명)";
      $("callBtn").parentNode.appendChild(gbtn);
      gbtn.onclick = () => startGroupStream();
    }
    updateOutgoingShareControls();

    if (!titleObserved && $("chatTitle")) {
      titleObserved = true;
      const obs = new MutationObserver(() => {
        const gbtn = $("groupStreamBtn");
        if (!gbtn) return;
        const title = ($("chatTitle") && $("chatTitle").textContent) || "";
        const inGroup = title.startsWith("👥");
        const selfChat = title === "나와의 채팅";
        gbtn.classList.toggle("hidden", !inGroup);
        if ($("screenCallBtn")) $("screenCallBtn").classList.toggle("hidden", inGroup || selfChat);
      });
      obs.observe($("chatTitle"), { childList: true, characterData: true, subtree: true });
    }
  }

  /* ---------- 친구 선택 팝업 ---------- */
  function ensurePicker() {
    let m = $("screenPickModal");
    if (m) return m;
    m = document.createElement("div");
    m.id = "screenPickModal";
    m.className = "modal hidden";
    m.innerHTML =
      '<div class="panel modal-card stack" role="dialog" aria-modal="true" aria-labelledby="screenPickTitle">' +
      '<h2 id="screenPickTitle">🖥️ 누구한테 화면 보여줄래?</h2>' +
      '<p class="sub">친구를 누르면 바로 화면 공유가 시작돼.</p>' +
      '<div id="screenPickList" class="stack"></div>' +
      '<button id="screenPickCancel" class="ghost" type="button">취소</button>' +
      "</div>";
    document.body.appendChild(m);
    $("screenPickCancel").onclick = () => closePicker();
    m.addEventListener("click", (e) => { if (e.target === m) closePicker(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !m.classList.contains("hidden")) closePicker();
    });
    return m;
  }

  function closePicker(restoreFocus = true) {
    const m = $("screenPickModal");
    if (m) m.classList.add("hidden");
    if (restoreFocus && lastFocusEl && lastFocusEl.focus) {
      try { lastFocusEl.focus(); } catch (_) {}
    }
    lastFocusEl = null;
  }

  async function loadFriendList() {
    try {
      const d = await api("/api/friends");
      const meId = gMe() && gMe().id;
      const byId = new Map([...gUsers(), ...(d.users || [])].map((u) => [u.id, u]));
      return (d.friendships || [])
        .filter((f) => f.status === "accepted")
        .map((f) => byId.get(f.from === meId ? f.to : f.from))
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  async function openFriendPicker() {
    const m = ensurePicker();
    const box = $("screenPickList");
    lastFocusEl = document.activeElement;
    box.textContent = "친구 불러오는 중...";
    m.classList.remove("hidden");
    const cancel = $("screenPickCancel");
    if (cancel) cancel.focus();

    const friends = await loadFriendList();
    const online = gOnline();
    const isOn = (u) => !!(online && online.has && online.has(u.id));
    friends.sort(
      (a, b) =>
        (isOn(b) ? 1 : 0) - (isOn(a) ? 1 : 0) ||
        String(a.display_name).localeCompare(String(b.display_name), "ko")
    );

    box.textContent = "";
    if (!friends.length) {
      const p = document.createElement("p");
      p.className = "sub";
      p.textContent = "아직 친구가 없어. 사용자 검색해서 친구부터 추가해줘!";
      box.appendChild(p);
      return;
    }
    friends.forEach((u) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ghost";
      b.style.cssText = "width:100%;text-align:left";
      b.textContent = (isOn(u) ? "🟢 " : "⚪ ") + u.display_name + (isOn(u) ? "" : " (오프라인)");
      b.onclick = () => {
        closePicker(false);
        pickAndStart(u);
      };
      box.appendChild(b);
    });
    const first = box.querySelector("button");
    if (first) first.focus();
  }

  function pickAndStart(u) {
    // 채팅창도 그 친구로 열어주기 (기다리지 않고 바로 화면 공유 시작해야 브라우저 제스처가 안 끊김)
    try { if (typeof choose === "function") choose(u); } catch (_) {}
    startScreenCall1to1(u);
  }

  /* ---------- WebRTC ---------- */
  function hasTurnServer(iceServers) {
    return Array.isArray(iceServers) && iceServers.some((server) => {
      const urls = Array.isArray(server && server.urls) ? server.urls : [server && server.urls];
      return urls.some((url) => typeof url === "string" && /^turns?:/i.test(url));
    });
  }

  function hasTurnPortOne(iceServers) {
    return Array.isArray(iceServers) && iceServers.some((server) => {
      const urls = Array.isArray(server && server.urls) ? server.urls : [server && server.urls];
      return urls.some((url) => typeof url === "string" && /^turns?:[^/?]+:1(?:\?|$)/i.test(url));
    });
  }

  function connectionFailureMessage() {
    if (screenTurnConfigError === "METERED_TURN_CREDENTIALS_REQUIRED") {
      return "Metered TURN에는 TURN_USERNAME과 TURN_CREDENTIAL이 필요해. TURN_SECRET만으로는 인증할 수 없어.";
    }
    if (screenTurnPortOne) {
      return "TURN 포트가 1로 설정돼 있어. Metered 주소의 포트 80/443으로 바꿔줘.";
    }
    if (screenTurnIceError && [401, 403, 438, 441].includes(screenTurnIceError.code)) {
      return "TURN 서버가 인증 또는 릴레이 요청을 거부했어 (ICE " + screenTurnIceError.code + "). 배포 설정의 TURN 인증 방식과 계정 정보를 확인해줘.";
    }
    if (screenTurnIceError && screenTurnIceError.code === 701) {
      return "TURN 서버에 연결하지 못했어 (ICE 701). TURN 주소·포트와 UDP/TCP/TLS 방화벽 설정을 확인해줘.";
    }
    if (screenTurnConfigured) {
      return "화면 연결 실패. TURN 주소와 인증정보를 확인해줘.";
    }
    return "화면 연결 실패. 다른 네트워크에서는 TURN 설정이 필요해.";
  }

  async function rtcConfig() {
    // Keep STUN available for direct connections; relay credentials come only from the server.
    let cfg = {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" },
      ],
      iceCandidatePoolSize: 10,
      iceTransportPolicy: "all",
    };
    screenTurnConfigured = false;
    screenTurnPortOne = false;
    screenTurnIceError = null;
    screenTurnConfigError = null;
    try {
      const remote = await api("/api/rtc/config");
      if (remote && Array.isArray(remote.iceServers) && remote.iceServers.length) {
        screenTurnConfigured = hasTurnServer(remote.iceServers);
        screenTurnPortOne = hasTurnPortOne(remote.iceServers);
        cfg = {
          ...cfg,
          ...remote,
          iceServers: [...remote.iceServers, ...cfg.iceServers],
        };
      }
    } catch (e) {
      screenTurnConfigured = false;
      screenTurnPortOne = false;
      if (e && e.message === "METERED_TURN_CREDENTIALS_REQUIRED") {
        screenTurnConfigError = e.message;
      }
    }
    return cfg;
  }

  async function captureNativeScreen(plugin) {
    if (!plugin ||
        typeof plugin.addListener !== "function" ||
        typeof plugin.start !== "function" ||
        typeof plugin.stop !== "function") {
      throw new Error("네이티브 화면 공유 모듈을 찾지 못했어. MySocial 앱을 업데이트해줘.");
    }
    if (typeof document.createElement("canvas").captureStream !== "function") {
      throw new Error("이 네이티브 앱의 브라우저 엔진은 화면 공유 영상을 만들 수 없어.");
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    const stream = canvas.captureStream(30);
    const track = stream.getVideoTracks()[0];
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    let audioContext = null;
    let audioDestination = null;
    let audioAccepting = false;
    let systemAudioAvailable = false;
    let nativeAudioTrack = null;
    let audioSchedule = 0;
    let resolveAudioState;
    const audioState = new Promise((resolve) => { resolveAudioState = resolve; });
    const image = new Image();
    let decoding = false;
    let hasFrame = false;
    let resolveFirstFrame;
    let rejectFirstFrame;
    let cleanedUp = false;
    const firstFrame = new Promise((resolve, reject) => {
      resolveFirstFrame = resolve;
      rejectFirstFrame = reject;
    });
    const cleanup = async () => {
      if (cleanedUp) return;
      cleanedUp = true;
      audioAccepting = false;
      if (nativeAudioTrack && nativeAudioTrack.readyState !== "ended") {
        nativeAudioTrack.stop();
      }
      nativeAudioTrack = null;
      for (const listener of listeners) {
        try { await listener.remove(); } catch (_) {}
      }
      try { await plugin.stop(); } catch (e) { console.warn("[screen] native capture stop failed", e); }
      if (audioContext) {
        try { await audioContext.close(); } catch (_) {}
        audioContext = null;
      }
    };
    const listeners = [];

    if (typeof AudioContextConstructor === "function") {
      try {
        audioContext = new AudioContextConstructor();
        audioDestination = audioContext.createMediaStreamDestination();
        audioSchedule = audioContext.currentTime;
        audioContext.resume().catch((error) =>
          console.warn("[screen] native audio context could not resume", error)
        );
      } catch (_) {
        audioContext = null;
        audioDestination = null;
      }
    }

    const timeout = setTimeout(() => {
      if (!hasFrame) rejectFirstFrame(new Error("화면 공유 승인이 시간 초과됐어. 다시 시도해줘."));
    }, 30000);

    const drawNativeFrame = (source, width, height) => {
      if (!context) {
        if (!hasFrame) rejectFirstFrame(new Error("화면 공유 영상을 초기화하지 못했어."));
        return;
      }
      const w = Number(width) || source.naturalWidth || source.width || 0;
      const h = Number(height) || source.naturalHeight || source.height || 0;
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      if (!hasFrame) {
        hasFrame = true;
        clearTimeout(timeout);
        resolveFirstFrame();
      }
    };

    try {
      listeners.push(await plugin.addListener("frame", (frame) => {
        if (cleanedUp || !frame || typeof frame.data !== "string" || decoding) return;
        decoding = true;
        const mime = frame.mime === "image/webp" ? "image/webp" : "image/jpeg";
        const width = Number(frame.width) || 0;
        const height = Number(frame.height) || 0;
        const failed = () => {
          decoding = false;
          if (!hasFrame) rejectFirstFrame(new Error("네이티브 화면 프레임을 읽지 못했어."));
        };
        // <img dataURL> 디코드는 메인 스레드를 막아 프레임이 뚝뚝 끊긴다.
        // createImageBitmap은 백그라운드 디코드라 같은 회선에서도 fps가 크게 올라간다.
        // fetch(data:)는 CSP connect-src에 막히므로 base64를 직접 Blob으로 만든다.
        const decodeWithImage = () => {
          image.onload = () => {
            decoding = false;
            if (cleanedUp) return;
            drawNativeFrame(image, width || image.naturalWidth, height || image.naturalHeight);
          };
          image.onerror = failed;
          image.src = `data:${mime};base64,${frame.data}`;
        };
        if (typeof createImageBitmap === "function" && typeof Blob === "function") {
          let blob;
          try {
            const binary = atob(frame.data);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            blob = new Blob([bytes], { type: mime });
          } catch (_) {
            failed();
            return;
          }
          createImageBitmap(blob)
            .then((bitmap) => {
              if (cleanedUp) { decoding = false; bitmap.close(); return; }
              try { drawNativeFrame(bitmap, width || bitmap.width, height || bitmap.height); }
              finally { bitmap.close(); decoding = false; }
            })
            .catch(decodeWithImage);
          return;
        }
        image.onload = () => {
          decoding = false;
          if (cleanedUp) return;
          drawNativeFrame(image, width || image.naturalWidth, height || image.naturalHeight);
        };
        image.onerror = failed;
        image.src = `data:${mime};base64,${frame.data}`;
      }));
      listeners.push(await plugin.addListener("ended", () => {
        if (cleanedUp) return;
        if (!hasFrame) rejectFirstFrame(new Error("화면 공유가 시작되기 전에 종료됐어."));
        else if (outgoingScreenShareStarting || screenRole === "caller" || groupSessions.length) {
          hangupScreen("화면 공유가 종료됐어.");
        }
      }));
      listeners.push(await plugin.addListener("captureError", (event) => {
        if (cleanedUp) return;
        const error = new Error(event && event.message || "네이티브 화면 공유를 시작하지 못했어.");
        if (!hasFrame) rejectFirstFrame(error);
        else hangupScreen(error.message);
      }));
      listeners.push(await plugin.addListener("audioState", (event) => {
        const available = !!(event && event.available && audioDestination);
        systemAudioAvailable = available;
        audioAccepting = available;
        if (!available && nativeAudioTrack) {
          nativeAudioTrack.stop();
          nativeAudioTrack = null;
        }
        resolveAudioState(available);
      }));
      listeners.push(await plugin.addListener("audioFrame", (frame) => {
        if (!audioAccepting || !audioContext || !audioDestination ||
            !frame || typeof frame.data !== "string") return;
        try {
          const binary = atob(frame.data);
          const decoded = getAudioTools().decodePcmFrame(frame, binary);
          if (!decoded) return;
          const audioBuffer = audioContext.createBuffer(
            decoded.channelData.length,
            decoded.channelData[0].length,
            decoded.sampleRate
          );
          for (let channel = 0; channel < decoded.channelData.length; channel++) {
            audioBuffer.copyToChannel(decoded.channelData[channel], channel);
          }
          const source = audioContext.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(audioDestination);
          const startAt = Math.max(audioContext.currentTime + 0.02, audioSchedule);
          source.start(startAt);
          audioSchedule = startAt + audioBuffer.duration;
        } catch (error) {
          console.warn("[screen] native system audio frame failed", error);
        }
      }));

      await Promise.race([
        plugin.start().then(() => firstFrame),
        firstFrame,
      ]);
      let audioStateTimer;
      const hasSystemAudio = await Promise.race([
        audioState,
        new Promise((resolve) => { audioStateTimer = setTimeout(() => resolve(false), 1500); }),
      ]);
      clearTimeout(audioStateTimer);
      if (hasSystemAudio && systemAudioAvailable && audioDestination) {
        nativeAudioTrack = audioDestination.stream.getAudioTracks()[0];
        stream.addTrack(nativeAudioTrack);
      } else if (audioContext) {
        try { await audioContext.close(); } catch (_) {}
        audioContext = null;
        audioDestination = null;
      }
      const stop = track.stop.bind(track);
      track.stop = () => {
        void cleanup();
        stop();
      };
      return stream;
    } catch (e) {
      await cleanup();
      track.stop();
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function captureScreenAndMic() {
    const nativePlugin = window.MySocialScreenCaptureBridge?.getPlugin?.();
    let screen;
    if (nativePlugin) {
      screen = await captureNativeScreen(nativePlugin);
    } else {
      if (window.Capacitor?.isNativePlatform?.()) {
        throw new Error("이 앱에 네이티브 화면 공유 기능이 없어. 화면 공유를 지원하는 MySocial 앱을 설치해줘.");
      }
      if (typeof navigator.mediaDevices?.getDisplayMedia !== "function") {
        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
        throw new Error(isMobile
          ? "휴대폰 브라우저/PWA에서는 화면 공유를 지원하지 않아. 화면 공유 기능이 포함된 MySocial APK 앱을 열어줘."
          : "현재 브라우저는 화면 공유를 지원하지 않아. Chrome이나 Edge에서 다시 시도해줘.");
      }
      screen = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
          width: { ideal: 2560, max: 3840 },
          height: { ideal: 1440, max: 2160 },
        },
        audio: true,
        selfBrowserSurface: "exclude",
      });
    }

    let mic = null;
    if (typeof navigator.mediaDevices?.getUserMedia === "function") {
      try {
        mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: false,
        });
      } catch (_) {}
    }

    const audioTools = getAudioTools();
    audioSources = audioTools.collectSources(screen, mic);
    activeAudioSource = audioTools.initialSource(audioSources);
    audioTools.applySource(audioSources, activeAudioSource);

    return { screen, mic };
  }

  function isCancel(e) {
    return !!e && (
      e.name === "NotAllowedError" ||
      e.name === "AbortError" ||
      /화면 공유가 취소됐어/.test(e.message || "")
    );
  }

  function clearRing() {
    if (ringTimer) clearTimeout(ringTimer);
    ringTimer = null;
  }
  function clearDisc() {
    if (discTimer) clearTimeout(discTimer);
    discTimer = null;
  }

  // 상대가 안 받으면 자동 종료
  function armRingTimeout() {
    clearRing();
    ringTimer = setTimeout(() => {
      const noAnswer =
        (screenRole === "caller" && screenRtc && !screenRtc.currentRemoteDescription) ||
        (groupSessions.length && groupSessions.every((s) => !s.rtc.currentRemoteDescription));
      if (noAnswer) hangupScreen("상대가 응답이 없어. 나중에 다시 해봐.");
    }, RING_TIMEOUT_MS);
  }

  function stateText(pc) {
    const st = pc.connectionState;
    if (st === "connected") return screenRole === "callee" ? "🖥️ 화면 시청 중" : "🔴 화면 공유 중 · 연결됨";
    return "연결 상태: " + (st || "대기");
  }

  function wirePeer(pc) {
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const json = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
      if (screenCallId) {
        api(`/api/calls/${screenCallId}/ice`, {
          method: "POST",
          body: JSON.stringify({ candidate: json }),
        }).catch(() => {});
      } else {
        pendingIce.push(json);
      }
    };
    pc._iceRestartTried = false;
    pc.onicecandidateerror = (event) => {
      if (!/^turns?:/i.test(event.url || "")) return;
      const code = Number(event.errorCode);
      if (!Number.isFinite(code)) return;
      const priority = (value) => [401, 403, 438, 441].includes(value) ? 2 : value === 701 ? 1 : 0;
      if (!screenTurnIceError || priority(code) > priority(screenTurnIceError.code)) {
        screenTurnIceError = { code };
      }
      console.warn("[screen] TURN ICE error", {
        code,
        url: String(event.url).split("?")[0],
      });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== screenRtc) return;
      setStatus(stateText(pc));
      clearDisc();
      if (pc.connectionState === "connected") {
        // 협상이 끝난 뒤에야 sender 파라미터가 실제 반영된다(특히 응답자 쪽 재협상).
        applySenderQuality(pc);
      } else if (pc.connectionState === "failed") {
        hangupScreen(connectionFailureMessage());
      } else if (pc.connectionState === "disconnected") {
        discTimer = setTimeout(() => hangupScreen("연결이 끊겼어."), 8000);
      }
    };
    pc.ontrack = async (e) => {
      const t = e.track;
      if (t.kind === "video") {
        const v = $("remoteVideo");
        remoteVideoStream = new MediaStream([t]);
        // 화면 공유는 지연이 곧 품질이라 수신 버퍼를 최소로 요청한다.
        try { e.receiver.jitterBufferTarget = 0; } catch (_) {}
        try { e.receiver.playoutDelayHint = 0; } catch (_) {}
        if (v) {
          v.srcObject = remoteVideoStream;
          v.muted = true;
          v.style.display = "block";
          try { v.jitterBufferTarget = 0; } catch (_) {}
          try { v.playoutDelayHint = 0; } catch (_) {}
          try { await v.play(); } catch (_) {}
        }
        if ($("ssWait")) $("ssWait").style.display = "none";
        updateStageLayout();
        setStatus(localSharing ? "서로 화면 공유 중" : (screenRole === "callee" ? "🖥️ 화면 시청 중" : "화면 공유 중 · 연결됨"));
      } else {
        // Receives whichever audio source the screen-share sender selected.
        if (!remoteAudioStream) remoteAudioStream = new MediaStream();
        remoteAudioStream.addTrack(t);
        const a = $("screenRemoteAudio");
        if (a) {
          a.srcObject = remoteAudioStream;
          try {
            await a.play();
            if ($("ssSound")) $("ssSound").classList.add("hidden");
          } catch (_) {
            if ($("ssSound")) $("ssSound").classList.remove("hidden");
          }
        }
      }
    };
  }

  async function makeScreenPeer() {
    cleanupPeerOnly();
    // 화면 선택창을 먼저 띄움 (사용자 클릭 직후여야 브라우저가 허용함)
    const { screen, mic } = await captureScreenAndMic();
    if (!outgoingScreenShareAllowed) {
      screen.getTracks().forEach((track) => track.stop());
      if (mic) mic.getTracks().forEach((track) => track.stop());
      throw new Error("내 화면 공유가 꺼져 있어.");
    }
    screenStream = screen;
    audioStream = mic;

    const cfg = await rtcConfig();
    screenRtc = new RTCPeerConnection(cfg);
    wirePeer(screenRtc);

    screen.getTracks().forEach((t) => {
      screenRtc.addTrack(t, screen);
      if (t.kind === "video") t.onended = () => hangupScreen("화면 공유가 종료됐어.");
    });
    if (mic) mic.getTracks().forEach((t) => screenRtc.addTrack(t, mic));
    preferScreenCodecs(screenRtc, !!window.Capacitor?.isNativePlatform?.());
    applySenderQuality(screenRtc);

    const local = $("localScreenPreview");
    if (local) {
      local.srcObject = screen;
      local.style.display = "block";
    }
  }

  async function flushIce(callId) {
    if (!callId || !pendingIce.length) return;
    const list = pendingIce.splice(0);
    for (const candidate of list) {
      api(`/api/calls/${callId}/ice`, {
        method: "POST",
        body: JSON.stringify({ candidate }),
      }).catch(() => {});
    }
  }

  /**
   * 1:1 화면 공유 시작.
   * - target 이 넘어오면 그 사람에게
   * - 없으면 지금 열려 있는 DM 상대에게
   * - 둘 다 없으면 에러 대신 친구 선택 팝업을 띄움
   */
  async function startScreenCall1to1(target) {
    if (!canStartOutgoingScreenShare()) return;
    if (busy()) {
      toast("이미 화면 공유 중이야.");
      return;
    }
    if (gVoiceBusy()) {
      toast("음성 통화 중에는 화면 공유를 시작할 수 없어. 통화를 먼저 끊어줘.");
      return;
    }
    const to = target && target.id ? target : gActive();
    if (!to || !to.id) {
      openFriendPicker();
      return;
    }
    starting = true;
    outgoingScreenShareStarting = true;
    const seq = ++startSeq;
    let stage = "화면 선택";
    try {
      await makeScreenPeer();
      if (seq !== startSeq) return;
      showStage(to.display_name + " · 화면 공유", "연결 준비 중...", "sender");

      stage = "연결 준비";
      const offer = await screenRtc.createOffer();
      await screenRtc.setLocalDescription(offer);
      applySenderQuality(screenRtc);

      stage = "상대에게 요청";
      await endLeftover();
      const d = await api("/api/calls", {
        method: "POST",
        body: JSON.stringify({
          to: to.id,
          offer: screenRtc.localDescription,
          mode: "screen",
        }),
      });
      rememberCall(d.call.id);
      if (seq !== startSeq) {
        // 응답 기다리는 사이에 내가 먼저 끊었으면 방금 만든 통화도 정리
        endNow(d.call.id);
        forgetCall(d.call.id);
        return;
      }
      screenCallId = d.call.id;
      screenRole = "caller";
      await flushIce(screenCallId);
      setStatus("상대방 응답 대기 중...");
      startPoll();
      armRingTimeout();
    } catch (e) {
      console.error("[screen]", stage, e);
      const cancelled = isCancel(e) && stage === "화면 선택";
      hangupScreen();
      toast(cancelled ? "화면 공유가 취소됐어." : stage + " 실패: " + friendlyError(e));
    } finally {
      starting = false;
      outgoingScreenShareStarting = false;
    }
  }

  async function startGroupStream() {
    if (!canStartOutgoingScreenShare()) return;
    const g = gActiveGroup();
    if (!g || !g.members) {
      toast("그룹 채팅에서만 단체 방송이 가능해.");
      return;
    }
    if (busy()) {
      toast("이미 화면 공유 중이야.");
      return;
    }
    if (gVoiceBusy()) {
      toast("음성 통화 중에는 방송을 시작할 수 없어. 통화를 먼저 끊어줘.");
      return;
    }
    const meUser = gMe();
    const targets = g.members.filter((id) => id !== meUser?.id).slice(0, MAX_GROUP);
    if (!targets.length) {
      toast("방송할 다른 멤버가 없어.");
      return;
    }
    if (g.members.length - 1 > MAX_GROUP) {
      toast("지금은 최대 " + MAX_GROUP + "명까지 동시 방송 가능해. 앞 " + MAX_GROUP + "명에게만 연결해.");
    }
    starting = true;
    outgoingScreenShareStarting = true;
    const seq = ++startSeq;
    let stage = "화면 선택";
    try {
      const { screen, mic } = await captureScreenAndMic();
      screenStream = screen;
      audioStream = mic;
      if (seq !== startSeq) { hangupScreen(); return; }
      const local = $("localScreenPreview");
      if (local) {
        local.srcObject = screen;
        local.style.display = "block";
      }
      showStage("그룹 화면 방송", targets.length + "명에게 연결 중...", "sender");

      stage = "상대에게 요청";
      await endLeftover();
      const failures = [];
      for (const uid of targets) {
        if (seq !== startSeq) return;
        let pc = null;
        try {
          pc = new RTCPeerConnection(await rtcConfig());
          screen.getTracks().forEach((t) => pc.addTrack(t, screen));
          if (mic) mic.getTracks().forEach((t) => pc.addTrack(t, mic));
          preferScreenCodecs(pc, !!window.Capacitor?.isNativePlatform?.());
          applySenderQuality(pc);
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === "connected") applySenderQuality(pc);
          };
          let callId = null;
          const iceBuf = [];
          pc.onicecandidate = (e) => {
            if (!e.candidate) return;
            const json = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
            if (callId) {
              api(`/api/calls/${callId}/ice`, {
                method: "POST",
                body: JSON.stringify({ candidate: json }),
              }).catch(() => {});
            } else iceBuf.push(json);
          };
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          applySenderQuality(pc);
          const d = await api("/api/calls", {
            method: "POST",
            body: JSON.stringify({ to: uid, offer: pc.localDescription, mode: "screen" }),
          });
          callId = d.call.id;
          rememberCall(callId);
          for (const c of iceBuf) {
            api(`/api/calls/${callId}/ice`, {
              method: "POST",
              body: JSON.stringify({ candidate: c }),
            }).catch(() => {});
          }
          groupSessions.push({ userId: uid, rtc: pc, callId });
        } catch (err) {
          failures.push(err);
          try { if (pc) pc.close(); } catch (_) {}
        }
      }
      if (!groupSessions.length) throw failures[0] || new Error("연결된 멤버가 없어.");
      setStatus(
        "📡 " + groupSessions.length + "명에게 화면 방송 중" +
          (failures.length ? " · " + failures.length + "명은 연결하지 못했어 (지금은 한 번에 1통화만 가능)" : "")
      );
      const vt = screen.getVideoTracks()[0];
      if (vt) vt.onended = () => hangupScreen("방송이 종료됐어.");
      startPoll();
      armRingTimeout();
    } catch (e) {
      console.error("[screen]", stage, e);
      const cancelled = isCancel(e) && stage === "화면 선택";
      hangupScreen();
      toast(cancelled ? "화면 방송이 취소됐어." : stage + " 실패: " + friendlyError(e));
    } finally {
      starting = false;
      outgoingScreenShareStarting = false;
    }
  }

  async function acceptIncomingScreen(call) {
    if (busy()) return;
    starting = true;
    const seq = ++startSeq;
    let stage = "연결 준비";
    try {
      cleanupPeerOnly();
      const name = gUsers().find((u) => u.id === call.from)?.display_name || "친구";
      showStage(name + " · 화면 보기", "연결 중...", "viewer");
      const cfg = await rtcConfig();
      screenRtc = new RTCPeerConnection(cfg);
      wirePeer(screenRtc);
      screenRole = "callee";

      stage = "연결 정보 설정";
      await screenRtc.setRemoteDescription(call.offer);
      preferScreenCodecs(screenRtc, !!window.Capacitor?.isNativePlatform?.());
      const answer = await screenRtc.createAnswer();
      await screenRtc.setLocalDescription(answer);

      stage = "응답 전송";
      await api(`/api/calls/${call.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "accepted", answer: screenRtc.localDescription }),
      });
      if (seq !== startSeq) return;
      screenCallId = call.id;
      await flushIce(screenCallId);
      armNegotiation();
      updateShareButton();
      startPoll();
    } catch (e) {
      console.error("[screen]", stage, e);
      hangupScreen();
      toast(stage + " 실패: " + friendlyError(e));
    } finally {
      starting = false;
    }
  }

  function offerLooksLikeScreen(offer) {
    const sdp = offer && (offer.sdp || offer);
    return typeof sdp === "string" && /m=video/i.test(sdp);
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(syncScreenCall, 1000);
  }
  function stopPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  async function syncScreenCall() {
    for (const sess of groupSessions) {
      try {
        const d = await api(`/api/calls/${sess.callId}`);
        const c = d.call;
        if (c?.answer && sess.rtc && !sess.rtc.currentRemoteDescription) {
          await sess.rtc.setRemoteDescription(c.answer);
          applySenderQuality(sess.rtc);
          clearRing();
        }
        if (c?.toIce?.length) {
          sess.iceSeen = sess.iceSeen || 0;
          while (sess.iceSeen < c.toIce.length) {
            const cand = c.toIce[sess.iceSeen++];
            try { await sess.rtc.addIceCandidate(cand); } catch (_) {}
          }
        }
      } catch (_) {}
    }

    if (!screenCallId || !screenRtc) return;
    try {
      // 이미 처리한 재협상 신호는 다시 내려받지 않는다(신호가 쌓여도 폴링 트래픽이 늘지 않도록).
      const cursor = sdpCursor ? `?sdpAfter=${encodeURIComponent(sdpCursor)}` : "";
      const d = await api(`/api/calls/${screenCallId}${cursor}`);
      const c = d.call;
      if (!c || c.status === "ended" || c.status === "rejected") {
        hangupScreen(c?.status === "rejected" ? "상대가 거절했어." : "통화가 종료됐어.");
        return;
      }
      if (screenRole === "caller" && c.answer && !screenRtc.currentRemoteDescription) {
        await screenRtc.setRemoteDescription(c.answer);
        clearRing();
        armNegotiation();
        applySenderQuality(screenRtc);
        setStatus("연결 중...");
      }
      const remoteBucket = screenRole === "caller" ? c.toIce : c.fromIce;
      if (Array.isArray(remoteBucket)) {
        while (remoteIceSeen < remoteBucket.length) {
          const cand = remoteBucket[remoteIceSeen++];
          try { await screenRtc.addIceCandidate(cand); } catch (_) {}
        }
      }
      if (Array.isArray(c.sdpSignals) && c.sdpSignals.length) {
        if (await processSignals(c.sdpSignals)) {
          sdpCursor = c.sdpSignalLast || c.sdpSignals[c.sdpSignals.length - 1].id;
        }
      }
    } catch (_) {}
  }

  function cleanupPeerOnly() {
    if (screenRtc) {
      try { screenRtc.close(); } catch (_) {}
      screenRtc = null;
    }
    negotiationArmed = false;
    makingOffer = false;
    signalBusy = false;
    seenSignals = new Set();
    sdpCursor = "";
    localSharing = false;
    localShareSenders = [];
  }

  function hangupScreen(msg) {
    startSeq++; // 아직 진행 중이던 시작 요청은 무효
    stopPoll();
    clearRing();
    clearDisc();
    if (screenCallId) {
      const id = screenCallId;
      api(`/api/calls/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
      forgetCall(id);
    }
    for (const sess of groupSessions) {
      try { sess.rtc.close(); } catch (_) {}
      api(`/api/calls/${sess.callId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
      forgetCall(sess.callId);
    }
    groupSessions = [];
    screenCallId = null;
    screenRole = null;
    pendingIce = [];
    remoteIceSeen = 0;
    cleanupPeerOnly();
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      screenStream = null;
    }
    if (audioStream) {
      audioStream.getTracks().forEach((t) => t.stop());
      audioStream = null;
    }
    audioSources = { system: [], microphone: [] };
    activeAudioSource = null;
    remoteVideoStream = null;
    remoteAudioStream = null;
    if ($("remoteVideo")) {
      $("remoteVideo").srcObject = null;
      $("remoteVideo").style.display = "none";
    }
    if ($("screenRemoteAudio")) $("screenRemoteAudio").srcObject = null;
    if ($("localScreenPreview")) {
      $("localScreenPreview").srcObject = null;
      $("localScreenPreview").style.display = "none";
    }
    hideStage();
    if (msg) toast(msg);
  }

  /* ---------- 받는 쪽 ---------- */
  // 같은 신호를 두 군데(내 타이머, 메인 앱 패치)서 봐도 한 번만 알리도록 id 로 중복 방지
  function handleIncomingScreen(c) {
    if (!c || !c.offer || !offerLooksLikeScreen(c.offer)) return;
    if (c.id === window.__ms_seen_screen) return;
    window.__ms_seen_screen = c.id;
    if (busy()) return;
    showIncoming(c);
  }

  // 로그인 전 랜딩에서도 이 스크립트가 로드되므로, 앱 화면이 열려 있을 때만 수신함을 조회한다.
  function signedIn() {
    const view = document.getElementById("appView");
    return !!view && !view.classList.contains("hidden");
  }

  function hookInbox() {
    if (inboxHooked) return;
    inboxHooked = true;
    setInterval(async () => {
      if (!signedIn() || screenCallId || starting || gVoiceBusy()) return;
      try {
        const c = (await api("/api/calls/inbox")).call;
        if (incoming) {
          // 알림이 떠 있는 동안 상대가 취소했으면 같이 닫기
          if (!c || c.id !== incoming.id || c.status !== "ringing") {
            hideIncoming();
            toast("상대가 화면 공유를 취소했어.");
          }
          return;
        }
        handleIncomingScreen(c);
      } catch (_) {}
    }, 2000);
  }

  /**
   * 메인 앱의 checkCallInbox 는 모든 수신 신호를 "음성 통화"로 취급해서
   * 화면공유 신호에도 "음성 통화야. 받을까?" 를 띄웠음.
   * 화면공유 신호면 내가 처리하고 메인 앱 쪽은 건너뛰게 감싼다.
   * (함수 선언은 window 속성이라 덮어쓰면 메인 앱의 setInterval 이 바로 이걸 호출함)
   */
  function patchMainInbox() {
    if (inboxPatched) return true;
    let orig;
    try { orig = checkCallInbox; } catch (_) { return false; }
    if (typeof orig !== "function") return false;
    inboxPatched = true;
    window.checkCallInbox = async function () {
      if (!gVoiceBusy()) {
        try {
          const c = (await api("/api/calls/inbox")).call;
          if (c && c.offer && offerLooksLikeScreen(c.offer)) {
            handleIncomingScreen(c);
            return;
          }
        } catch (_) {}
      }
      return orig.apply(this, arguments);
    };
    return true;
  }

  // 메인 앱 스크립트가 늦게 로드돼도 패치가 꼭 걸리게 될 때까지 재시도
  function ensurePatch() {
    if (patchMainInbox()) return;
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (patchMainInbox() || tries > 120) clearInterval(t);
    }, 500);
  }

  function hookPageHide() {
    if (pagehideHooked) return;
    pagehideHooked = true;
    window.addEventListener("pagehide", () => {
      if (screenCallId) endNow(screenCallId);
      for (const s of groupSessions) endNow(s.callId);
    });
  }

  function boot() {
    loadSharePreference();
    ensureUi();
    hookInbox();
    ensurePatch();
    hookPageHide();
    window.MySocialScreen = {
      startScreenCall1to1,
      startGroupStream,
      openFriendPicker,
      hangupScreen,
      MAX_GROUP,
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  setTimeout(boot, 1500);
  setTimeout(boot, 4000);
  setTimeout(boot, 8000);
})();
