(function () {
  "use strict";

  var STORE_KEY = "msNearby.v1";
  var NAME_KEY = "msNearby.name";
  var DEVICE_KEY = "msNearby.device";
  var MAX_MESSAGES = 200;

  var cap = null;
  var plugin = null;
  var initialized = false;
  var running = false;
  var starting = false;
  var peers = {};
  var activeId = null;
  var connectingId = null;
  var listenersBound = false;
  var store = loadStore();

  function ready() {
    return window.Capacitor && typeof window.Capacitor.isPluginAvailable === "function"
      ? window.Capacitor
      : null;
  }

  function init() {
    if (initialized) return true;
    cap = ready();
    if (!cap) return false;
    try {
      if (!cap.isPluginAvailable("MySocialNearby")) return false;
    } catch (_) {
      return false;
    }
    plugin = cap.Plugins.MySocialNearby;
    if (!plugin) return false;
    initialized = true;
    buildUi();
    bindEvents();
    refreshIdentity();
    checkState();
    drainPending();
    return true;
  }

  function deviceId() {
    var id = "";
    try { id = localStorage.getItem(DEVICE_KEY) || ""; } catch (_) {}
    if (!id) {
      id = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem(DEVICE_KEY, id); } catch (_) {}
    }
    return id.replace(/\|/g, "");
  }

  function myName() {
    var name = "";
    try { name = localStorage.getItem(NAME_KEY) || ""; } catch (_) {}
    return name || (store.profile && store.profile.name) || "";
  }

  function refreshIdentity() {
    if (myName()) return;
    fetch("/api/me", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var name = d && d.user && d.user.display_name;
        if (!name) return;
        try { localStorage.setItem(NAME_KEY, name); } catch (_) {}
        store.profile = { name: name };
        saveStore();
        renderIdentity();
      })
      .catch(function () {});
  }

  function loadStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      if (!raw || typeof raw !== "object") return { threads: {} };
      if (!raw.threads || typeof raw.threads !== "object") raw.threads = {};
      return raw;
    } catch (_) {
      return { threads: {} };
    }
  }

  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) {}
  }

  function threadOf(id) {
    if (!store.threads[id]) store.threads[id] = { name: "", messages: [] };
    return store.threads[id];
  }

  function pushMessage(id, message) {
    var thread = threadOf(id);
    for (var i = 0; i < thread.messages.length; i++) {
      if (thread.messages[i].id === message.id) return false;
    }
    thread.messages.push(message);
    if (thread.messages.length > MAX_MESSAGES) {
      thread.messages = thread.messages.slice(thread.messages.length - MAX_MESSAGES);
    }
    saveStore();
    return true;
  }

  function buildUi() {
    if (document.getElementById("nearbyFab")) return;
    var style = document.createElement("style");
    style.textContent = [
      "#nearbyFab{position:fixed;right:16px;bottom:18px;z-index:45;width:54px;height:54px;border-radius:50%;",
      "font-size:22px;display:grid;place-items:center;background:linear-gradient(135deg,#536fe0,#42b9b3);",
      "box-shadow:0 8px 22px #0009;border:1px solid #ffffff22;padding:0}",
      "#nearbyFab .dot{position:absolute;top:6px;right:6px;width:11px;height:11px;border-radius:50%;",
      "background:#ff5d73;border:2px solid #0b1020;display:none}",
      "#nearbyFab.has-unread .dot{display:block}",
      "#nearbyPeers .userrow{cursor:pointer}",
      "#nearbyForm input{flex:1;width:auto;min-width:0}",
      "#nearbySend{flex:none;white-space:nowrap}",
      "#nearbyMessages .bubble{max-width:88%}",
      "#nearbyMessages .bubble.failed{opacity:.75;border:1px solid #ff5d73}",
      "#nearbyState.badge.on{color:#7ff0d0;border-color:#2f6d5f}",
      "#nearbyState.badge.err{color:#ff9db0;border-color:#7d3243}"
    ].join("");
    document.head.appendChild(style);

    var fab = document.createElement("button");
    fab.id = "nearbyFab";
    fab.type = "button";
    fab.title = "근거리 통신 (인터넷 없이)";
    fab.innerHTML = "📡<span class=\"dot\"></span>";
    fab.onclick = openModal;
    document.body.appendChild(fab);

    var modal = document.createElement("div");
    modal.id = "nearbyModal";
    modal.className = "modal hidden";
    modal.innerHTML = [
      "<div class=\"panel modal-card stack\" style=\"width:min(560px,100%)\">",
      "<div class=\"row\" style=\"justify-content:space-between\">",
      "<strong>📡 근거리 통신</strong>",
      "<button id=\"nearbyClose\" type=\"button\" class=\"ghost mini\">닫기</button>",
      "</div>",
      "<p class=\"sub\">인터넷 없이 가까운 기기끼리 메시지를 주고받아. (약 10~30m, 양쪽 모두 MySocial 앱 필요)</p>",
      "<div class=\"row\">",
      "<span id=\"nearbyState\" class=\"badge\">꺼짐</span>",
      "<input id=\"nearbyName\" placeholder=\"내 표시 이름\" maxlength=\"20\" style=\"flex:1\">",
      "<button id=\"nearbyToggle\" type=\"button\">켜기</button>",
      "</div>",
      "<div class=\"section-title\">가까운 기기</div>",
      "<div id=\"nearbyPeers\" class=\"stack\"><p class=\"sub\" id=\"nearbyPeersHint\">근거리 모드를 켜면 주변 기기를 찾아.</p></div>",
      "<div id=\"nearbyChat\" class=\"stack hidden\">",
      "<div class=\"section-title\" id=\"nearbyChatTitle\"></div>",
      "<div id=\"nearbyMessages\" style=\"max-height:260px;overflow:auto;display:flex;flex-direction:column;gap:8px\"></div>",
      "<form id=\"nearbyForm\" class=\"row\">",
      "<input id=\"nearbyInput\" placeholder=\"메시지를 입력...\" maxlength=\"2000\" autocomplete=\"off\">",
      "<button id=\"nearbySend\" type=\"submit\">전송</button>",
      "</form>",
      "<p class=\"sub\" style=\"margin:0\">화면을 닫으면 근거리 모드가 꺼져.</p>",
      "</div>",
      "<p id=\"nearbyMsg\" class=\"sub\" style=\"margin:0\"></p>",
      "</div>"
    ].join("");
    document.body.appendChild(modal);

    var nameInput = document.getElementById("nearbyName");
    nameInput.value = myName();
    nameInput.onchange = function () {
      var value = nameInput.value.trim().slice(0, 20);
      nameInput.value = value;
      try {
        if (value) localStorage.setItem(NAME_KEY, value);
        else localStorage.removeItem(NAME_KEY);
      } catch (_) {}
      if (running) restartWithName();
    };
    document.getElementById("nearbyClose").onclick = closeModal;
    document.getElementById("nearbyToggle").onclick = function () {
      if (running) stopSession();
      else startSession();
    };
    document.getElementById("nearbyForm").onsubmit = function (event) {
      event.preventDefault();
      sendActive();
    };
    document.getElementById("nearbyModal").addEventListener("click", function (event) {
      if (event.target && event.target.id === "nearbyModal") closeModal();
    });
    renderIdentity();
  }

  function renderIdentity() {
    var input = document.getElementById("nearbyName");
    if (input && !input.value && myName()) input.value = myName();
  }

  function bindEvents() {
    if (listenersBound) return;
    listenersBound = true;
    try {
      plugin.addListener("peers", function (data) {
        peers = {};
        ((data && data.peers) || []).forEach(function (peer) {
          peers[peer.id] = { id: peer.id, name: peer.name || "MySocial 사용자", connected: !!peer.connected };
        });
        renderPeers();
      });
      plugin.addListener("state", function (data) {
        running = !!(data && data.running);
        renderState();
      });
      plugin.addListener("connected", function (data) {
        if (!data || !data.id) return;
        if (!peers[data.id]) peers[data.id] = { id: data.id, name: data.name, connected: true };
        peers[data.id].connected = true;
        peers[data.id].name = data.name || peers[data.id].name;
        if (connectingId === data.id) {
          activeId = data.id;
          connectingId = null;
          setMsg("");
        }
        renderPeers();
        if (activeId === data.id) renderChat();
      });
      plugin.addListener("disconnected", function (data) {
        if (!data) return;
        if (peers[data.id]) peers[data.id].connected = false;
        setMsg((data.name || "상대") + "와의 연결이 끊겼어.");
        renderPeers();
      });
      plugin.addListener("error", function (data) {
        connectingId = null;
        setMsg("연결하지 못했어. 상대가 근거리 모드를 켰는지 확인해 줘.");
        renderPeers();
      });
      plugin.addListener("message", handleIncoming);
    } catch (_) {}
  }

  function handleIncoming(data) {
    if (!data || !data.deviceId || !data.text) return;
    var thread = threadOf(data.deviceId);
    if (data.name) thread.name = data.name;
    var added = pushMessage(data.deviceId, {
      id: data.msgId || ("in" + data.at + Math.random().toString(36).slice(2, 6)),
      dir: "in",
      text: String(data.text).slice(0, 2000),
      at: data.at || Date.now(),
      status: "sent"
    });
    if (!added) return;
    if (isModalOpen() && activeId === data.deviceId) {
      renderChat();
    } else {
      var fab = document.getElementById("nearbyFab");
      if (fab) fab.classList.add("has-unread");
      showToast("📡 " + (data.name || "근거리") + ": " + String(data.text).slice(0, 80));
    }
    renderPeers();
  }

  function drainPending() {
    if (!plugin || !plugin.drain) return;
    plugin.drain().then(function (result) {
      var list = (result && result.messages) || [];
      list.forEach(handleIncoming);
    }).catch(function () {});
  }

  function checkState() {
    if (!plugin || !plugin.getState) return;
    plugin.getState().then(function (state) {
      running = !!(state && state.running);
      var list = (state && state.peers) || [];
      peers = {};
      list.forEach(function (peer) {
        peers[peer.id] = { id: peer.id, name: peer.name || "MySocial 사용자", connected: !!peer.connected };
      });
      renderState();
      renderPeers();
    }).catch(function () {});
  }

  function isModalOpen() {
    var modal = document.getElementById("nearbyModal");
    return !!modal && !modal.classList.contains("hidden");
  }

  function openModal() {
    if (!init()) return;
    var modal = document.getElementById("nearbyModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    var fab = document.getElementById("nearbyFab");
    if (fab) fab.classList.remove("has-unread");
    drainPending();
    if (!running) startSession();
    else renderPeers();
  }

  function closeModal() {
    var modal = document.getElementById("nearbyModal");
    if (modal) modal.classList.add("hidden");
    if (running) stopSession();
  }

  function startSession() {
    if (starting || running || !plugin) return;
    var name = myName();
    if (!name) {
      name = document.getElementById("nearbyName").value.trim();
      if (!name) {
        setMsg("내 표시 이름을 먼저 적어 줘.");
        document.getElementById("nearbyName").focus();
        return;
      }
      try { localStorage.setItem(NAME_KEY, name); } catch (_) {}
    }
    starting = true;
    setState("켜는 중...", "");
    setMsg("");
    plugin.start({ name: name, deviceId: deviceId() }).then(function (state) {
      starting = false;
      running = !!(state && state.running);
      renderState();
      renderPeers();
    }).catch(function (error) {
      starting = false;
      running = false;
      setState("오류", "err");
      setMsg((error && error.message) || "근거리 모드를 켜지 못했어.");
    });
  }

  function restartWithName() {
    if (!running) return;
    stopSession();
    setTimeout(startSession, 700);
  }

  function stopSession() {
    if (!plugin) return;
    running = false;
    setState("꺼짐", "");
    plugin.stop().catch(function () {});
  }

  function connectPeer(id) {
    if (!plugin || connectingId) return;
    var peer = peers[id];
    if (!peer) return;
    if (peer.connected) {
      activeId = id;
      renderPeers();
      renderChat();
      return;
    }
    connectingId = id;
    setMsg((peer.name || "상대") + "에 연결하는 중...");
    renderPeers();
    plugin.connect({ id: id }).then(function () {
      setMsg("");
    }).catch(function (error) {
      connectingId = null;
      setMsg((error && error.message) || "연결하지 못했어.");
      renderPeers();
    });
  }

  function sendActive() {
    var input = document.getElementById("nearbyInput");
    if (!input || !activeId) return;
    var text = input.value.trim();
    if (!text) return;
    var peer = peers[activeId];
    if (!peer || !peer.connected) {
      setMsg("먼저 상대와 연결해 줘.");
      return;
    }
    var message = {
      id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      dir: "out",
      text: text.slice(0, 2000),
      at: Date.now(),
      status: "sending"
    };
    pushMessage(activeId, message);
    input.value = "";
    renderChat();
    plugin.send({ id: activeId, text: message.text, msgId: message.id, at: message.at })
      .then(function () {
        message.status = "sent";
        saveStore();
        renderChat();
      })
      .catch(function (error) {
        message.status = "failed";
        saveStore();
        renderChat();
        setMsg((error && error.message) || "전송하지 못했어.");
      });
  }

  function renderState() {
    setState(running ? "검색 중" : "꺼짐", running ? "on" : "");
    var toggle = document.getElementById("nearbyToggle");
    if (toggle) toggle.textContent = running ? "끄기" : "켜기";
  }

  function setState(text, kind) {
    var el = document.getElementById("nearbyState");
    if (!el) return;
    el.textContent = text;
    el.className = "badge" + (kind ? " " + kind : "");
  }

  function setMsg(text) {
    var el = document.getElementById("nearbyMsg");
    if (el) el.textContent = text || "";
  }

  function renderPeers() {
    var box = document.getElementById("nearbyPeers");
    if (!box) return;
    var hint = document.getElementById("nearbyPeersHint");
    var list = Object.keys(peers).map(function (id) { return peers[id]; });
    list.sort(function (a, b) {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });
    box.innerHTML = "";
    if (!list.length) {
      if (hint) box.appendChild(hint);
      if (hint) hint.textContent = running
        ? "주변 기기를 찾는 중... 상대도 근거리 모드를 켜야 보여."
        : "근거리 모드를 켜면 주변 기기를 찾아.";
      return;
    }
    list.forEach(function (peer) {
      var row = document.createElement("div");
      row.className = "userrow" + (activeId === peer.id ? " active" : "");
      var avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.textContent = String(peer.name || "M").slice(0, 1).toUpperCase();
      var meta = document.createElement("div");
      meta.className = "meta";
      var name = document.createElement("strong");
      name.setAttribute("data-no-i18n", "");
      name.textContent = peer.name;
      var preview = document.createElement("span");
      preview.className = "preview";
      if (connectingId === peer.id) preview.textContent = "연결 중...";
      else if (peer.connected) preview.textContent = "연결됨 · 눌러서 대화";
      else preview.textContent = "눌러서 연결";
      meta.appendChild(name);
      meta.appendChild(preview);
      row.appendChild(avatar);
      row.appendChild(meta);
      row.onclick = function () { connectPeer(peer.id); };
      box.appendChild(row);
    });
    renderChat();
  }

  function renderChat() {
    var wrap = document.getElementById("nearbyChat");
    if (!wrap) return;
    var peer = peers[activeId];
    var thread = activeId ? threadOf(activeId) : null;
    if (!peer || !peer.connected || !thread) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    var title = document.getElementById("nearbyChatTitle");
    title.textContent = peer.name + " (근거리)";
    var box = document.getElementById("nearbyMessages");
    box.innerHTML = "";
    if (!thread.messages.length) {
      var empty = document.createElement("p");
      empty.className = "sub";
      empty.style.margin = "0";
      empty.textContent = "첫 메시지를 보내 봐. 인터넷 없이도 전달돼.";
      box.appendChild(empty);
      return;
    }
    thread.messages.forEach(function (message) {
      var bubble = document.createElement("div");
      bubble.className = "bubble" + (message.dir === "out" ? " mine" : "") +
        (message.status === "failed" ? " failed" : "");
      bubble.textContent = message.text;
      var time = document.createElement("time");
      time.textContent = formatTime(message.at) +
        (message.status === "sending" ? " · 전송 중" : message.status === "failed" ? " · 실패" : "");
      bubble.appendChild(time);
      box.appendChild(bubble);
    });
    box.scrollTop = box.scrollHeight;
  }

  function formatTime(at) {
    try {
      return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return "";
    }
  }

  function showToast(text) {
    var el = document.getElementById("toasts");
    if (!el) return;
    el.setAttribute("data-no-i18n", "");
    el.textContent = text;
    el.className = "toast";
    setTimeout(function () {
      if (el.textContent === text) el.className = "";
      el.removeAttribute("data-no-i18n");
    }, 3500);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && initialized) drainPending();
  });

  var tries = 0;
  (function boot() {
    if (init()) return;
    if (++tries > 40) return;
    setTimeout(boot, 250);
  })();
})();
