const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { messageInput, createFacultyStudentMessages } = require('./facultyStudentMessages');
const payload = overrides => ({ allocationId: 5, subject: ' Class update ', body: ' Please revise Unit 1. ', recipientMode: 'selected', recipients: ['4JK25EC002'], requestId: randomUUID(), ...overrides });

test('message validation enforces class, recipient mode, bounded text and request identity', () => {
  for (const changes of [{ allocationId: 0 }, { allocationId: 'bad' }, { body: ' ' }, { body: 'a'.repeat(4001) }, { subject: 'a'.repeat(161) }, { recipientMode: 'department' }, { recipients: [] }, { recipients: [null] }, { recipients: ['<bad>'] }, { requestId: '' }, { recipientMode: 'all' }]) assert.throws(() => messageInput(payload(changes)));
  assert.doesNotThrow(() => messageInput(payload({ recipientMode: 'all', recipients: [] })));
});

test('request fingerprint is canonical and cannot be controlled by a claimed sender', () => {
  const original = payload({ recipients: [' 4jk25ec002 ', '4JK25EC001', '4JK25EC002'] });
  const first = messageInput(original);
  assert.deepEqual(first.recipients, ['4JK25EC001', '4JK25EC002']);
  assert.equal(first.body, 'Please revise Unit 1.');
  assert.equal(first.contentHash, messageInput({ ...original, recipients: ['4JK25EC001', '4JK25EC002'], facultyId: 'SPOOF', facultyName: 'Spoofed Sender' }).contentHash);
});

function fixture({ wrongAllocation = false, empty = false, insertFails = false } = {}) {
  let stored, delivered = [], backup, commits = 0, rollbacks = 0;
  const assigned = { id: 5, dept_code: 'EC', dept_name: 'Electronics & Communication Engineering', semester: 3, academic_year: '2026-27', section: 'Section A', subject_code: '25EC31', subject_name: 'Digital Electronics' };
  const roster = empty ? [] : [{ user_id: 10, usn: '4JK25EC001', name: 'STUDENT ONE' }, { user_id: 11, usn: '4JK25EC002', name: 'STUDENT TWO' }];
  const query = async (sql, args) => {
    if (sql.includes('FROM curriculum_subject_allotments')) return [wrongAllocation ? [] : [assigned]];
    if (sql.includes('FROM student_profiles')) { assert.equal(args[0], 3); assert.equal(args[1], '2026-27'); assert.equal(args[2], 'Section A'); assert.ok(args.includes('B.E. IN ELECTRONICS & COMMUNICATION ENGINEERING')); return [roster]; }
    if (sql.includes('FROM faculty_profiles')) return [[{ name: 'Dr. REAL FACULTY' }]];
    if (sql.startsWith('SELECT id, content_hash')) return [stored ? [stored] : []];
    if (sql.startsWith('INSERT INTO faculty_student_messages')) { stored = { id: 100, content_hash: args[14], recipient_count: args[12], sender: args[0], name: args[1] }; return [{ insertId: 100 }]; }
    if (sql.startsWith('INSERT INTO faculty_student_message_recipients')) { if (insertFails) throw new Error('Database failure'); delivered = args[0]; return [{ affectedRows: delivered.length }]; }
    throw new Error(`Unexpected SQL ${sql}`);
  };
  const db = { query, getConnection: async () => ({ query,
    beginTransaction: async () => { backup = structuredClone({ stored, delivered }); },
    commit: async () => { commits++; }, rollback: async () => { rollbacks++; stored = backup.stored; delivered = backup.delivered; }, release() {},
  }) };
  return { service: createFacultyStudentMessages(db), stored: () => stored, delivered: () => delivered, commits: () => commits, rollbacks: () => rollbacks };
}

test('selected recipients are limited to the allocation and sender data comes from the database', async () => {
  const f = fixture();
  const result = await f.service.send('EC0001', payload({ facultyId: 'EC9999', facultyName: 'Spoofed Sender' }));
  assert.equal(result.recipientCount, 1);
  assert.equal(f.stored().sender, 'EC0001'); assert.equal(f.stored().name, 'Dr. REAL FACULTY');
  assert.deepEqual(f.delivered(), [[100, 11, '4JK25EC002', 'STUDENT TWO']]);
});

test('entire-class delivery snapshots only the registered allocation roster', async () => {
  const f = fixture();
  assert.equal((await f.service.send('EC0001', payload({ recipientMode: 'all', recipients: [] }))).recipientCount, 2);
  assert.deepEqual(f.delivered().map(row => row[1]), [10, 11]);
});

test('forged allocation, outside recipients and empty rosters cannot create messages', async () => {
  for (const [options, data] of [[{ wrongAllocation: true }, payload()], [{}, payload({ recipients: ['4JK25CS001'] })], [{ empty: true }, payload({ recipientMode: 'all', recipients: [] })]]) {
    const f = fixture(options); await assert.rejects(f.service.send('EC0001', data));
    assert.equal(f.stored(), undefined); assert.equal(f.commits(), 0); assert.equal(f.rollbacks(), 1);
  }
});

test('message and recipient inserts roll back together on failure', async () => {
  const f = fixture({ insertFails: true }); await assert.rejects(f.service.send('EC0001', payload()), /Database failure/);
  assert.equal(f.stored(), undefined); assert.equal(f.delivered().length, 0);
});

test('retrying the same request does not duplicate delivery; reusing it with different content is rejected', async () => {
  const f = fixture(), data = payload();
  await f.service.send('EC0001', data);
  const second = await f.service.send('EC0001', data);
  assert.equal(second.duplicate, true); assert.equal(second.id, 100); assert.equal(f.delivered().length, 1);
  await assert.rejects(f.service.send('EC0001', { ...data, body: 'Different message' }), /different message/);
});
