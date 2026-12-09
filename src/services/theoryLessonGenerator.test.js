const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTheorySyllabus, validatePlan, generateTheoryPlan, extractSyllabusText } = require('./theoryLessonGenerator');

const topics = ['Components and data representation in communication networks.', 'Framing and flow control in the data link layer.', 'Packet switching and distance vector routing algorithms.', 'Transport services and TCP congestion control mechanisms.', 'HTTP and DNS application layer protocols and services.'];
const text = `Course Code BEC702; Exam Hours 3\nCourse objectives: Understand networking protocols.\nTeaching-Learning Process: Chalk and Talk\n${topics.map((topic, index) => `Module-${index + 1}\n${topic}\nTeaching-\nLearning Process\nChalk and Talk, YouTube videos\nRBT Level: L1, L2, L3`).join('\n')}\nPRACTICAL COMPONENT OF IPCC\nImplement a network simulation\nCourse Outcomes\nAssessment Details\nExam instructions`;
const file = { originalname: 'syllabus.txt', buffer: Buffer.from(text) };
const env = { groq_api_key: 'gsk_test_not_a_real_key' };
const plan = (count = 40) => ({ lectures: Array.from({ length: count }, (_, index) => {
  const moduleNumber = Math.floor(index * 5 / count) + 1;
  return { lectureNo: index + 1, moduleNumber, moduleTitle: `Networking topic ${moduleNumber}`, topic: `${topics[moduleNumber - 1]}: lecture segment ${index + 1}`, sourceQuote: topics[moduleNumber - 1] };
}) });
const reply = data => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] }) });

test('extracts only the five ordered theory modules, with teaching methods as context', () => {
  const syllabus = parseTheorySyllabus(text);
  assert.equal(syllabus.modules.length, 5);
  assert.match(syllabus.objectives, /networking protocols/);
  assert.match(syllabus.modules[0].teachingMethods, /Chalk and Talk/);
  for (const module of syllabus.modules) assert.doesNotMatch(module.topics, /simulation|Exam|YouTube|RBT|BEC702|Assessment/);
  assert.throws(() => parseTheorySyllabus('Scanned PDF without selectable text'), /five readable/);
  assert.throws(() => parseTheorySyllabus(text.replace('Module-4', 'Module-3')), /five readable/);
});

test('40 total hours produces exactly 40 compatible editable theory entries using Groq structured output', async () => {
  let request;
  const result = await generateTheoryPlan({ file, totalHours: 40, subjectName: 'Networks', env, fetchImpl: async (url, options) => { request = { url, ...options }; return reply(plan()); } });
  assert.equal(result.entries.length, 40);
  assert.equal(result.entries[39].hourNo, 40);
  assert.equal(result.entries[0].sessionType, 'Theory');
  assert.equal(result.entries[0].actualTopic, '');
  assert.equal(result.entries[0].teachingMode, 'Chalk & Talk');
  assert.equal(result.entries[0].moduleTitle, 'Networking topic 1');
  assert.equal(new Set(result.entries.map(row => row.moduleLabel)).size, 5);
  assert.equal(result.usedFallback, false);
  const body = JSON.parse(request.body);
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.model, 'openai/gpt-oss-120b');
  assert.match(body.messages[0].content, /untrusted data/);
  assert.doesNotMatch(body.messages.at(-1).content, /network simulation|Exam instructions/);
});

test('rejects wrong lecture count, invented source quotes, missing modules, duplicates and module reordering', () => {
  const syllabus = parseTheorySyllabus(text);
  assert.throws(() => validatePlan(plan(39), syllabus, 40), /requested number/);
  for (const change of [
    data => { data.lectures[0].sourceQuote = 'Invented topic absent from the syllabus'; },
    data => { data.lectures[0].lectureNo = 2; },
    data => { data.lectures[1].topic = data.lectures[0].topic; },
    data => { data.lectures[8].moduleNumber = 1; },
    data => { data.lectures.forEach(row => { row.moduleNumber = 1; row.sourceQuote = topics[0]; }); },
  ]) {
    const invalid = plan(); change(invalid);
    assert.throws(() => validatePlan(invalid, syllabus, 40));
  }
});

test('retries invalid model output once and never silently supplies generic lecture slots', async () => {
  let calls = 0;
  const options = { file, totalHours: 40, subjectName: 'Networks', env };
  const result = await generateTheoryPlan({ ...options, fetchImpl: async () => reply(++calls === 1 ? plan(39) : plan()) });
  assert.equal(calls, 2); assert.equal(result.entries.length, 40);
  calls = 0;
  await assert.rejects(generateTheoryPlan({ ...options, fetchImpl: async () => { calls++; return reply(plan(39)); } }), /requested number/);
  assert.equal(calls, 2);
});

test('missing key, invalid hours, quota and upstream failures return safe actionable errors', async () => {
  const options = { file, totalHours: 40, env, fetchImpl: async () => { throw new Error('network failed with secret'); } };
  await assert.rejects(generateTheoryPlan({ ...options, env: { groq_api_key: 'replace_with_your_groq_api_key' } }), error => error.status === 503);
  for (const totalHours of [0, 4, 40.5, 121]) await assert.rejects(generateTheoryPlan({ ...options, totalHours }), error => error.status === 400);
  for (const [status, expected] of [[429, 429], [401, 503], [500, 502]]) await assert.rejects(generateTheoryPlan({ ...options, fetchImpl: async () => ({ ok: false, status }) }), error => error.status === expected);
  await assert.rejects(generateTheoryPlan(options), error => error.status === 504 && !error.message.includes('secret'));
});

test('invalid, oversized and unreadable PDF files do not generate a plan', async () => {
  await assert.rejects(extractSyllabusText({ originalname: 'fake.pdf', buffer: Buffer.from('not a pdf') }), /valid syllabus/);
  await assert.rejects(extractSyllabusText({ originalname: 'big.pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) }), /up to 5 MB/);
  await assert.rejects(extractSyllabusText({ originalname: 'broken.pdf', buffer: Buffer.from('%PDF-1.7\ninvalid') }), /Unable to read/);
});

test('Groq quota errors carry the provider source and retry time without an immediate retry', async () => {
  let calls = 0;
  await assert.rejects(generateTheoryPlan({ file, totalHours: 40, env, fetchImpl: async () => {
    calls++;
    return { ok: false, status: 429, headers: { get: () => '12.5' } };
  } }), error => error.code === 'GROQ_RATE_LIMIT' && error.retryAfter === 13 && /13 seconds/.test(error.message));
  assert.equal(calls, 1);
});
