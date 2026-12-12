const { Document, HeadingLevel, Packer, Paragraph, TextRun } = require("docx");
const ExcelJS = require("exceljs");
const PptxGenJS = require("pptxgenjs");

const formats = {
  pptx: { contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extension: "pptx" },
  docx: { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extension: "docx" },
  xlsx: { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: "xlsx" },
};

class DocumentValidationError extends Error {}

function validateContent(content) {
  const validText = (text, max) => typeof text === "string" && !!text.trim() &&
    text.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(text) &&
    text.isWellFormed();
  if (!content || typeof content.title !== "string" || !content.title.trim() ||
      !validText(content.title, 200) || !Array.isArray(content.sections) ||
      !content.sections.length || content.sections.length > 30) {
    throw new DocumentValidationError("자료 제목과 내용을 확인해 줘.");
  }
  let totalLength = content.title.length;
  for (const section of content.sections) {
    if (!section || !validText(section.heading, 200) || !Array.isArray(section.paragraphs) ||
        !section.paragraphs.length || section.paragraphs.length > 30 ||
        section.paragraphs.some((text) => !validText(text, 4000))) {
      throw new DocumentValidationError("자료의 각 항목과 내용을 확인해 줘.");
    }
    totalLength += section.heading.length + section.paragraphs.reduce((sum, text) => sum + text.length, 0);
  }
  if (totalLength > 32000) throw new DocumentValidationError("자료 내용이 너무 길어. 내용을 줄여 줘.");
}

function splitText(text, maxLength) {
  const chars = Array.from(text);
  const parts = [];
  for (let i = 0; i < chars.length; i += maxLength) parts.push(chars.slice(i, i + maxLength).join(""));
  return parts;
}

async function exportDocument(format, content) {
  if (typeof format !== "string" || !Object.hasOwn(formats, format))
    throw new DocumentValidationError("지원하지 않는 자료 형식이야.");
  validateContent(content);

  if (format === "docx") {
    const children = [
      new Paragraph({ text: content.title, heading: HeadingLevel.TITLE }),
      ...content.sections.flatMap((section) => [
        new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1 }),
        ...section.paragraphs.map((text) => new Paragraph({ children: [new TextRun(text)] })),
      ]),
    ];
    return { ...formats[format], buffer: await Packer.toBuffer(new Document({ sections: [{ children }] })) };
  }

  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("자료");
    sheet.columns = [
      { header: "항목", key: "heading", width: 30 },
      { header: "내용", key: "text", width: 80 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    for (const section of content.sections) {
      for (const text of section.paragraphs) {
        const row = sheet.addRow({ heading: section.heading, text });
        row.alignment = { vertical: "top", wrapText: true };
      }
    }
    workbook.title = content.title;
    return { ...formats[format], buffer: Buffer.from(await workbook.xlsx.writeBuffer()) };
  }

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = content.title;
  const titleSlide = pptx.addSlide();
  titleSlide.addText(content.title, { x: 0.8, y: 2.5, w: 11.7, h: 2, fontSize: 32, bold: true, breakLine: false, fit: "shrink" });
  for (const section of content.sections) {
    const chunks = section.paragraphs.flatMap((text) => splitText(text, 160));
    for (let i = 0; i < chunks.length; i += 4) {
      const slide = pptx.addSlide();
      slide.addText(section.heading, { x: 0.7, y: 0.4, w: 11.9, h: 0.8, fontSize: 25, bold: true, fit: "shrink" });
      slide.addText(chunks.slice(i, i + 4).map((text) => ({ text, options: { breakLine: true } })), {
        x: 0.8, y: 1.4, w: 11.7, h: 5.3, fontSize: 18, valign: "top", breakLine: false, fit: "shrink",
      });
    }
  }
  return { ...formats[format], buffer: Buffer.from(await pptx.write({ outputType: "nodebuffer" })) };
}

module.exports = { DocumentValidationError, exportDocument };
