const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateLabPlan } = require('./labLessonGenerator');

const env = { OPENAI_API_KEY: 'test-key' };
const syllabus = 'Laboratory Experiments\n1. Design and simulate a CMOS inverter using a circuit simulator.\n2. Measure propagation delay and power consumption of the CMOS inverter.';
const file = { originalname: 'lab.txt', buffer: Buffer.from(syllabus) };
const response = (result) => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }] }) });

test('accepts paraphrased practical exercises without source quotations', async () => {
  const plan = await generateLabPlan({ file, totalHours: 2, subjectName: 'VLSI Lab', env,
    fetchImpl: async (_url, options) => {
      const request = JSON.parse(options.body);
      assert.doesNotMatch(options.body, /sourceQuote/);
      assert.equal(request.model, 'gpt-4.1-mini');
      assert.equal(request.response_format.json_schema.strict, true);
      return response({ hours: {
        H1: { experiment: 'CMOS inverter', topic: 'Design a CMOS inverter circuit' },
        H2: { experiment: 'CMOS inverter', topic: 'Measure inverter delay and power' },
      } });
    } });
  assert.equal(plan.entries.length, 2);
  assert.equal(plan.entries[0].sessionType, 'Lab');
  assert.match(plan.entries[1].plannedTopic, /delay/);
});

test('allows short or repeated activities and ordinary words like see without retrying', async () => {
  let calls = 0;
  const plan = await generateLabPlan({ file, totalHours: 3, env, fetchImpl: async () => {
    calls++;
    return response({ hours: {
      H1: { experiment: 'Setup', topic: 'Wire up' },
      H2: { experiment: 'Test', topic: 'Vary the input to see the switching point' },
      H3: { experiment: 'Test', topic: 'Vary the input to see the switching point' },
    } });
  } });
  assert.equal(calls, 1);
  assert.equal(plan.entries[0].plannedTopic, 'Wire up');
  assert.equal(plan.entries[1].plannedTopic, plan.entries[2].plannedTopic);
});

const makeHour = id => ({
  experiment: 'CMOS inverter', topic: 'Simulate CMOS inverter at test point ' + id,
});

test('repairs only missing and empty slots in a 40-hour plan', async () => {
  const calls = [];
  const plan = await generateLabPlan({ file, totalHours: 40, env,
    fetchImpl: async (_, options) => {
      const { schema } = JSON.parse(options.body).response_format.json_schema;
      const keys = schema.properties.hours.required;
      calls.push(keys);
      const hours = Object.fromEntries(keys.map(id => [id, makeHour(id)]));
      if (calls.length === 1) {
        delete hours.H7;
        hours.H39.topic = '   ';
      }
      return response({ hours });
    },
  });
  assert.equal(calls[0].length, 40);
  assert.deepEqual(calls.slice(1), [['H7', 'H39']]);
  assert.equal(plan.entries.length, 40);
  for (const [index, entry] of plan.entries.entries()) {
    assert.equal(entry.hourNo, index + 1);
    assert.equal(entry.plannedTopic, makeHour('H' + (index + 1)).topic);
  }
});

test('splits truncated output and preserves absolute numbering at 120 hours', async () => {
  const calls = [];
  const plan = await generateLabPlan({ file, totalHours: 120, env,
    fetchImpl: async (_, options) => {
      const keys = JSON.parse(options.body).response_format.json_schema.schema.properties.hours.required;
      calls.push(keys.length);
      if (calls.length === 1) return { ok: true, json: async () => ({ choices: [{ finish_reason: 'length' }] }) };
      return response({ hours: Object.fromEntries(keys.map(id => [id, makeHour(id)])) });
    },
  });
  assert.deepEqual(calls, [120, 60, 60]);
  assert.equal(plan.entries.at(-1).plannedTopic, makeHour('H120').topic);
});

test('does not generate placeholder hours for unusable material', async () => {
  await assert.rejects(generateLabPlan({ file, totalHours: 40, env,
    fetchImpl: async () => response({ hours: null }),
  }), { status: 422, message: /No practical exercises/ });
});
