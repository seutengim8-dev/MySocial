(function () {
  "use strict";
  const element = (id) => document.getElementById(id);
  const view = element("documentsView");
  const form = element("documentForm");
  const status = element("documentStatus");
  const submit = element("documentDownload");

  element("railDocuments").addEventListener("click", () => {
    element("sidePanel").classList.add("hidden");
    element("chatPanel").classList.add("hidden");
    element("reelsView").classList.add("hidden");
    view.classList.remove("hidden");
  });
  for (const id of ["railChat", "railReels"]) {
    element(id).addEventListener("click", () => view.classList.add("hidden"));
  }

  if (!globalThis.MySocialDocumentSummary) {
    element("documentSummarize").disabled = true;
    status.textContent = "간단 요약을 불러오지 못했어.";
  }
  element("documentText").addEventListener("input", () => {
    element("documentSummary").value = "";
    element("documentUseSummary").disabled = true;
  });
  element("documentSummarize").addEventListener("click", () => {
    try {
      element("documentSummary").value = globalThis.MySocialDocumentSummary.summarize(element("documentText").value);
      element("documentUseSummary").disabled = false;
      status.textContent = "";
    } catch (error) {
      element("documentSummary").value = "";
      element("documentUseSummary").disabled = true;
      status.textContent = error.message;
    }
  });
  element("documentUseSummary").addEventListener("click", () => {
    element("documentText").value = element("documentSummary").value;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const format = element("documentFormat").value;
    const paragraphs = element("documentText").value.split(/\r?\n/).map((text) => text.trim()).filter(Boolean);
    if (!paragraphs.length || paragraphs.length > 30 || paragraphs.some((text) => text.length > 4000)) {
      status.textContent = "내용은 30문단 이하로, 한 문단은 4,000자 이하로 적어 줘.";
      return;
    }
    const content = {
      title: element("documentTitle").value.trim(),
      sections: [{ heading: element("documentHeading").value.trim(), paragraphs }],
    };
    submit.disabled = true;
    status.textContent = "파일을 만드는 중이야...";
    try {
      const response = await fetch("/api/documents/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, content }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "파일을 만들지 못했어.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `mysocial-document.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = "파일 다운로드를 시작했어.";
    } catch (error) {
      console.error("자료 다운로드 실패:", error);
      status.textContent = error.message || "파일을 만들지 못했어.";
    } finally {
      submit.disabled = false;
    }
  });
})();
