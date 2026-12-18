const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTheorySyllabus, validatePlan, generateTheoryPlan, extractSyllabusText, allocateModuleHours } = require('./theoryLessonGenerator');

const topics = ['Components and data representation in communication networks.', 'Framing and flow control in the data link layer.', 'Packet switching and distance vector routing algorithms.', 'Transport services and TCP congestion control mechanisms.', 'HTTP and DNS application layer protocols and services.'];
const text = `Course Code BEC702; Exam Hours 3\nCourse objectives: Understand networking protocols.\nTeaching-Learning Process: Chalk and Talk\n${topics.map((topic, index) => `Module-${index + 1}\n${topic}\nTeaching-\nLearning Process\nChalk and Talk, YouTube videos\nRBT Level: L1, L2, L3`).join('\n')}\nPRACTICAL COMPONENT OF IPCC\nImplement a network simulation\nCourse Outcomes\nAssessment Details\nExam instructions`;
const file = { originalname: 'syllabus.txt', buffer: Buffer.from(text) };
const env = { OPENAI_API_KEY: 'sk-test-not-a-real-key' };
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

function moduleReply(options, invalid = false) {
  const request = JSON.parse(options.body);
  const input = JSON.parse(request.messages[1].content);
  const lectures = Object.fromEntries(input.lectureKeys.map(key => [key, `${input.module.topics} (${key})`]));
  if (invalid) delete lectures[input.lectureKeys[0]];
  return reply({ title: `Networking topic ${input.module.number}`, lectures });
}

test('40 total hours are generated in isolated module requests with server-owned labels', async () => {
  const requests = [];
  const result = await generateTheoryPlan({ file, totalHours: 40, subjectName: 'Networks', env, fetchImpl: async (url, options) => { assert.equal(url, 'https://api.openai.com/v1/chat/completions'); requests.push(JSON.parse(options.body)); return moduleReply(options); } });
  assert.equal(requests.length, 5);
  assert.equal(result.entries.length, 40);
  assert.equal(result.entries[39].hourNo, 40);
  assert.equal(result.entries[0].teachingMode, 'Chalk / Talk');
  assert.equal(new Set(result.entries.map(row => row.moduleLabel)).size, 5);
  for (const [index, body] of requests.entries()) {
    const input = JSON.parse(body.messages[1].content);
    assert.equal(input.module.number, index + 1);
    assert.equal(input.syllabus, undefined);
    assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(body.model, 'gpt-4.1-mini');
    assert.match(body.messages[0].content, /untrusted data/);
    for (const topic of topics.filter((_, i) => i !== index)) assert.ok(!body.messages[1].content.includes(topic));
  }
});

test('module hours always sum to the whole-subject total with at least one per module', () => {
  const modules = parseTheorySyllabus(text).modules;
  for (const count of [5, 7, 40, 120]) {
    const hours = allocateModuleHours(modules, count);
    assert.equal(hours.reduce((a,b) => a+b,0), count);
    assert.ok(hours.every(hour => Number.isInteger(hour) && hour >= 1));
  }
});

test('ARP stays in its source module across page breaks and textbook references are not teaching topics', () => {
  const source = text.replace(topics[0], `${topics[0]} Link Layer addressing: Types of addresses, ARP (1.1,1.2, 1.3.1to 1.3.4,2.2, 2.3 ,9.1, 9.2.1, 9.2.2)\n-- 1 of 5 --`);
  const syllabus = parseTheorySyllabus(source);
  assert.match(syllabus.modules[0].topics, /ARP/);
  assert.doesNotMatch(syllabus.modules[0].topics, /9\.2\.2|1\.3\.1/);
  assert.doesNotMatch(syllabus.modules[1].topics, /ARP/);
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

test('retries only the invalid module, without generic lecture fallbacks', async () => {
  let calls = 0;
  const options = { file, totalHours: 40, subjectName: 'Networks', env };
  const result = await generateTheoryPlan({ ...options, fetchImpl: async (url, request) => moduleReply(request, ++calls === 1) });
  assert.equal(calls, 6); assert.equal(result.entries.length, 40);
  calls = 0;
  await assert.rejects(generateTheoryPlan({ ...options, fetchImpl: async (url, request) => { calls++; return moduleReply(request, true); } }), /distinct, complete/);
  assert.equal(calls, 2);
});

test('missing key, invalid hours, quota and upstream failures return safe actionable errors', async () => {
  const options = { file, totalHours: 40, env, fetchImpl: async () => { throw new Error('network failed with secret'); } };
  await assert.rejects(generateTheoryPlan({ ...options, env: { OPENAI_API_KEY: 'replace_with_your_openai_api_key' } }), error => error.status === 503);
  for (const totalHours of [0, 4, 40.5, 121]) await assert.rejects(generateTheoryPlan({ ...options, totalHours }), error => error.status === 400);
  for (const [status, expected] of [[429, 429], [401, 503], [500, 502]]) await assert.rejects(generateTheoryPlan({ ...options, fetchImpl: async () => ({ ok: false, status }) }), error => error.status === expected);
  await assert.rejects(generateTheoryPlan(options), error => error.status === 504 && !error.message.includes('secret'));
});

test('invalid, oversized and unreadable PDF files do not generate a plan', async () => {
  await assert.rejects(extractSyllabusText({ originalname: 'fake.pdf', buffer: Buffer.from('not a pdf') }), /valid syllabus/);
  await assert.rejects(extractSyllabusText({ originalname: 'big.pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) }), /up to 5 MB/);
  await assert.rejects(extractSyllabusText({ originalname: 'broken.pdf', buffer: Buffer.from('%PDF-1.7\ninvalid') }), /Unable to read/);
});

test('OpenAI quota errors carry the provider source and retry time without an immediate retry', async () => {
  let calls = 0;
  await assert.rejects(generateTheoryPlan({ file, totalHours: 40, env, fetchImpl: async () => {
    calls++;
    return { ok: false, status: 429, headers: { get: () => '12.5' } };
  } }), error => error.code === 'OPENAI_RATE_LIMIT' && error.retryAfter === 13 && /13 seconds/.test(error.message));
  assert.equal(calls, 1);
});

test('oversized OpenAI requests return token-limit guidance rather than a misleading model/key 502', async () => {
  await assert.rejects(generateTheoryPlan({ file, totalHours: 40, env, fetchImpl: async () => ({ ok: false, status: 413 }) }), error => error.status === 422 && error.code === 'OPENAI_TOKEN_LIMIT');
});

test('minor punctuation differences in source quotes and repeated module titles are normalized', () => {
  const data = plan();
  data.lectures[0].sourceQuote = topics[0].replace('.', '');
  data.lectures[1].moduleTitle = 'A variant heading for the same module';
  const entries = validatePlan(data, parseTheorySyllabus(text), 40);
  assert.equal(entries[0].moduleTitle, entries[1].moduleTitle);
});

test('compact provider response expands to the existing frontend lecture format', () => {
  const original = plan();
  const compact = { moduleTitles: Array.from({ length: 5 }, (_, index) => `Networking topic ${index + 1}`), lectures: original.lectures.map(row => ({ m: row.moduleNumber, t: row.topic, q: row.sourceQuote })) };
  const entries = validatePlan(compact, parseTheorySyllabus(text), 40);
  assert.equal(entries.length, 40);
  assert.equal(entries[39].hourNo, 40);
  assert.equal(entries[0].moduleTitle, 'Networking topic 1');
  assert.equal(entries[0].teachingMode, 'Chalk / Talk');
});

test('required lecture-key response omits repetitive quotations while preserving forty lectures', () => {
  const original = plan();
  const compact = { moduleTitles: Array.from({ length: 5 }, (_, index) => `Networking topic ${index + 1}`), lectures: Object.fromEntries(original.lectures.map(row => [`L${row.lectureNo}`, { m: row.moduleNumber, t: row.topic }])) };
  const entries = validatePlan(compact, parseTheorySyllabus(text), 40);
  assert.equal(entries.length, 40);
  assert.equal(entries[39].hourNo, 40);
  delete compact.lectures.L20;
  assert.throws(() => validatePlan(compact, parseTheorySyllabus(text), 40));
});
