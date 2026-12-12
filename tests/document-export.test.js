const test = require("node:test");
const assert = require("node:assert/strict");
const JSZip = require("jszip");
const ExcelJS = require("exceljs");
const { exportDocument } = require("../lib/document-export");

const content = {
  title: "회의 자료",
  sections: [{ heading: "핵심 내용", paragraphs: ["첫 번째 내용", "=1+1"] }],
};

test("exports Word content without interpreting text as markup", async () => {
  const { buffer, extension } = await exportDocument("docx", content);
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml").async("string");
  assert.equal(extension, "docx");
  for (const text of ["회의 자료", "핵심 내용", "첫 번째 내용", "=1+1"]) assert.ok(xml.includes(text));
});

test("exports spreadsheet rows as text, not formulas", async () => {
  const { buffer } = await exportDocument("xlsx", content);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet("자료");
  assert.equal(sheet.getCell("A2").value, "핵심 내용");
  assert.equal(sheet.getCell("B2").value, "첫 번째 내용");
  assert.equal(sheet.getCell("B3").value, "=1+1");
});

test("exports presentation text across slides rather than dropping long content", async () => {
  const longText = "가".repeat(900);
  const { buffer } = await exportDocument("pptx", {
    title: "제목",
    sections: [{ heading: "본문", paragraphs: [longText, "마지막 내용"] }],
  });
  const zip = await JSZip.loadAsync(buffer);
  const paths = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort();
  assert.ok(paths.length >= 3);
  const slides = await Promise.all(paths.map((path) => zip.file(path).async("string")));
  const text = slides.join("");
  assert.equal((text.match(/가/g) || []).length, 900);
  assert.ok(text.includes("마지막 내용"));
});

test("rejects unsupported formats and malformed content", async () => {
  await assert.rejects(exportDocument("pdf", content), /지원하지 않는/);
  await assert.rejects(exportDocument("docx", { title: "제목", sections: [] }), /제목과 내용/);
  await assert.rejects(exportDocument("xlsx", { title: "제목", sections: [{ heading: "항목", paragraphs: [null] }] }), /각 항목/);
  await assert.rejects(exportDocument("docx", { title: "제목", sections: [{ heading: "항목", paragraphs: ["\u0000"] }] }), /각 항목/);
  await assert.rejects(exportDocument("pptx", { title: "제목", sections: [{ heading: "항목", paragraphs: Array(9).fill("가".repeat(4000)) }] }), /너무 길어/);
});
