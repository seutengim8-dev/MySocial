(function (root) {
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
    const text = root.document.createElement("span");
    text.className = "preview-failed-text";
    text.textContent = "사진을 불러오지 못했어. ";
    const link = root.document.createElement("a");
    link.href = original;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "원본 열기";
    anchor.appendChild(text);
    anchor.appendChild(link);
  }

  function loadImage(image, original, onFail) {
    if (!image.dataset) image.dataset = {};
    image.addEventListener("error", () => {
      if (!image.dataset.retried) {
        image.dataset.retried = "1";
        const separator = image.src.includes("?") ? "&" : "?";
        image.src = `${image.src}${separator}mysocial_preview_retry=${Date.now()}`;
        return;
      }
      if (!image.dataset.proxied && proxyable(original)) {
        image.dataset.proxied = "1";
        image.src = proxyUrl(original);
        return;
      }
      onFail();
    });
  }

  function openPreview(url, name) {
    const modal = root.document.getElementById("imagePreviewModal");
    const image = root.document.getElementById("imagePreviewImage");
    const title = root.document.getElementById("imagePreviewName");
    if (!modal || !image) return;
    title.textContent = name || "사진 미리보기";
    image.removeAttribute("src");
    if (!image.dataset) image.dataset = {};
    image.dataset.proxied = "";
    image.onerror = () => {
      if (!image.dataset.proxied && proxyable(url)) {
        image.dataset.proxied = "1";
        image.src = proxyUrl(url);
      }
    };
    image.src = url;
    modal.classList.remove("hidden");
  }

  function closePreview() {
    const modal = root.document.getElementById("imagePreviewModal");
    const image = root.document.getElementById("imagePreviewImage");
    if (modal) modal.classList.add("hidden");
    if (image) {
      image.onerror = null;
      image.removeAttribute("src");
    }
  }

  function setup(container) {
    if (!container) return;
    container.querySelectorAll("[data-image-preview]").forEach((anchor) => {
      const image = anchor.querySelector("img");
      const original = anchor.dataset.imagePreview;
      if (image && !image.dataset.msPreviewBound) {
        image.dataset.msPreviewBound = "1";
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("load", () => {
          image.classList.add("is-loaded");
          image.closest(".image-preview-frame")?.classList.add("is-loaded");
        }, { once: true });
        loadImage(image, original, () => showFailure(anchor, original));
      }
      if (!anchor.dataset.msPreviewClick) {
        anchor.dataset.msPreviewClick = "1";
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          openPreview(original, anchor.dataset.imageName || "사진");
        });
      }
    });
  }

  root.addEventListener("DOMContentLoaded", () => {
    root.document.getElementById("imagePreviewClose")?.addEventListener("click", closePreview);
    root.document.getElementById("imagePreviewModal")?.addEventListener("click", (event) => {
      if (event.target === event.currentTarget) closePreview();
    });
  });

  root.MySocialMediaPreview = { setup, openPreview, closePreview };
})(window);
