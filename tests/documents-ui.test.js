const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const summary = require("../public/document-summary");

const script = fs.readFileSync(path.join(__dirname, "..", "public", "documents.js"), "utf8");

function setup(response) {
  const ids = [
    "documentsView", "documentForm", "documentStatus", "documentDownload", "railDocuments",
    "sidePanel", "chatPanel", "reelsView", "railChat", "railReels", "documentFormat",
    "documentTitle", "documentHeading", "documentText", "documentSummarize", "documentSummary",
    "documentUseSummary",
  ];
  const elements = Object.fromEntries(ids.map((id) => {
    const classes = new Set();
    return [id, {
      value: "", textContent: "", disabled: false, listeners: {},
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
      addEventListener(type, handler) { this.listeners[type] = handler; },
    }];
  }));
  Object.assign(elements.documentFormat, { value: "pptx" });
  Object.assign(elements.documentTitle, { value: "회의" });
  Object.assign(elements.documentHeading, { value: "요점" });
  Object.assign(elements.documentText, { value: "첫째\n둘째" });
  const result = { elements };
  const document = {
    getElementById: (id) => elements[id],
    createElement: () => ({ click() { result.download = this.download; }, remove() {} }),
    body: { appendChild() {} },
  };
  vm.runInNewContext(script, {
    document,
    MySocialDocumentSummary: summary,
    fetch: async (url, options) => { result.request = { url, options }; return response; },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: (url) => { result.revoked = url; } },
    setTimeout: (callback) => callback(),
    console: { error() {} },
  });
  return result;
}

test("manual document view keeps reels available and exports entered content", async () => {
  const state = setup({ ok: true, blob: async () => ({}) });
  state.elements.railDocuments.listeners.click();
  assert.equal(state.elements.reelsView.classList.contains("hidden"), true);
  assert.equal(state.elements.documentsView.classList.contains("hidden"), false);
  await state.elements.documentForm.listeners.submit({ preventDefault() {} });
  assert.equal(state.request.url, "/api/documents/export");
  assert.deepEqual(JSON.parse(state.request.options.body), {
    format: "pptx",
    content: { title: "회의", sections: [{ heading: "요점", paragraphs: ["첫째", "둘째"] }] },
  });
  assert.equal(state.download, "mysocial-document.pptx");
  assert.equal(state.revoked, "blob:test");
  assert.equal(state.elements.documentDownload.disabled, false);
  state.elements.railReels.listeners.click();
  assert.equal(state.elements.documentsView.classList.contains("hidden"), true);
});

test("summary is local, opt-in and invalidated when the source changes", () => {
  const state = setup({});
  state.elements.documentText.value = "프로젝트 회의가 시작됩니다. 프로젝트 목표를 정합니다. 내일 다시 만납니다.";
  state.elements.documentSummarize.listeners.click();
  assert.ok(state.elements.documentSummary.value.includes("프로젝트"));
  assert.equal(state.request, undefined);
  assert.equal(state.elements.documentUseSummary.disabled, false);
  state.elements.documentUseSummary.listeners.click();
  assert.equal(state.elements.documentText.value, state.elements.documentSummary.value);
  state.elements.documentText.listeners.input();
  assert.equal(state.elements.documentUseSummary.disabled, true);
  assert.equal(state.elements.documentSummary.value, "");
});

test("invalid content and server errors are shown without claiming success", async () => {
  const state = setup({ ok: false, json: async () => ({ error: "로그인이 필요해." }) });
  state.elements.documentText.value = "가".repeat(4001);
  await state.elements.documentForm.listeners.submit({ preventDefault() {} });
  assert.equal(state.request, undefined);
  assert.match(state.elements.documentStatus.textContent, /4,000자/);
  state.elements.documentText.value = "내용";
  await state.elements.documentForm.listeners.submit({ preventDefault() {} });
  assert.equal(state.elements.documentStatus.textContent, "로그인이 필요해.");
  assert.equal(state.elements.documentDownload.disabled, false);
});
