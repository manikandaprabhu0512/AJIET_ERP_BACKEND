const { test } = require("node:test");
const assert = require("node:assert/strict");
const { extractCis, validateExtraction, VERSION } = require("./cisExtraction");
const text =
  "Module-1 Alpha networks. Module-2 Beta routing. Module-3 Gamma signals. Module-4 Delta waves. Module-5 Epsilon radar. Course outcome (Course Skill Set): Explain radar. Text Books: A radar book. Web links: https://example.org/radar";
const result = () => ({
  subjectCode: "",
  degree: "",
  teachingPattern: "",
  modules: [
    "Alpha networks.",
    "Beta routing.",
    "Gamma signals.",
    "Delta waves.",
    "Epsilon radar.",
  ].map((details, i) => ({ number: i + 1, details })),
  outcomes: ["Explain radar."],
  experiments: [],
  labGroups: [],
  textbooks: ["A radar book."],
  references: [],
  urls: ["https://example.org/radar"],
  issues: [],
  counts: {
    modules: 5,
    outcomes: 1,
    experiments: 0,
    textbooks: 1,
    references: 0,
    urls: 1,
  },
});
const env = { groq_api_key: "test-key" };
test("uses Groq structured extraction and retains original content, not a heading parser", async () => {
  let request;
  const data = await extractCis(text, {
    env,
    fetchImpl: async (url, options) => {
      request = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(result()) },
            },
          ],
        }),
      };
    },
  });
  assert.equal(data.extractionVersion, VERSION);
  assert.equal(data.outcomes[0], "Explain radar.");
  assert.equal(request.response_format.json_schema.strict, true);
  assert.match(request.messages[0].content, /untrusted data/);
});
test("rejects missing outcomes, count mismatches, unsupported wording and incomplete self-audits", () => {
  for (const change of [
    (d) => (d.outcomes = []),
    (d) => (d.counts.textbooks = 2),
    (d) => (d.modules[0].details = "Invented quantum material"),
    (d) => (d.issues = ["Unclear outcome"]),
    (d) =>
      (d.labGroups = [{ beforeExperiment: 1, heading: "Missing heading" }]),
  ]) {
    const d = result();
    change(d);
    assert.throws(() => validateExtraction(d, text), { status: 422 });
  }
});
test("provider failures and truncation have no parser fallback", async () => {
  for (const [status, expected] of [
    [429, 429],
    [401, 503],
    [413, 422],
    [500, 502],
  ])
    await assert.rejects(
      extractCis(text, {
        env,
        fetchImpl: async () => ({
          ok: false,
          status,
          headers: { get: () => null },
        }),
      }),
      { status: expected },
    );
  await assert.rejects(
    extractCis(text, {
      env,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ choices: [{ finish_reason: "length" }] }),
      }),
    }),
    { status: 422 },
  );
  await assert.rejects(
    extractCis(text, { env: {}, fetchImpl: () => assert.fail() }),
    { status: 503 },
  );
});
