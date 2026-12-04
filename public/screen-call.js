/**
 * MySocial screen share + small group stream (mesh).
 * Works with existing /api/calls signaling (offer/answer/ICE).
 *
 * - 1:1: getDisplayMedia + mic → remote <video>
 * - Group: presenter opens up to MAX_GROUP peer connections (mesh). True Discord SFU is later.
 */
(function () {
  const MAX_GROUP = 4;
  const $ = (id) => document.getElementById(id);

  let screenRtc = null;
  let screenStream = null;
  let audioStream = null;
  let screenCallId = null;
  let screenRole = null;
  let pendingIce = [];
  let remoteIceSeen = 0;
  let pollTimer = null;
  let groupSessions = [];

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
      btn.className = "ghost";
      btn.type = "button";
      btn.textContent = "🖥️ 화면공유";
      btn.title = "화면을 실시간으로 공유해";
      $("callBtn").parentNode.insertBefore(btn, $("callBtn").nextSibling);
      btn.onclick = () => startScreenCall1to1();
    }

    if (!$("groupStreamBtn") && $("callBtn")) {
      const gbtn = document.createElement("button");
      gbtn.id = "groupStreamBtn";
      gbtn.className = "ghost hidden";
      gbtn.type = "button";
      gbtn.textContent = "📡 그룹 방송";
      gbtn.title = "그룹 멤버에게 화면 방송 (최대 " + MAX_GROUP + "명)";
      $("callBtn").parentNode.appendChild(gbtn);
      gbtn.onclick = () => startGroupStream();
    }

    const obs = new MutationObserver(() => {
      const gbtn = $("groupStreamBtn");
      if (!gbtn) return;
      const title = ($("chatTitle") && $("chatTitle").textContent) || "";
      const inGroup = title.startsWith("👥");
      gbtn.classList.toggle("hidden", !inGroup);
      if ($("screenCallBtn")) $("screenCallBtn").classList.toggle("hidden", inGroup);
    });
    if ($("chatTitle")) obs.observe($("chatTitle"), { childList: true, characterData: true, subtree: true });
  }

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
    const cfg = await rtcConfig();
    screenRtc = new RTCPeerConnection(cfg);
    wirePeer(screenRtc);

    const { screen, mic } = await captureScreenAndMic();
    screenStream = screen;
    audioStream = mic;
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

  async function startScreenCall1to1() {
    const active = window.active;
    if (!active || !active.id) {
      toast("화면 공유할 친구를 먼저 선택해 줘.");
      return;
    }
    try {
      await makeScreenPeer();
      const offer = await screenRtc.createOffer();
      await screenRtc.setLocalDescription(offer);
      const d = await api("/api/calls", {
        method: "POST",
        body: JSON.stringify({
          to: active.id,
          offer: screenRtc.localDescription,
          mode: "screen",
        }),
      });
      screenCallId = d.call.id;
      screenRole = "caller";
      await flushIce(screenCallId);
      showModal(active.display_name + " · 화면 공유", "상대방 응답 대기 중...");
      startPoll();
    } catch (e) {
      toast(e.message || String(e));
      hangupScreen();
    }
  }

  async function startGroupStream() {
    const g = window.activeGroup;
    if (!g || !g.members) {
      toast("그룹 채팅에서만 단체 방송이 가능해.");
      return;
    }
    const me = window.me;
    const targets = g.members.filter((id) => id !== me?.id).slice(0, MAX_GROUP);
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
    } catch (e) {
      toast(e.message || String(e));
      hangupScreen();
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

  function hookInbox() {
    setInterval(async () => {
      if (screenCallId || (window.callId && window.rtc)) return;
      try {
        const d = await api("/api/calls/inbox");
        const c = d.call;
        if (!c || !c.offer) return;
        if (c.id === window.__ms_seen_screen) return;
        if (!offerLooksLikeScreen(c.offer)) return;
        window.__ms_seen_screen = c.id;
        const name = (window.users || []).find((u) => u.id === c.from)?.display_name || "친구";
        if (confirm(name + " 님이 화면을 공유하려고 해. 받을까?")) {
          await acceptIncomingScreen(c);
        } else {
          await api(`/api/calls/${c.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: "rejected" }),
          });
        }
      } catch (_) {}
    }, 2000);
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
    window.MySocialScreen = {
      startScreenCall1to1,
      startGroupStream,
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
})();
