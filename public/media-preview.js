(function (root) {
  const doc = root.document;
  const UPLOAD_RE = /^\/uploads\/[0-9a-f-]{36}\.(?:jpe?g|png|gif|webp|heic|avif)$/i;
  const CLOUDINARY_RE = /^https?:\/\/(?:[a-z0-9-]+\.)?res\.cloudinary\.com\//i;

  function proxyable(url) {
    return typeof url === "string" && (UPLOAD_RE.test(url) || CLOUDINARY_RE.test(url));
  }

  function proxyUrl(url) {
    return proxyable(url) ? "/media?u=" + encodeURIComponent(url) : url;
  }

  function showFailure(anchor, original) {
    anchor.classList.add("preview-failed");
    anchor.querySelector("img")?.remove();
    if (anchor.querySelector(".preview-failed-text")) return;
    const text = doc.createElement("span");
    text.className = "preview-failed-text";
    text.textContent = "사진을 불러오지 못했어. ";
    const link = doc.createElement("a");
    link.href = original;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "원본 열기";
    anchor.appendChild(text);
    anchor.appendChild(link);
  }

  function handleImageError(image, anchor) {
    if (!image || !anchor || anchor.classList.contains("preview-failed")) return;
    if (!image.dataset) image.dataset = {};
    const original = anchor.dataset.imagePreview;
    if (!image.dataset.msRetried) {
      image.dataset.msRetried = "1";
      const separator = image.src.includes("?") ? "&" : "?";
      image.src = `${image.src}${separator}mysocial_preview_retry=${Date.now()}`;
      return;
    }
    if (!image.dataset.msProxied && proxyable(original)) {
      image.dataset.msProxied = "1";
      image.src = proxyUrl(original);
      return;
    }
    showFailure(anchor, original);
  }

  function watchExisting(container) {
    container.querySelectorAll("[data-image-preview]").forEach((anchor) => {
      const image = anchor.querySelector("img");
      if (!image) return;
      if (image.complete && image.naturalWidth === 0) handleImageError(image, anchor);
    });
  }

  function setup(container) {
    if (!container) return;
    container.querySelectorAll("[data-image-preview]").forEach((anchor) => {
      const image = anchor.querySelector("img");
      if (!image) return;
      if (!image.dataset.msPreviewInit) {
        image.dataset.msPreviewInit = "1";
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("load", () => {
          image.classList.add("is-loaded");
          image.closest(".image-preview-frame")?.classList.add("is-loaded");
        }, { once: true });
      }
      if (image.complete && image.naturalWidth === 0) handleImageError(image, anchor);
    });
  }

  function openPreview(url, name) {
    const modal = doc.getElementById("imagePreviewModal");
    const image = doc.getElementById("imagePreviewImage");
    const title = doc.getElementById("imagePreviewName");
    if (!modal || !image) return;
    if (title) title.textContent = name || "사진 미리보기";
    image.removeAttribute("src");
    if (!image.dataset) image.dataset = {};
    image.dataset.proxied = "";
    image.dataset.msRetried = "";
    image.onerror = () => {
      if (!image.dataset.proxied && proxyable(url)) {
        image.dataset.proxied = "1";
        image.src = proxyUrl(url);
      }
    };
    image.alt = name || "사진 미리보기";
    image.src = url;
    modal.classList.remove("hidden");
  }

  function closePreview() {
    const modal = doc.getElementById("imagePreviewModal");
    const image = doc.getElementById("imagePreviewImage");
    if (modal) modal.classList.add("hidden");
    if (image) {
      image.onerror = null;
      image.removeAttribute("src");
    }
  }

  function bindModalControls() {
    const close = doc.getElementById("imagePreviewClose");
    if (close && !close.dataset.msPreviewClose) {
      close.dataset.msPreviewClose = "1";
      close.addEventListener("click", closePreview);
    }
    const modal = doc.getElementById("imagePreviewModal");
    if (modal && !modal.dataset.msPreviewBackdrop) {
      modal.dataset.msPreviewBackdrop = "1";
      modal.addEventListener("click", (event) => {
        if (event.target === event.currentTarget) closePreview();
      });
    }
  }

  // 위임 방식이라 스크립트가 목록 렌더링보다 늦게 로드돼도 동작한다.
  doc.addEventListener("click", (event) => {
    const anchor = event.target.closest?.("[data-image-preview]");
    if (!anchor || anchor.classList.contains("preview-failed")) return;
    event.preventDefault();
    openPreview(anchor.dataset.imagePreview, anchor.dataset.imageName || "사진");
  }, true);

  doc.addEventListener("error", (event) => {
    const image = event.target;
    if (!image || image.tagName !== "IMG") return;
    handleImageError(image, image.closest?.("[data-image-preview]"));
  }, true);

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", () => {
      bindModalControls();
      watchExisting(doc);
    });
  } else {
    bindModalControls();
    watchExisting(doc);
  }

  root.MySocialMediaPreview = { setup, openPreview, closePreview };
})(window);
