const { PDFParse } = require("pdf-parse");
async function extractCisFormatting(file) {
  if (!/\.pdf$/i.test(file.originalname))
    return { formatVersion: 1, boldTexts: [] };
  const parser = new PDFParse({ data: file.buffer });
  const spans = [];
  try {
    const pdf = await parser.load();
    if (pdf.numPages > 40) throw Error("Syllabus exceeds 40 pages");
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      await page.getOperatorList();
      const content = await page.getTextContent();
      let current = "";
      const flush = () => {
        const value = current.replace(/\s+/g, " ").trim();
        if (value.length > 2) spans.push(value);
        current = "";
      };
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const font = page.commonObjs.get(item.fontName);
        if (/bold|black|heavy|demi|semibold/i.test(font?.name || ""))
          current += item.str;
        else flush();
        if (item.hasEOL) flush();
      }
      flush();
      page.cleanup();
    }
    return { formatVersion: 1, boldTexts: [...new Set(spans)] };
  } finally {
    await parser.destroy();
  }
}
// Remove only bibliographic chapter locators, retaining technical parentheses.
function stripChapterReferences(text) {
  return String(text)
    .replace(
      /\[[^\]\n]*(?:Text[-\s]*(?:book)?\s*\d*\s*:|Chapters?\s*:)[^\]\n]*\]/gi,
      "",
    )
    .replace(/\(([^()]*)\)/g, (whole, inside) =>
      /\d+\.\d+/.test(inside) &&
      /[,;\-\u2013\u2014]|to/i.test(inside) &&
      /^[\d\s.,;:\-\u2013\u2014]+$/.test(
        inside.replace(/\bto\b/gi, "").replace(/(?<=\d)to(?=\s*\d)/gi, ""),
      )
        ? ""
        : whole,
    )
    .replace(/[ \t]+/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();
}
module.exports = { extractCisFormatting, stripChapterReferences };
