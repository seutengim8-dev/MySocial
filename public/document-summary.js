(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MySocialDocumentSummary = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";
  const stopWords = new Set(["그리고", "그러나", "하지만", "그래서", "또한", "the", "and", "for", "that", "with"]);

  function summarize(input) {
    if (typeof input !== "string" || !input.trim()) throw new Error("요약할 내용을 입력해 줘.");
    const sentences = (input.match(/[^.!?。！？\r\n]+(?:[.!?。！？]+|(?=\r?\n|$))/gu) || [])
      .map((text) => text.trim())
      .filter(Boolean);
    if (!sentences.length) throw new Error("요약할 내용을 입력해 줘.");
    const words = sentences.map((sentence) => (sentence.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter((word) => word.length > 1 && !stopWords.has(word)));
    const counts = new Map();
    for (const sentence of words) {
      for (const word of new Set(sentence)) counts.set(word, (counts.get(word) || 0) + 1);
    }
    const keep = Math.min(5, Math.max(1, Math.ceil(sentences.length * 0.4)));
    return sentences
      .map((text, index) => {
        const terms = [...new Set(words[index])];
        const score = terms.reduce((sum, word) => sum + counts.get(word), 0) / Math.max(1, Math.sqrt(terms.length));
        return { text, index, score };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, keep)
      .sort((a, b) => a.index - b.index)
      .map((item) => item.text)
      .join("\n");
  }

  return { summarize };
});
