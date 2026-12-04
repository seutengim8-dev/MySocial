/**
 * MySocial screen share + small group stream (mesh).
 * Works with existing /api/calls signaling (offer/answer/ICE).
 *
 * - 1:1: getDisplayMedia + mic → remote <video>
 * - Group: presenter opens up to MAX_GROUP peer connections (mesh). True Discord SFU is later.
 *
 * v3 changes
 * - 🖥️ 버튼: DM 이 열려 있으면 바로 공유, 아니면 "친구 먼저 선택해 줘" 에러 대신 친구 선택 팝업이 뜸
 * - public-app-FIXED.js 의 let 변수(active, me, users ...)는 window 에 안 붙어서
 *   window.active 가 항상 undefined 였음 → 전역 렉시컬 변수를 직접 읽도록 수정
 * - 화면 선택창(getDisplayMedia)을 네트워크 요청보다 먼저 띄워서 브라우저 제스처 만료 방지
 * - 받는 쪽: 메인 앱 checkCallInbox 가 화면공유 신호를 "음성 통화"로 오인해서 팝업이 두 번 뜨던 문제 방지
 * - 거는 쪽: 45초 동안 응답이 없으면 자동 종료 (상대가 오프라인일 때 무한 대기 방지)
 * - 친구 팝업: 열면 첫 버튼에 포커스, 닫으면 원래 버튼으로 포커스 복귀
 * - boot() 가 여러 번 불려도 타이머/옵저버가 중복 생성되지 않게 가드
 */
(function () {
  const MAX_GROUP = 4;
  const RING_TIMEOUT_MS = 45000;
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
  let groupSessions = [];
  let inboxHooked = false;
  let inboxPatched = false;
  let titleObserved = false;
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

  function ensureUi() {
    const modal = $("callModal");
    if (!modal) return;

    if (!$("remoteVideo")) {
      const video = document.createElement("video");
      video.id = "remoteVideo";
      video.autoplay = true;
      video.playsInline = true;
      video.muted = false;
      video.style.cssText =
        "width:100%;max-height:50vh;background:#111;border-radius:12px;display:none;object-fit:contain";
      const status = $("callStatus");
      if (status && status.parentNode) status.parentNode.insertBefore(video, status.nextSibling);
    }

    if (!$("localScreenPreview")) {
      const local = document.createElement("video");
      local.id = "localScreenPreview";
      local.autoplay = true;
      local.playsInline = true;
      local.muted = true;
      local.style.cssText =
        "width:40%;max-height:20vh;position:absolute;right:12px;bottom:12px;border-radius:8px;display:none;border:2px solid #444";
      const panel = modal.querySelector(".panel") || modal;
      if (getComputedStyle(panel).position === "static") panel.style.position = "relative";
      panel.appendChild(local);
    }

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

    if (!titleObserved && $("chatTitle")) {
      titleObserved = true;
      const obs = new MutationObserver(() => {
        const gbtn = $("groupStreamBtn");
        if (!gbtn) return;
        const title = ($("chatTitle") && $("chatTitle").textContent) || "";
        const inGroup = title.startsWith("👥");
        gbtn.classList.toggle("hidden", !inGroup);
        if ($("screenCallBtn")) $("screenCallBtn").classList.toggle("hidden", inGroup);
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
    $("screenPickCancel").onclick = closePicker;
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
  async function rtcConfig() {
    let cfg = {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
      iceCandidatePoolSize: 4,
    };
    try {
      cfg = { ...cfg, ...(await api("/api/rtc/config")) };
    } catch (_) {}
    return cfg;
  }

  async function captureScreenAndMic() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error("이 브라우저는 화면 공유를 지원하지 않아. Chrome/Edge 권장.");
    }
    const screen = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 30, max: 60 },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: true,
    });
    let mic = null;
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
    } catch (_) {}
    return { screen, mic };
  }

  function isCancel(e) {
    return !!e && (e.name === "NotAllowedError" || e.name === "AbortError");
  }

  function clearRing() {
    if (ringTimer) clearTimeout(ringTimer);
    ringTimer = null;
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
    pc.onconnectionstatechange = () => {
      if ($("callStatus")) {
        $("callStatus").textContent =
          pc.connectionState === "connected"
            ? "🖥️ 화면 공유 연결됨"
            : `연결 상태: ${pc.connectionState || "대기"}`;
      }
    };
    pc.ontrack = async (e) => {
      const stream = e.streams?.[0] || new MediaStream([e.track]);
      if (e.track.kind === "video") {
        const v = $("remoteVideo");
        if (v) {
          v.srcObject = stream;
          v.style.display = "block";
          try { await v.play(); } catch (_) {}
        }
      } else {
        const a = $("remoteAudio");
        if (a) {
          a.srcObject = stream;
          try { await a.play(); } catch (_) {
            if ($("audioEnableBtn")) $("audioEnableBtn").classList.remove("hidden");
          }
        }
      }
    };
  }

  async function makeScreenPeer() {
    cleanupPeerOnly();
    // 화면 선택창을 먼저 띄움 (사용자 클릭 직후여야 브라우저가 허용함)
    const { screen, mic } = await captureScreenAndMic();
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

  function showModal(title, status) {
    if ($("callTitle")) $("callTitle").textContent = title;
    if ($("callStatus")) $("callStatus").textContent = status;
    if ($("callModal")) $("callModal").classList.remove("hidden");
  }

  /**
   * 1:1 화면 공유 시작.
   * - target 이 넘어오면 그 사람에게
   * - 없으면 지금 열려 있는 DM 상대에게
   * - 둘 다 없으면 에러 대신 친구 선택 팝업을 띄움
   */
  async function startScreenCall1to1(target) {
    if (screenCallId || groupSessions.length) {
      toast("이미 화면 공유 중이야.");
      return;
    }
    const to = target && target.id ? target : gActive();
    if (!to || !to.id) {
      openFriendPicker();
      return;
    }
    try {
      await makeScreenPeer();
      const offer = await screenRtc.createOffer();
      await screenRtc.setLocalDescription(offer);
      const d = await api("/api/calls", {
        method: "POST",
        body: JSON.stringify({
          to: to.id,
          offer: screenRtc.localDescription,
          mode: "screen",
        }),
      });
      screenCallId = d.call.id;
      screenRole = "caller";
      await flushIce(screenCallId);
      showModal(to.display_name + " · 화면 공유", "상대방 응답 대기 중...");
      startPoll();
      armRingTimeout();
    } catch (e) {
      hangupScreen();
      toast(isCancel(e) ? "화면 공유가 취소됐어." : e.message || String(e));
    }
  }

  async function startGroupStream() {
    const g = gActiveGroup();
    if (!g || !g.members) {
      toast("그룹 채팅에서만 단체 방송이 가능해.");
      return;
    }
    if (screenCallId || groupSessions.length) {
      toast("이미 화면 공유 중이야.");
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
    try {
      const { screen, mic } = await captureScreenAndMic();
      screenStream = screen;
      audioStream = mic;
      const local = $("localScreenPreview");
      if (local) {
        local.srcObject = screen;
        local.style.display = "block";
      }
      showModal("그룹 화면 방송", targets.length + "명에게 연결 중...");

      for (const uid of targets) {
        const cfg = await rtcConfig();
        const pc = new RTCPeerConnection(cfg);
        screen.getTracks().forEach((t) => pc.addTrack(t, screen));
        if (mic) mic.getTracks().forEach((t) => pc.addTrack(t, mic));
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
        const d = await api("/api/calls", {
          method: "POST",
          body: JSON.stringify({ to: uid, offer: pc.localDescription, mode: "screen" }),
        });
        callId = d.call.id;
        for (const c of iceBuf) {
          api(`/api/calls/${callId}/ice`, {
            method: "POST",
            body: JSON.stringify({ candidate: c }),
          }).catch(() => {});
        }
        groupSessions.push({ userId: uid, rtc: pc, callId });
      }
      if ($("callStatus")) {
        $("callStatus").textContent =
          "📡 " + groupSessions.length + "명에게 화면 방송 중 (메시, 최대 " + MAX_GROUP + "명)";
      }
      const vt = screen.getVideoTracks()[0];
      if (vt) vt.onended = () => hangupScreen("방송이 종료됐어.");
      startPoll();
      armRingTimeout();
    } catch (e) {
      hangupScreen();
      toast(isCancel(e) ? "화면 방송이 취소됐어." : e.message || String(e));
    }
  }

  async function acceptIncomingScreen(call) {
    try {
      cleanupPeerOnly();
      const cfg = await rtcConfig();
      screenRtc = new RTCPeerConnection(cfg);
      wirePeer(screenRtc);
      screenRtc.addTransceiver("video", { direction: "recvonly" });
      screenRtc.addTransceiver("audio", { direction: "recvonly" });
      await screenRtc.setRemoteDescription(call.offer);
      const answer = await screenRtc.createAnswer();
      await screenRtc.setLocalDescription(answer);
      await api(`/api/calls/${call.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "accepted", answer: screenRtc.localDescription }),
      });
      screenCallId = call.id;
      screenRole = "callee";
      await flushIce(screenCallId);
      showModal("화면 공유 시청", "연결 중...");
      startPoll();
    } catch (e) {
      toast(e.message || String(e));
      hangupScreen();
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
          clearRing();
        }
        if (c?.toIce?.length) {
          for (const cand of c.toIce) {
            try { await sess.rtc.addIceCandidate(cand); } catch (_) {}
          }
        }
      } catch (_) {}
    }

    if (!screenCallId || !screenRtc) return;
    try {
      const d = await api(`/api/calls/${screenCallId}`);
      const c = d.call;
      if (!c || c.status === "ended" || c.status === "rejected") {
        hangupScreen(c?.status === "rejected" ? "상대가 거절했어." : "통화가 종료됐어.");
        return;
      }
      if (screenRole === "caller" && c.answer && !screenRtc.currentRemoteDescription) {
        await screenRtc.setRemoteDescription(c.answer);
        clearRing();
      }
      const remoteBucket = screenRole === "caller" ? c.toIce : c.fromIce;
      if (Array.isArray(remoteBucket)) {
        while (remoteIceSeen < remoteBucket.length) {
          const cand = remoteBucket[remoteIceSeen++];
          try { await screenRtc.addIceCandidate(cand); } catch (_) {}
        }
      }
    } catch (_) {}
  }

  function cleanupPeerOnly() {
    if (screenRtc) {
      try { screenRtc.close(); } catch (_) {}
      screenRtc = null;
    }
  }

  function hangupScreen(msg) {
    stopPoll();
    clearRing();
    if (screenCallId) {
      api(`/api/calls/${screenCallId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
    }
    for (const sess of groupSessions) {
      try { sess.rtc.close(); } catch (_) {}
      api(`/api/calls/${sess.callId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ended" }),
      }).catch(() => {});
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
    if ($("remoteVideo")) {
      $("remoteVideo").srcObject = null;
      $("remoteVideo").style.display = "none";
    }
    if ($("localScreenPreview")) {
      $("localScreenPreview").srcObject = null;
      $("localScreenPreview").style.display = "none";
    }
    if ($("callModal")) $("callModal").classList.add("hidden");
    if (msg) toast(msg);
  }

  /* ---------- 받는 쪽 ---------- */
  // 같은 신호를 두 군데(내 타이머, 메인 앱 패치)서 봐도 한 번만 묻도록 id 로 중복 방지
  async function handleIncomingScreen(c) {
    if (!c || !c.offer || !offerLooksLikeScreen(c.offer)) return;
    if (c.id === window.__ms_seen_screen) return;
    window.__ms_seen_screen = c.id;
    if (screenCallId) return;
    const name = gUsers().find((u) => u.id === c.from)?.display_name || "친구";
    try {
      if (confirm(name + " 님이 화면을 공유하려고 해. 받을까?")) {
        await acceptIncomingScreen(c);
      } else {
        await api(`/api/calls/${c.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "rejected" }),
        });
      }
    } catch (_) {}
  }

  function hookInbox() {
    if (inboxHooked) return;
    inboxHooked = true;
    setInterval(async () => {
      if (screenCallId || gVoiceBusy()) return;
      try {
        const d = await api("/api/calls/inbox");
        await handleIncomingScreen(d.call);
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
    if (inboxPatched) return;
    let orig;
    try { orig = checkCallInbox; } catch (_) { return; }
    if (typeof orig !== "function") return;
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
  }

  function hookHangup() {
    const btn = $("hangupBtn");
    if (!btn || btn.__msScreenHook) return;
    btn.__msScreenHook = true;
    btn.addEventListener("click", () => hangupScreen());
  }

  function boot() {
    ensureUi();
    hookHangup();
    hookInbox();
    patchMainInbox();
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
  }
  setTimeout(boot, 1500);
  setTimeout(boot, 4000);
})();
