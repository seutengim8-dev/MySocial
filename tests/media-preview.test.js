const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "..", "public", "media-preview.js"),
  "utf8"
);

function createPage({ readyState = "complete" } = {}) {
  const docListeners = {};
  let modalHidden = false;
  const closeListeners = [];
  const close = {
    dataset: {},
    addEventListener: (type, handler) => {
      if (type === "click") closeListeners.push(handler);
    },
  };
  const modal = {
    dataset: {},
    addEventListener() {},
    classList: {
      remove: () => { modalHidden = false; },
      add: () => { modalHidden = true; },
    },
  };
  let imageSrc = "";
  const image = {
    dataset: {},
    alt: "",
    removeAttribute: () => { imageSrc = ""; },
    remove() {},
    set src(value) { imageSrc = value; },
    get src() { return imageSrc; },
  };
  const title = { textContent: "" };
  const document = {
    readyState,
    addEventListener: (type, handler) => { docListeners[type] = handler; },
    getElementById: (id) => id === "imagePreviewModal" ? modal :
      id === "imagePreviewImage" ? image :
      id === "imagePreviewClose" ? close :
      id === "imagePreviewName" ? title : null,
    querySelectorAll: () => [],
    createElement: () => ({
      dataset: {},
      classList: { add() {} },
      appendChild() {},
    }),
  };
  const window = { document, addEventListener() {} };
  vm.runInNewContext(source, { window });
  return {
    window, document, docListeners,
    isModalHidden: () => modalHidden,
    imageSrc: () => imageSrc,
    title,
    clickClose: () => closeListeners[0](),
  };
}

test("media preview opens and closes a full-size image modal", () => {
  const page = createPage();

  page.window.MySocialMediaPreview.openPreview("https://example.com/photo.jpg", "photo.jpg");

  assert.equal(page.isModalHidden(), false);
  assert.equal(page.imageSrc(), "https://example.com/photo.jpg");
  assert.equal(page.title.textContent, "photo.jpg");

  page.window.MySocialMediaPreview.closePreview();
  assert.equal(page.isModalHidden(), true);
  assert.equal(page.imageSrc(), "");
});

test("close button is bound even when the script loads after DOMContentLoaded", () => {
  const page = createPage({ readyState: "complete" });
  page.window.MySocialMediaPreview.openPreview("https://example.com/photo.jpg", "photo.jpg");

  page.clickClose();

  assert.equal(page.isModalHidden(), true);
  assert.equal(page.imageSrc(), "");
});

test("clicking a photo opens the preview through delegated events", () => {
  const page = createPage();
  const classes = new Set();
  const anchor = {
    dataset: { imagePreview: "https://example.com/photo.jpg", imageName: "photo.jpg" },
    classList: { contains: (name) => classes.has(name) },
  };
  let prevented = false;

  page.docListeners.click({
    target: { closest: () => anchor },
    preventDefault: () => { prevented = true; },
  });

  assert.equal(prevented, true);
  assert.equal(page.isModalHidden(), false);
  assert.equal(page.imageSrc(), "https://example.com/photo.jpg");
  assert.equal(page.title.textContent, "photo.jpg");
});

test("failed uploads retry, then switch to the same-origin proxy, then show the original link", () => {
  const page = createPage();
  const classes = new Set();
  const appended = [];
  let currentSrc = "/uploads/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png";
  const image = {
    dataset: {},
    tagName: "IMG",
    get src() { return currentSrc; },
    set src(value) { currentSrc = value; },
    remove() {},
    closest(el) { return el === "[data-image-preview]" ? anchor : null; },
  };
  const anchor = {
    dataset: { imagePreview: "/uploads/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png" },
    classList: {
      contains: (name) => classes.has(name),
      add: (name) => classes.add(name),
    },
    querySelector: (selector) => selector === "img" ? image : null,
    appendChild: (node) => appended.push(node),
  };

  const fire = () => page.docListeners.error({ target: image });
  fire();
  assert.match(currentSrc, /mysocial_preview_retry=/);
  fire();
  assert.ok(currentSrc.startsWith("/media?u="));
  fire();

  assert.ok(classes.has("preview-failed"));
  assert.equal(appended.length, 2);
  assert.equal(appended[1].textContent, "원본 열기");
});
