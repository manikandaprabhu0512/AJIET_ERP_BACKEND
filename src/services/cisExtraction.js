const { extractSyllabusText } = require("./theoryLessonGenerator");
const clean = (value) =>
  String(value || "")
    .replace(/--\s*\d+ of \d+\s*--/g, "")
    .replace(/^@#.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
const stop =
  /^\s*(?:PRACTICAL COMPONENT|Course Outcomes|Assessment Details|Suggested Learning Resources|Activity Based Learning)/im;
function extractCis(text) {
  const source = text.replace(/\r/g, "");
  const headings = [
    ...source.matchAll(
      /^[ \t]*(?:Module|Unit)[ \t]*[-\u2013\u2014:]?[ \t]*([1-5])\b[^\n]*$/gim,
    ),
  ];
  if (headings.length !== 5 || headings.some((h, i) => Number(h[1]) !== i + 1))
    throw Object.assign(
      Error("The syllabus must contain five readable theory modules."),
      { status: 422 },
    );
  const modules = headings.map((h, i) => {
    const raw = source
      .slice(h.index, headings[i + 1]?.index ?? source.length)
      .split(stop)[0];
    const content = raw.split(/Teaching\s*[-\u2013\u2014]?\s*Learning/i)[0];
    return { number: i + 1, details: clean(content) };
  });
  function section(start, end) {
    const m = source.match(start);
    if (!m) return "";
    return source.slice(m.index + m[0].length).split(end)[0];
  }
  function numbered(value) {
    const markers = [
      ...value.matchAll(/^[ \t]*(\d{1,2})(?:[.)][ \t]*|[ \t]+)(?=\S)/gm),
    ];
    return markers
      .map((m, i) =>
        clean(
          value.slice(
            m.index + m[0].length,
            markers[i + 1]?.index ?? value.length,
          ),
        ),
      )
      .filter(Boolean);
  }
  // Match the actual heading, never a sentence mentioning course outcomes.
  const outcomes = numbered(
    section(
      /^[ \t]*Course[ \t]+Outcomes?[ \t]*:?[ \t]*\n/im,
      /^\s*(?:Assessment Details|Suggested Learning Resources|@#)/im,
    ).replace(/^At the end[^\n]*\n/im, ""),
  );
  const practical = section(
    /^\s*PRACTICAL COMPONENT[^\n]*\n/im,
    /^\s*(?:Course Outcomes|Assessment Details)/im,
  )
    .replace(/^@#.*$/gm, "")
    .replace(/--\s*\d+ of \d+\s*--/g, "");
  const experiments = numbered(practical);
  const books = section(
    /^\s*Text\s*Books?\s*:?\s*$/im,
    /^\s*(?:Reference Books?|Activity Based Learning|Web References)/im,
  );
  const references = section(
    /^\s*Reference Books?\s*:?\s*$/im,
    /^\s*(?:Activity Based Learning|Web References)/im,
  );
  const splitBooks = (value) => {
    const entries = numbered(value);
    return entries.length ? entries : clean(value) ? [clean(value)] : [];
  };
  const urls = [
    ...new Set(
      (source.match(/https?:\/\/[^\s<>]+/g) || []).map((u) =>
        u.replace(/[),.;]+$/, ""),
      ),
    ),
  ];
  return {
    degree: /\b(?:M\.?[ \t]*Tech|M\.[ \t]*E\.|MBA|MCA)\b/i.test(source)
      ? "P.G."
      : /\bB\.[ \t]*E\.?\b/i.test(source)
        ? "B.E."
        : "",
    teachingPattern:
      source
        .match(/\(\s*(\d+\s*:\s*\d+\s*:\s*\d+\s*:\s*\d+)\s*\)/)?.[1]
        ?.replace(/\s/g, "") || "",
    modules,
    outcomes,
    experiments,
    textbooks: splitBooks(books),
    references: splitBooks(references),
    urls,
  };
}
async function extractCisFile(file) {
  return extractCis(await extractSyllabusText(file));
}
module.exports = { extractCis, extractCisFile };
