const { test } = require("node:test");
const assert = require("node:assert/strict");
const Zip = require("pizzip");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");
const { applyWordUnicode, wordText, INDIC_FONT, MATH_FONT } = require("./wordUnicode");
const { buildCisDocx, validateDocx } = require("./cisDocx");
const { buildIaTemplate, KINDS } = require("./iaTemplates");
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const sample = "ಕನ್ನಡ ಶಿಕ್ಷಣ हिन्दी α β Ω 30°C ±5% x² H₂O ∑ ∫ √ ∞ → 𝛼 & < > é e\u0301 🚀";
const parse = (xml) => new DOMParser({ onError: (level, message) => { throw Error(message); } }).parseFromString(xml, "application/xml");
const texts = (node) => Array.from(node.getElementsByTagNameNS(W, "t")).map((t) => t.textContent).join("");
const prop = (node, name) => node.getElementsByTagNameNS(W, name)[0];
const documentFrom = (buffer) => parse(new Zip(buffer).file("word/document.xml").asText());
const subject = { subject_code: "25EC33", subject_name: sample, dept_name: "ವಿದ್ಯುನ್ಮಾನ ವಿಭಾಗ", degree: "B.E.", semester: 3, academic_year: "2026-27", credits: 4, subject_category: "PCC", teaching_hours: "3:0:0:0", scheme_year: 25 };

test("Unicode runs retain exact text, complex-script formatting and native equations", () => {
  const document = parse(`<w:document xmlns:w="${W}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cstheme="minorBidi"/><w:b/><w:i/><w:sz w:val="24"/></w:rPr><w:t/></w:r><m:oMath><m:r><m:t>x²</m:t></m:r></m:oMath><w:r><w:sym w:font="Symbol" w:char="F061"/></w:r></w:p></w:body></w:document>`);
  prop(document, "t").textContent = sample;
  applyWordUnicode(document);
  const reopened = parse(new XMLSerializer().serializeToString(document));
  assert.equal(texts(reopened), sample);
  const runs = Array.from(reopened.getElementsByTagNameNS(W, "r"));
  for (const run of runs.filter((r) => /[\u0900-\u0dff]/u.test(texts(r)))) {
    assert.equal(prop(run, "rFonts").getAttributeNS(W, "hAnsi"), INDIC_FONT);
    assert.equal(prop(run, "rFonts").hasAttributeNS(W, "cstheme"), false);
    assert.ok(prop(run, "bCs"));
    assert.ok(prop(run, "iCs"));
    assert.equal(prop(run, "szCs").getAttributeNS(W, "val"), "24");
  }
  assert.equal(prop(runs.find((r) => texts(r) === "∑"), "rFonts").getAttributeNS(W, "hAnsi"), MATH_FONT);
  assert.equal(prop(runs.find((r) => texts(r).includes("x²")), "rFonts").getAttributeNS(W, "hAnsi"), "Times New Roman");
  assert.equal(reopened.getElementsByTagNameNS("http://schemas.openxmlformats.org/officeDocument/2006/math", "oMath").length, 1);
  assert.equal(prop(reopened, "sym").getAttributeNS(W, "font"), "Symbol");
});

test("Word whitespace uses real tab/line-break elements and keeps joining characters", () => {
  const value = "  ಕ್\u200dಷ\tH₂O\r\nx²  ";
  const doc = parse(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t/></w:r></w:p></w:body></w:document>`);
  prop(doc, "t").textContent = value;
  applyWordUnicode(doc);
  const paragraph = prop(doc, "p");
  let result = "";
  for (const run of Array.from(paragraph.getElementsByTagNameNS(W, "r")))
    for (const content of Array.from(run.childNodes)) {
      if (content.localName === "t") result += content.textContent;
      else if (content.localName === "tab") result += "\t";
      else if (content.localName === "br") result += "\n";
    }
  assert.equal(result, wordText(value));
  assert.equal(prop(doc, "t").getAttribute("xml:space"), "preserve");
  assert.equal(wordText("x² H₂O 🚀\0\ud800"), "x² H₂O 🚀");
});

test("existing fonts for other scripts are preserved", () => {
  const doc = parse(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:rtl/></w:rPr><w:t>العربية עברית</w:t></w:r></w:p></w:body></w:document>`);
  applyWordUnicode(doc);
  assert.equal(texts(doc), "العربية עברית");
  assert.equal(prop(doc, "rFonts").getAttributeNS(W, "cs"), "Arial");
  assert.ok(prop(doc, "rtl"));
});

test("CIS downloads preserve multilingual metadata, syllabus and outcome text in UTF-8", () => {
  const data = { modules: Array.from({ length: 5 }, (_, i) => ({ number: i + 1, details: sample })), outcomes: [sample], textbooks: [sample], references: [sample], experiments: [], urls: [], boldTexts: ["ಕನ್ನಡ ಶಿಕ್ಷಣ"] };
  const buffer = buildCisDocx(subject, data);
  validateDocx(buffer);
  const doc = documentFrom(buffer);
  assert.ok(texts(doc).includes(subject.dept_name));
  assert.ok(texts(doc).includes(sample));
  const runs = Array.from(doc.getElementsByTagNameNS(W, "r"));
  assert.ok(runs.some((run) => texts(run) === "ಕನ್ನಡ" && prop(run, "bCs")));
  for (const run of runs.filter((run) => texts(run))) {
    assert.equal(prop(run, "sz").getAttributeNS(W, "val"), "24");
    assert.equal(prop(run, "szCs").getAttributeNS(W, "val"), "24");
  }
  // XML-sensitive characters and invalid pasted controls cannot break the download.
  assert.doesNotThrow(() => documentFrom(buildCisDocx({ ...subject, subject_name: sample + "\0" }, data)));
});

for (const kind of KINDS) test(`${kind} downloads preserve Unicode subject text without filling questions`, () => {
  for (const ia of ["IA1", "IA2"]) {
    const doc = documentFrom(buildIaTemplate(kind, subject, ia));
    assert.ok(texts(doc).includes(sample));
    const runs = Array.from(doc.getElementsByTagNameNS(W, "r"));
    const kannada = runs.find((run) => texts(run).includes("ಕನ್ನಡ"));
    assert.equal(prop(kannada, "rFonts").getAttributeNS(W, "hAnsi"), INDIC_FONT);
    assert.doesNotMatch(texts(doc), /Define Energy|Energy and Environment|18ME751/);
  }
});
