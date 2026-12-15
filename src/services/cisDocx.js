const fs = require("node:fs");
const path = require("node:path");
const Zip = require("pizzip");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const { stripChapterReferences } = require("./cisFormatting");
const { applyWordUnicode, wordText } = require("./wordUnicode");
const direct = (node, name) =>
  Array.from(node.childNodes).filter((n) => n.localName === name);
function validateDocx(buffer) {
  if (
    !Buffer.isBuffer(buffer) ||
    !buffer.length ||
    buffer.length > 5 * 1024 * 1024
  )
    throw Object.assign(Error("Upload a DOCX document up to 5 MB."), {
      status: 400,
    });
  let zip;
  try {
    zip = new Zip(buffer);
  } catch {
    throw Object.assign(
      Error("The uploaded file is not a valid DOCX document."),
      { status: 400 },
    );
  }
  const files = Object.values(zip.files);
  if (
    files.length > 1500 ||
    files.reduce((n, f) => n + (f._data?.uncompressedSize || 0), 0) >
      30 * 1024 * 1024 ||
    files.some((f) => /vbaProject|embeddings\//i.test(f.name)) ||
    !zip.file("[Content_Types].xml") ||
    !zip.file("word/document.xml")
  )
    throw Object.assign(
      Error("Upload a standard, macro-free Word DOCX file."),
      { status: 400 },
    );
  try {
    const types = zip.file("[Content_Types].xml").asText();
    const xml = zip.file("word/document.xml").asText();
    if (
      !types.includes(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
      ) ||
      /macroEnabled|<!DOCTYPE|<!ENTITY/i.test(types + xml)
    )
      throw Error("Unsupported document");
    const parsed = new DOMParser({
      onError: () => {
        throw Error("Invalid XML");
      },
    }).parseFromString(xml, "application/xml");
    if (
      parsed.documentElement.localName !== "document" ||
      parsed.documentElement.namespaceURI !== W ||
      !parsed.getElementsByTagNameNS(W, "body").length
    )
      throw Error("Missing document body");
  } catch {
    throw Object.assign(
      Error("The uploaded file is not a valid macro-free Word document."),
      { status: 400 },
    );
  }
  return zip;
}
function buildCisDocx(subject, data) {
  const zip = new Zip(
    fs.readFileSync(path.join(__dirname, "../assets/cis-template.docx")),
  );
  // The reference watermark contains its example subject code.
  const escapedCode = wordText(subject.subject_code).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );
  for (const name of Object.keys(zip.files).filter((name) =>
    /^word\/header\d+\.xml$/.test(name),
  ))
    zip.file(
      name,
      zip
        .file(name)
        .asText()
        .replaceAll("AJIET-1BCHES102", "AJIET-" + escapedCode),
    );
  const doc = new DOMParser().parseFromString(
    zip.file("word/document.xml").asText(),
    "application/xml",
  );
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  const tables = direct(body, "tbl");
  function cell(tc, value, bold = false) {
    for (const n of Array.from(tc.childNodes))
      if (n.localName !== "tcPr") tc.removeChild(n);
    for (const line of wordText(value).split("\n")) {
      const p = doc.createElementNS(W, "w:p"),
        r = doc.createElementNS(W, "w:r"),
        pr = doc.createElementNS(W, "w:rPr");
      const font = doc.createElementNS(W, "w:rFonts");
      font.setAttributeNS(W, "w:ascii", "Times New Roman");
      font.setAttributeNS(W, "w:hAnsi", "Times New Roman");
      pr.appendChild(font);
      const size = doc.createElementNS(W, "w:sz");
      size.setAttributeNS(W, "w:val", "24");
      pr.appendChild(size);
      if (bold) {
        pr.appendChild(doc.createElementNS(W, "w:b"));
        // Word uses paragraph-mark formatting when typing into an empty cell.
        const paragraphProperties = doc.createElementNS(W, "w:pPr");
        paragraphProperties.appendChild(pr.cloneNode(true));
        p.appendChild(paragraphProperties);
      }
      r.appendChild(pr);
      const t = doc.createElementNS(W, "w:t");
      t.textContent = line;
      r.appendChild(t);
      p.appendChild(r);
      tc.appendChild(p);
    }
  }
  const fill = (row, values) =>
    direct(row, "tc").forEach((tc, i) => cell(tc, values[i] ?? ""));
  function replaceRows(table, keep, values) {
    const rows = direct(table, "tr");
    const prototype =
      rows[keep]?.cloneNode(true) || rows.at(-1).cloneNode(true);
    rows.slice(keep).forEach((r) => table.removeChild(r));
    for (const valuesRow of values) {
      const r = prototype.cloneNode(true);
      fill(r, valuesRow);
      table.appendChild(r);
    }
  }
  const sem =
    [
      "",
      "First",
      "Second",
      "Third",
      "Fourth",
      "Fifth",
      "Sixth",
      "Seventh",
      "Eighth",
    ][Number(subject.semester)] || subject.semester;
  const fields = [
    subject.dept_name,
    subject.degree,
    subject.subject_name,
    subject.subject_code,
    sem,
    subject.subject_category,
    subject.scheme_year
      ? "VTU 20" + String(subject.scheme_year).slice(-2) + " CBCS Scheme"
      : "",
    subject.credits,
    /^\d+:\d+:\d+:\d+$/.test(String(subject.teaching_hours))
      ? "(L:T:P:S) - " + subject.teaching_hours
      : data.teachingPattern
        ? "(L:T:P:S) - " + data.teachingPattern
        : "",
    "",
    "",
    "",
  ];
  direct(tables[0], "tr").forEach((r, i) =>
    cell(direct(r, "tc")[1], fields[i] || "", true),
  );
  for (const p of direct(body, "p"))
    if (p.textContent.includes("Academic Year:")) {
      for (const t of Array.from(p.getElementsByTagNameNS(W, "t")))
        t.textContent = "";
      const t = p.getElementsByTagNameNS(W, "t")[0];
      if (t)
        t.textContent =
          "Academic Year: " +
          String(subject.academic_year).replace(/^(\d{4})-(\d{2})$/, "$1-20$2");
    }
  const moduleRows = data.modules.map((m) => [
    m.number,
    stripChapterReferences(m.details),
    "",
    "",
  ]);
  if (subject.subject_category === "IPCC" && data.experiments.length)
    moduleRows.push([
      6,
      data.experiments
        .flatMap((v, i) => [
          ...(data.labGroups || [])
            .filter((g) => g.beforeExperiment === i + 1)
            .map((g) => g.heading),
          i + 1 + ". " + v,
        ])
        .join("\n"),
      "",
      "",
    ]);
  replaceRows(tables[1], 1, moduleRows);
  function centerCell(tc) {
    let props = direct(tc, "tcPr")[0];
    if (!props) {
      props = doc.createElementNS(W, "w:tcPr");
      tc.insertBefore(props, tc.firstChild);
    }
    for (const old of direct(props, "vAlign")) props.removeChild(old);
    const vertical = doc.createElementNS(W, "w:vAlign");
    vertical.setAttributeNS(W, "w:val", "center");
    props.appendChild(vertical);
    for (const paragraph of direct(tc, "p")) {
      let pr = direct(paragraph, "pPr")[0];
      if (!pr) {
        pr = doc.createElementNS(W, "w:pPr");
        paragraph.insertBefore(pr, paragraph.firstChild);
      }
      for (const old of direct(pr, "jc")) pr.removeChild(old);
      const align = doc.createElementNS(W, "w:jc");
      align.setAttributeNS(W, "w:val", "center");
      pr.appendChild(align);
    }
  }
  for (const row of direct(tables[1], "tr")) {
    const cells = direct(row, "tc");
    for (const index of [0, 2, 3]) {
      const tc = cells[index];
      centerCell(tc);
    }
    // Match source PDF bold spans only within the module details.
    for (const t of Array.from(cells[1].getElementsByTagNameNS(W, "t"))) {
      const text = t.textContent,
        intervals = [];
      for (const phrase of data.boldTexts || []) {
        const pattern = phrase
          .trim()
          .split(/\s+/)
          .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("\\s*");
        if (!pattern) continue;
        const match = new RegExp(pattern).exec(text);
        if (match) intervals.push([match.index, match.index + match[0].length]);
      }
      if (!intervals.length) continue;
      const boundaries = [
        ...new Set([0, text.length, ...intervals.flat()]),
      ].sort((a, b) => a - b);
      const original = t.parentNode;
      for (let i = 0; i < boundaries.length - 1; i++) {
        const [start, end] = [boundaries[i], boundaries[i + 1]],
          run = original.cloneNode(true);
        const value = run.getElementsByTagNameNS(W, "t")[0];
        value.textContent = text.slice(start, end);
        value.setAttribute("xml:space", "preserve");
        if (intervals.some(([a, b]) => start >= a && end <= b))
          run
            .getElementsByTagNameNS(W, "rPr")[0]
            .appendChild(doc.createElementNS(W, "w:b"));
        original.parentNode.insertBefore(run, original);
      }
      original.parentNode.removeChild(original);
    }
  }
  const books = [
    ...data.textbooks.map((v, i) => ["T-" + (i + 1), v]),
    ...data.references.map((v, i) => ["R-" + (i + 1), v]),
  ];
  replaceRows(tables[2], 1, books.length ? books : [["", ""]]);
  replaceRows(
    tables[3],
    1,
    data.urls.length ? data.urls.map((v, i) => ["W" + (i + 1), v]) : [["", ""]],
  );
  replaceRows(tables[4], 1, [["", "", "", ""]]);
  const outcomes = data.outcomes.length ? data.outcomes : [""];
  const matrix = direct(tables[5], "tr");
  fill(matrix[1], ["", subject.subject_name, subject.subject_code, "", ""]);
  replaceRows(
    tables[5],
    4,
    outcomes.map((v, i) => ["CO" + (i + 1), v, ...Array(15).fill("")]),
  );
  const matrixRows = direct(tables[5], "tr");
  // Summary entries and all PO/PSO score cells inherit centered typing alignment.
  direct(matrixRows[1], "tc").slice(1).forEach(centerCell);
  matrixRows
    .slice(2, 4)
    .forEach((row) => direct(row, "tc").forEach(centerCell));
  matrixRows
    .slice(4)
    .forEach((row) => direct(row, "tc").slice(2).forEach(centerCell));
  replaceRows(
    tables[6],
    1,
    outcomes.map((v, i) => ["CO" + (i + 1), v, "", ""]),
  );
  replaceRows(tables[7], 1, [
    ["1.", "", "", "", "", "", ""],
    ["2.", "", "", "", "", "", ""],
  ]);
  replaceRows(tables[8], 1, [
    ["1", "", "", "", ""],
    ["2", "", "", "", ""],
  ]);
  const methods = [
    "CHALK & TALK",
    "ASSIGNMENTS",
    "WEB RESOURCES",
    "LCD / SMART BOARDS",
    "SEMINARS",
    "OTHERS",
  ];
  doc.documentElement.setAttribute(
    "xmlns:w14",
    "http://schemas.microsoft.com/office/word/2010/wordml",
  );
  Array.from(tables[9].getElementsByTagNameNS(W, "tc")).forEach((tc, i) => {
    cell(tc, "");
    const p = direct(tc, "p")[0];
    const xml =
      '<w:sdt xmlns:w="' +
      W +
      '" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:sdtPr><w14:checkbox><w14:checked w14:val="0"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:t>&#x2610;</w:t></w:r></w:sdtContent></w:sdt>';
    p.appendChild(
      doc.importNode(
        new DOMParser().parseFromString(xml, "application/xml").documentElement,
        true,
      ),
    );
    const r = doc.createElementNS(W, "w:r"),
      t = doc.createElementNS(W, "w:t");
    t.setAttribute("xml:space", "preserve");
    t.textContent = " " + methods[i];
    r.appendChild(t);
    p.appendChild(r);
  });
  // Retain cover writing space; dynamic rows can grow to fit the extracted text.
  const coverHeights = new Set(
    Array.from(tables[0].getElementsByTagNameNS(W, "trHeight")),
  );
  for (const h of Array.from(doc.getElementsByTagNameNS(W, "trHeight")))
    if (!coverHeights.has(h)) h.parentNode.removeChild(h);
  // The reference used blank paragraphs to place the course content on page two.
  // A true page break preserves that structure with variable subject metadata.
  let spacer = tables[0].nextSibling;
  while (spacer && spacer.localName === "p" && !spacer.textContent.trim()) {
    const next = spacer.nextSibling;
    body.removeChild(spacer);
    spacer = next;
  }
  for (const p of direct(body, "p")) {
    if (!p.textContent.trim()) continue;
    let pr = direct(p, "pPr")[0];
    if (!pr) {
      pr = doc.createElementNS(W, "w:pPr");
      p.insertBefore(pr, p.firstChild);
    }
    if (
      /^(COURSE CONTENT:|COURSE ARTICULATION MATRIX:)/.test(
        p.textContent.trim(),
      )
    )
      pr.appendChild(doc.createElementNS(W, "w:pageBreakBefore"));
    if (
      /(?:CONTENT:|MATRIX:|JUSTIFICATION:|REFERENCE BOOKS:|WEB REFERENCES:|PRE-REQUISITES:|METHODOLOGIES:|DESIGN:|REQUIREMENTS:)$/.test(
        p.textContent.trim(),
      )
    )
      pr.appendChild(doc.createElementNS(W, "w:keepNext"));
  }
  tables.forEach((table, index) =>
    direct(table, "tr")
      .slice(0, index === 5 ? 4 : 1)
      .forEach((row) => {
        let pr = direct(row, "trPr")[0];
        if (!pr) {
          pr = doc.createElementNS(W, "w:trPr");
          row.insertBefore(pr, row.firstChild);
        }
        pr.appendChild(doc.createElementNS(W, "w:tblHeader"));
      }),
  );
  // Word sizes are half-points: 24 = 12 pt. Apply to text and paragraph
  // marks so empty manual-entry cells also start at the required size.
  const setTwelvePoints = (properties) => {
    for (const name of ["sz", "szCs"]) {
      for (const old of direct(properties, name)) properties.removeChild(old);
      const size = doc.createElementNS(W, "w:" + name);
      size.setAttributeNS(W, "w:val", "24");
      properties.appendChild(size);
    }
  };
  for (const run of Array.from(body.getElementsByTagNameNS(W, "r"))) {
    let properties = direct(run, "rPr")[0];
    if (!properties) {
      properties = doc.createElementNS(W, "w:rPr");
      run.insertBefore(properties, run.firstChild);
    }
    setTwelvePoints(properties);
  }
  for (const paragraph of Array.from(body.getElementsByTagNameNS(W, "p"))) {
    let properties = direct(paragraph, "pPr")[0];
    if (!properties) {
      properties = doc.createElementNS(W, "w:pPr");
      paragraph.insertBefore(properties, paragraph.firstChild);
    }
    let mark = direct(properties, "rPr")[0];
    if (!mark) {
      mark = doc.createElementNS(W, "w:rPr");
      properties.appendChild(mark);
    }
    setTwelvePoints(mark);
  }
  applyWordUnicode(doc);
  zip.file("word/document.xml", Buffer.from(new XMLSerializer().serializeToString(doc), "utf8"));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}
module.exports = { buildCisDocx, validateDocx };
