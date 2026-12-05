/**
 * MySocial 사진 미리보기 v2
 *
 * 고친 것 (휴대폰에서 사진이 안 보이던 문제)
 * 1) "나와의 채팅"은 2.5초마다 화면을 통째로 다시 그려서, 사진이 다 받아지기 전에 <img>가 계속 새로 만들어졌음.
 *    → 받은 사진은 기억해 두고(keep-alive), 다시 그려져도 바로 보여줌.
 * 2) 나와의 채팅에는 미리보기 연결(setup) 자체가 빠져 있었음.
 *    → DOM 변화를 감시(MutationObserver)해서 어느 화면이든 자동으로 연결.
 * 3) 이 파일이 DOMContentLoaded 이후에 로드되면 닫기 버튼/바깥 클릭 연결이 안 되던 문제.
 *    → 이벤트 위임(document)으로 바꿔서 로드 시점과 상관없이 동작.
 * 4) 원본(최대 10MB)을 그대로 썸네일로 쓰던 문제.
 *    → Cloudinary 사진은 작은 썸네일로 먼저 불러오고, 실패하면 원본으로 자동 폴백.
 * 5) 폰의 뒤로가기 버튼으로 미리보기 닫기, ESC로 닫기 지원.
 */
(function (root) {
  "use strict";
  if (root.__msMediaPreviewV2) return;
  root.__msMediaPreviewV2 = true;

  const doc = root.document;
  const THUMB = "w_640,c_limit,q_auto,f_auto";
  const MAX_KEEP = 80;

  const okIndex = new Map(); // 원본 url -> 마지막으로 성공한 소스 번호(0=썸네일, 1=원본)
  const keepAlive = new Map(); // 소스 url -> Image (DOM에서 사라져도 다운로드가 끊기지 않게 붙잡아 둠)

  /* ---------- 스타일 ---------- */
  function injectStyle() {
    if (doc.getElementById("msPreviewStyle")) return;
    const st = doc.createElement("style");
    st.id = "msPreviewStyle";
    st.textContent = [
      ".image-preview-frame{position:relative;cursor:zoom-in;-webkit-tap-highlight-color:transparent;text-decoration:none}",
      ".image-preview-frame .preview-failed-text{display:block;font-size:12px;color:var(--muted,#93a4c2)}",
      ".image-preview-modal img{touch-action:pinch-zoom}",
    ].join("\n");
    (doc.head || doc.documentElement).appendChild(st);
  }

  /* ---------- 주소 ---------- */
  function thumbUrl(url) {
    const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i.exec(url || "");
    return m ? m[1] + THUMB + "/" + m[2] : url;
  }
  function bust(url) {
    return url + (url.indexOf("?") >= 0 ? "&" : "?") + "mysocial_preview_retry=" + Date.now();
  }

  // 사진을 DOM과 따로 미리 받아 둔다. 채팅이 다시 그려져도 이 다운로드는 끊기지 않는다.
  function warm(src, full, index) {
    if (keepAlive.has(src)) return;
    if (keepAlive.size >= MAX_KEEP) keepAlive.delete(keepAlive.keys().next().value);
    const im = new Image();
    im.decoding = "async";
    im.onload = () => okIndex.set(full, index);
    im.src = src;
    keepAlive.set(src, im);
  }

  /* ---------- 썸네일 하나 연결 ---------- */
  function bind(anchor) {
    if (anchor.dataset.msReady) return;
    anchor.dataset.msReady = "1";
    const full = anchor.dataset.imagePreview;
    const img = anchor.querySelector("img");
    if (!full || !img) return;

    const thumb = thumbUrl(full);
    const sources = thumb === full ? [full] : [thumb, full];
    let index = Math.min(okIndex.get(full) || 0, sources.length - 1);
    let retried = false;

    const done = () => {
      img.classList.add("is-loaded");
      anchor.classList.add("is-loaded");
      okIndex.set(full, index);
    };

    img.loading = "eager";
    img.decoding = "async";
    img.addEventListener("load", done);
    img.addEventListener("error", () => {
      if (index < sources.length - 1) {
        index += 1; // 썸네일 변환이 막혀 있으면 원본으로
        img.src = sources[index];
        return;
      }
      if (!retried) {
        retried = true; // 한 번 더 (일시적인 네트워크 오류 대비)
        img.src = bust(sources[index]);
        return;
      }
      anchor.classList.add("preview-failed");
      img.remove();
      if (!anchor.querySelector(".preview-failed-text")) {
        const t = doc.createElement("span");
        t.className = "preview-failed-text";
        t.textContent = "사진을 불러오지 못했어. 눌러서 다시 시도해 봐.";
        anchor.appendChild(t);
      }
    });

    warm(sources[index], full, index);
    if (img.getAttribute("src") !== sources[index]) img.src = sources[index];
    if (img.complete && img.naturalWidth) done();
  }

  function scan(container) {
    const list = (container || doc).querySelectorAll("a[data-image-preview]:not([data-ms-ready])");
    for (const a of list) bind(a);
  }

  /* ---------- 크게 보기 ---------- */
  function parts() {
    return {
      modal: doc.getElementById("imagePreviewModal"),
      image: doc.getElementById("imagePreviewImage"),
      title: doc.getElementById("imagePreviewName"),
    };
  }
  function isOpen() {
    const { modal } = parts();
    return !!modal && !modal.classList.contains("hidden");
  }

  function openPreview(url, name) {
    const { modal, image, title } = parts();
    if (!modal || !image) {
      try { root.open(url, "_blank", "noopener"); } catch (_) {}
      return;
    }
    const label = name || "사진";
    let triedBust = false;
    if (title) title.textContent = label + " · 불러오는 중…";
    image.onload = () => { if (title) title.textContent = label; };
    image.onerror = () => {
      if (!triedBust) {
        triedBust = true;
        image.src = bust(url);
        return;
      }
      if (title) title.textContent = "사진을 불러오지 못했어.";
    };
    image.removeAttribute("src");
    image.src = url;
    const wasOpen = isOpen();
    modal.classList.remove("hidden");
    if (!wasOpen) {
      try { root.history.pushState({ msPreview: 1 }, ""); } catch (_) {} // 폰 뒤로가기로 닫기
    }
  }

  function closePreview(fromPop) {
    const { modal, image } = parts();
    const wasOpen = isOpen();
    if (modal) modal.classList.add("hidden");
    if (image) {
      image.onload = image.onerror = null;
      image.removeAttribute("src");
    }
    if (wasOpen && !fromPop) {
      try { if (root.history.state && root.history.state.msPreview) root.history.back(); } catch (_) {}
    }
  }

  /* ---------- 이벤트 (document 위임: 로드 시점과 상관없이 동작) ---------- */
  doc.addEventListener("click", (event) => {
    const t = event.target;
    if (!t || !t.closest) return;
    if (t.closest("#imagePreviewClose")) {
      event.preventDefault();
      closePreview(false);
      return;
    }
    const modal = doc.getElementById("imagePreviewModal");
    if (modal && t === modal) {
      closePreview(false);
      return;
    }
    const anchor = t.closest("a[data-image-preview]");
    if (anchor) {
      event.preventDefault();
      openPreview(anchor.dataset.imagePreview, anchor.dataset.imageName || "사진");
    }
  }, true);

  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) closePreview(false);
  });
  root.addEventListener("popstate", () => { if (isOpen()) closePreview(true); });

  /* ---------- 새로 그려진 사진 자동 연결 ---------- */
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(() => { queued = false; scan(); });
  }

  function boot() {
    injectStyle();
    scan();
    new MutationObserver(schedule).observe(doc.documentElement, { childList: true, subtree: true });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
  else boot();

  root.MySocialMediaPreview = { setup: scan, openPreview, closePreview };
})(window);
