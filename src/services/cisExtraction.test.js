const { test } = require("node:test");
const assert = require("node:assert/strict");
const { extractCis, VERSION } = require("./cisExtraction");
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
});
const env = { OPENAI_API_KEY: "test-key" };
test("requests only CIS fields and computes counts locally", async () => {
  let request;
  const data = await extractCis(text, {
    env,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(options.signal, undefined);
      request = JSON.parse(options.body);
      assert.equal(request.max_completion_tokens, undefined);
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
  const schema = request.response_format.json_schema.schema;
  assert.equal(schema.properties.counts, undefined);
  assert.equal(schema.properties.issues, undefined);
  assert.deepEqual(data.counts, { modules: 5, outcomes: 1, experiments: 0, textbooks: 1, references: 0, urls: 1 });
  assert.equal(request.model, 'gpt-4.1-mini');
  assert.match(request.messages[0].content, /untrusted data/);
});
test("allows paraphrases and missing optional fields without another call", async () => {
  let calls = 0;
  const fields = {
    modules: [{ number: 1, details: "Fundamentals of networking" }],
    outcomes: ["Describe the operation of radar"],
    urls: ["https://example.org/radar", "https://example.org/radar"],
  };
  const data = await extractCis(text, {
    env, fetchImpl: async () => {
      calls++;
      return { ok: true, json: async () => ({ choices: [
        { finish_reason: "stop", message: { content: JSON.stringify(fields) } },
      ] }) };
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(data.modules, fields.modules);
  assert.deepEqual(data.outcomes, fields.outcomes);
  assert.equal(data.counts.urls, 1);
  assert.deepEqual(data.experiments, []);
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
    { status: 422, message: /stopped before completing/ },
  );
  await assert.rejects(
    extractCis(text, { env: {}, fetchImpl: () => assert.fail() }),
    { status: 503 },
  );
});
test("recovers from a dropped connection without changing the extraction request", async () => {
  const requests = [];
  const data = await extractCis(text, {
    env,
    fetchImpl: async (_, options) => {
      requests.push(options.body);
      if (requests.length === 1)
        throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      return { ok: true, json: async () => ({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result()) } }],
      }) };
    },
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.equal(data.modules.length, 5);
});

test("limits network retries and preserves the final socket code", async () => {
  let calls = 0;
  await assert.rejects(extractCis(text, {
    env,
    fetchImpl: async () => {
      calls++;
      throw new TypeError("fetch failed", { cause: { code: "UND_ERR_SOCKET" } });
    },
  }), { status: 502, connectionCode: "UND_ERR_SOCKET" });
  assert.equal(calls, 2);
});

test("distinguishes OpenAI connection failures from request timeouts", async () => {
  await assert.rejects(
    extractCis(text, {
      env,
      fetchImpl: async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "EACCES" } });
      },
    }),
    { status: 502, message: /could not connect to OpenAI/ },
  );
  await assert.rejects(
    extractCis(text, {
      env,
      fetchImpl: async () => {
        throw new DOMException("The operation timed out", "TimeoutError");
      },
    }),
    { status: 504, message: /connection to OpenAI timed out/ },
  );
});
test("uses a dedicated non-reasoning CIS model despite a global model override", async () => {
  await extractCis(text, {
    env: { OPENAI_API_KEY: "test-key", OPENAI_MODEL: "gpt-5" },
    fetchImpl: async (_url, options) => {
      assert.equal(JSON.parse(options.body).model, "gpt-4.1-mini");
      return { ok: true, json: async () => ({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result()) } }] }) };
    },
  });
});
test("never resends a syllabus after a model response", async () => {
  for (const choice of [
    { finish_reason: "length" },
    { finish_reason: "content_filter" },
    { finish_reason: "stop", message: { content: "{" } },
    { finish_reason: "stop", message: { content: "{}" } },
  ]) {
    let calls = 0;
    await assert.rejects(extractCis(text, {
      env, fetchImpl: async () => {
        calls++;
        return { ok: true, json: async () => ({ choices: [choice] }) };
      },
    }), error => [422, 502].includes(error.status));
    assert.equal(calls, 1);
  }
});
