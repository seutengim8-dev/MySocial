(function (root) {
  function openPreview(url, name) {
    const modal = root.document.getElementById("imagePreviewModal");
    const image = root.document.getElementById("imagePreviewImage");
    const title = root.document.getElementById("imagePreviewName");
    if (!modal || !image) return;
    title.textContent = name || "사진 미리보기";
    image.removeAttribute("src");
    image.src = url;
    modal.classList.remove("hidden");
  }

  function closePreview() {
    const modal = root.document.getElementById("imagePreviewModal");
    const image = root.document.getElementById("imagePreviewImage");
    if (modal) modal.classList.add("hidden");
    if (image) image.removeAttribute("src");
  }

  function setup(container) {
    if (!container) return;
    container.querySelectorAll("[data-image-preview]").forEach((anchor) => {
      const image = anchor.querySelector("img");
      if (image) {
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("load", () => {
          image.classList.add("is-loaded");
          image.closest(".image-preview-frame")?.classList.add("is-loaded");
        }, { once: true });
        image.addEventListener("error", () => {
          if (!image.dataset.retried) {
            image.dataset.retried = "1";
            const separator = image.src.includes("?") ? "&" : "?";
            image.src = `${image.src}${separator}mysocial_preview_retry=${Date.now()}`;
            return;
          }
          anchor.classList.add("preview-failed");
          anchor.querySelector("img")?.remove();
          if (!anchor.querySelector(".preview-failed-text")) {
            const text = root.document.createElement("span");
            text.className = "preview-failed-text";
            text.textContent = "사진을 불러오지 못했어.";
            anchor.appendChild(text);
          }
        });
      }
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        openPreview(anchor.dataset.imagePreview, anchor.dataset.imageName || "사진");
      }, { once: false });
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
