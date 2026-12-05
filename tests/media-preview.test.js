const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "..", "public", "media-preview.js"),
  "utf8"
);

test("media preview opens and closes a full-size image modal", () => {
  let modalHidden = false;
  let imageSrc = "";
  const modal = {
    classList: {
      remove: () => { modalHidden = false; },
      add: () => { modalHidden = true; },
    },
  };
  const image = {
    removeAttribute: () => { imageSrc = ""; },
    set src(value) { imageSrc = value; },
  };
  const title = { textContent: "" };
  const document = {
    getElementById: (id) => id === "imagePreviewModal" ? modal :
      id === "imagePreviewImage" ? image :
      id === "imagePreviewName" ? title : null,
  };
  const window = { document, addEventListener() {} };

  vm.runInNewContext(source, { window });
  window.MySocialMediaPreview.openPreview("https://example.com/photo.jpg", "photo.jpg");

  assert.equal(modalHidden, false);
  assert.equal(imageSrc, "https://example.com/photo.jpg");
  assert.equal(title.textContent, "photo.jpg");

  window.MySocialMediaPreview.closePreview();
  assert.equal(modalHidden, true);
  assert.equal(imageSrc, "");
});
