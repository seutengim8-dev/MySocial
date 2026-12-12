const { DocumentValidationError, exportDocument } = require("./document-export");

function createDocumentExportHandler(exportFile = exportDocument) {
  let activeExports = 0;
  return async function documentExportHandler(req, res) {
    if (activeExports >= 2) {
      res.set("Retry-After", "5");
      return res.status(503).json({ error: "자료 생성 요청이 몰리고 있어. 잠시 후 다시 시도해 줘." });
    }
    activeExports++;
    try {
      const { format, content } = req.body || {};
      const result = await exportFile(format, content);
      res.set("Content-Type", result.contentType);
      res.set("Content-Disposition", `attachment; filename="mysocial-document.${result.extension}"`);
      res.set("Cache-Control", "no-store");
      return res.send(result.buffer);
    } catch (error) {
      if (error instanceof DocumentValidationError) return res.status(400).json({ error: error.message });
      console.error("자료 내보내기 실패:", error);
      return res.status(500).json({ error: "자료 파일을 만들지 못했어." });
    } finally {
      activeExports--;
    }
  };
}

module.exports = { createDocumentExportHandler, documentExportHandler: createDocumentExportHandler() };
