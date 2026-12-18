const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLessonPlanApprovals } = require('./lessonPlanApprovals');
const criteria = { subjectCode: '25EC31', semester: 3, section: 'Section A', academicYear: '2026-27', sessionType: 'Theory' };
const input = { ...criteria, totalHours: 1, entries: [{ hourNo: 1, plannedTopic: 'Networks: Components and data flow', teachingMode: 'Chalk & Talk' }], supplementaryRows: [], hodStatus: 'Approved', hodRemarks: 'Forged approval' };
function fixture(old = null) {
  const rows = [], calls = [], notifications = [];
  const query = async (sql, args = []) => {
    calls.push(sql);
    if (/^(CREATE|SHOW|ALTER)/.test(sql)) return [[]];
    if (sql.startsWith('INSERT INTO lesson_plan_notifications')) {
      notifications.push({ id: notifications.length + 1, faculty_id: args[0], approval_id: args[1], revision: args[2], decision: args[3], context_json: args[4], remarks: args[5], read_at: null, created_at: new Date() });
      return [[]];
    }
    if (sql.startsWith('SELECT id, decision, context_json')) return [notifications.filter(row => row.faculty_id === args[0]).slice().reverse()];
    if (sql.startsWith('SELECT COUNT(*) AS unread')) return [[{ unread: notifications.filter(row => row.faculty_id === args[0] && !row.read_at).length }]];
    if (sql.startsWith('UPDATE lesson_plan_notifications')) {
      const row = notifications.find(row => row.id === Number(args[0]) && row.faculty_id === args[1]);
      if (row && !row.read_at) row.read_at = new Date();
      return [[]];
    }
    if (sql.startsWith('SELECT csa')) return [args[0] === 'EC0001' ? [{ dept_code: 'EC', subject_name: 'Networks' }] : []];
    if (sql.startsWith('SELECT dept_code FROM faculty')) return [args[0] === 'HODECE' ? [{ dept_code: 'EC' }] : args[0] === 'HODCSE' ? [{ dept_code: 'CSE' }] : []];
    if (sql.startsWith('INSERT IGNORE')) {
      if (!rows.some(row => row.plan_key === args[0])) rows.push(Object.fromEntries(['plan_key', 'faculty_id', 'dept_code', 'subject_code', 'academic_year', 'semester', 'section', 'session_type', 'status', 'revision', 'plan_json', 'submitted_at'].map((key, index) => [key, args[index]]).concat([['id', rows.length + 1], ['remarks', '']])));
      return [[]];
    }
    if (sql.startsWith('SELECT * FROM lesson_plan_approvals')) return [rows.filter(row => sql.includes('plan_key') ? row.plan_key === args[0] : row.id === Number(args[0]) && (args.length < 2 || row.dept_code === args[1]))];
    if (sql.startsWith('UPDATE lesson_plan_approvals SET plan_json')) {
      Object.assign(rows.find(row => row.id === args[1]), { plan_json: args[0], status: 'Submitted', revision: rows.find(row => row.id === args[1]).revision + 1, remarks: '', reviewed_by: null, reviewed_at: null, submitted_at: new Date() });
      return [[]];
    }
    if (sql.startsWith('UPDATE lesson_plan_approvals SET status = ?, revision = 1')) {
      const row = rows.find(row => row.plan_key === args[4]);
      if (row?.status === 'Draft' && row.revision === 0 && !row.plan_json) Object.assign(row, { status: args[0], revision: 1, plan_json: args[1], submitted_at: args[2], dept_code: args[3] });
      return [[]];
    }
    if (sql.startsWith('UPDATE lesson_plan_approvals SET status')) { Object.assign(rows.find(row => row.id === args[3]), { status: args[0], remarks: args[1], reviewed_by: args[2], reviewed_at: new Date() }); return [[]]; }
    if (sql.startsWith('SELECT a.id AS approvalId')) return [rows.filter(row => row.dept_code === args[0] && row.status !== 'Draft')];
    throw Error(`Unhandled SQL: ${sql}`);
  };
  const db = { query, getConnection: async () => ({ query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} }) };
  const service = createLessonPlanApprovals(db, { load: async () => old, ensure: async () => {} });
  return { service, rows, calls, setLegacyPlan(value) { old = value; } };
}

test('submission enters pending review and cannot forge approval or resubmit while pending', async () => {
  const { service } = fixture();
  assert.equal(await service.load('EC0001', criteria), null);
  const saved = await service.submit('EC0001', input);
  assert.equal(saved.hodStatus, 'Submitted'); assert.equal(saved.revision, 1); assert.equal(saved.hodRemarks, '');
  await assert.rejects(service.submit('EC0001', input), error => error.status === 409);
  await assert.rejects(service.assertEditable('EC0001', criteria), error => error.status === 409);
});

test('rejection with remarks permits corrections and repeated resubmission; approval permanently locks content', async () => {
  const { service } = fixture();
  let saved = await service.submit('EC0001', input);
  for (let revision = 1; revision <= 3; revision++) {
    const reviewed = await service.review('HODECE', saved.approvalId, { decision: 'Rejected', remarks: `Correct lecture wording ${revision}`, revision });
    assert.match(reviewed.hodRemarks, /Correct lecture/);
    await service.assertEditable('EC0001', criteria);
    saved = await service.submit('EC0001', { ...input, revision, entries: [{ ...input.entries[0], plannedTopic: `Corrected network components and flow ${revision}` }] });
    assert.equal(saved.revision, revision + 1); assert.equal(saved.hodStatus, 'Submitted');
  }
  await service.review('HODECE', saved.approvalId, { decision: 'Approved', remarks: 'Plan meets the syllabus requirements.', revision: 4 });
  const loaded = await service.load('EC0001', criteria);
  assert.equal(loaded.hodStatus, 'Approved'); assert.match(loaded.hodRemarks, /meets/);
  await assert.rejects(service.submit('EC0001', { ...input, revision: 4 }), error => error.status === 409);
  await assert.rejects(service.assertEditable('EC0001', criteria), error => error.status === 409);
});

test('HOD department, current revision and required remarks are enforced for review', async () => {
  const { service } = fixture();
  const saved = await service.submit('EC0001', input);
  await assert.rejects(service.review('HODCSE', saved.approvalId, { decision: 'Approved', revision: 1, remarks: 'Outside department' }), error => error.status === 403);
  await assert.rejects(service.detail('HODCSE', saved.approvalId), error => error.status === 403);
  assert.equal((await service.list('HODCSE')).length, 0);
  assert.equal((await service.list('HODECE')).length, 1);
  await assert.rejects(service.review('HODECE', saved.approvalId, { decision: 'Approved', revision: 1, remarks: '' }), error => error.status === 400);
  await service.review('HODECE', saved.approvalId, { decision: 'Rejected', revision: 1, remarks: 'Corrections required' });
  await service.submit('EC0001', { ...input, revision: 1 });
  await assert.rejects(service.review('HODECE', saved.approvalId, { decision: 'Approved', revision: 1, remarks: 'Stale review' }), error => error.status === 409);
});

test('older saved submissions are imported without losing content or approval status', async () => {
  const old = { ...input, hodStatus: 'Approved', submittedAt: new Date().toISOString() };
  const { service } = fixture(old);
  const plan = await service.load('EC0001', criteria);
  assert.equal(plan.hodStatus, 'Approved'); assert.deepEqual(plan.entries, old.entries);
  await assert.rejects(service.assertEditable('EC0001', criteria), error => error.status === 409);
  await assert.rejects(service.load('EC0002', criteria), error => error.status === 403);
});

test('stale corrections and invalid lecture payloads never replace a submission', async () => {
  const { service } = fixture();
  const saved = await service.submit('EC0001', input);
  await service.review('HODECE', saved.approvalId, { decision: 'Rejected', revision: 1, remarks: 'Please correct' });
  await assert.rejects(service.submit('EC0001', { ...input, revision: 0 }), error => error.status === 409);
  await assert.rejects(service.submit('EC0001', { ...input, revision: 1, totalHours: 40 }), error => error.status === 400);
  assert.equal((await service.load('EC0001', criteria)).hodStatus, 'Rejected');
});

test('approval locks only that subject and class type; other subjects remain editable', async () => {
  const { service } = fixture();
  const first = await service.submit('EC0001', input);
  await service.review('HODECE', first.approvalId, { decision: 'Approved', revision: 1, remarks: 'Approved for this subject only' });
  const otherSubject = { ...criteria, subjectCode: '25EC32' };
  assert.equal(await service.load('EC0001', otherSubject), null);
  await service.assertEditable('EC0001', otherSubject);
  await service.assertEditable('EC0001', { ...criteria, sessionType: 'Lab' });
  const second = await service.submit('EC0001', { ...input, subjectCode: '25EC32' });
  assert.equal(second.hodStatus, 'Submitted');
  assert.notEqual(second.approvalId, first.approvalId);
  assert.equal((await service.load('EC0001', criteria)).hodStatus, 'Approved');
});

test('decision notifications retain subject and remarks, remain private and support read state', async () => {
  const { service } = fixture();
  const first = await service.submit('EC0001', input);
  await service.review('HODECE', first.approvalId, { decision: 'Rejected', revision: 1, remarks: 'Add the missing module topics.' });
  let inbox = await service.notifications('EC0001');
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.notifications[0].decision, 'Rejected');
  assert.equal(inbox.notifications[0].context.subjectCode, criteria.subjectCode);
  assert.equal(inbox.notifications[0].remarks, 'Add the missing module topics.');
  assert.equal((await service.notifications('EC0002')).notifications.length, 0);
  await service.readNotification('EC0002', inbox.notifications[0].id);
  assert.equal((await service.notifications('EC0001')).unreadCount, 1);
  await service.readNotification('EC0001', inbox.notifications[0].id);
  assert.equal((await service.notifications('EC0001')).unreadCount, 0);
  await service.submit('EC0001', { ...input, revision: 1 });
  await service.review('HODECE', first.approvalId, { decision: 'Approved', revision: 2, remarks: 'Corrections verified.' });
  inbox = await service.notifications('EC0001');
  assert.equal(inbox.notifications.length, 2);
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.notifications[0].decision, 'Approved');
  await assert.rejects(service.review('HODECE', first.approvalId, { decision: 'Approved', revision: 2, remarks: 'Duplicate click' }), error => error.status === 409);
  assert.equal((await service.notifications('EC0001')).notifications.length, 2);
});

test('a legacy submission saved after a Draft placeholder becomes visible to the HOD', async () => {
  const f = fixture();
  assert.equal(await f.service.load('EC0001', criteria), null);
  assert.equal(f.rows[0].status, 'Draft');
  f.setLegacyPlan({ ...input, hodStatus: 'Submitted', submittedAt: new Date().toISOString() });
  const recovered = await f.service.load('EC0001', criteria);
  assert.equal(recovered.hodStatus, 'Submitted');
  assert.equal(recovered.revision, 1);
  assert.deepEqual(recovered.entries, input.entries);
  assert.equal((await f.service.list('HODECE')).length, 1);
  await f.service.review('HODECE', recovered.approvalId, { decision: 'Approved', revision: 1, remarks: 'Recovered submission reviewed.' });
  f.setLegacyPlan({ ...input, hodStatus: 'Submitted', entries: [{ hourNo: 1, plannedTopic: 'Stale legacy plan' }] });
  const approved = await f.service.load('EC0001', criteria);
  assert.equal(approved.hodStatus, 'Approved');
  assert.deepEqual(approved.entries, input.entries);
});
test('HOD can revoke only current approved plans in their department and faculty can resubmit', async () => {
 const { service }=fixture();
 const saved=await service.submit('EC0001',input);
 await assert.rejects(service.review('HODECE',saved.approvalId,{decision:'Revoked',revision:1,remarks:'Correction required'}),{status:409});
 await service.review('HODECE',saved.approvalId,{decision:'Approved',revision:1,remarks:'Approved'});
 await assert.rejects(service.review('HODCSE',saved.approvalId,{decision:'Revoked',revision:1,remarks:'Correction required'}),{status:403});
 await assert.rejects(service.review('HODECE',saved.approvalId,{decision:'Revoked',revision:2,remarks:'Correction required'}),{status:409});
 await assert.rejects(service.review('HODECE',saved.approvalId,{decision:'Revoked',revision:1,remarks:''}),{status:400});
 const revoked=await service.review('HODECE',saved.approvalId,{decision:'Revoked',revision:1,remarks:'Please correct lecture topics'});
 assert.equal(revoked.hodStatus,'Revoked');
 await service.assertEditable('EC0001',criteria);
 assert.equal((await service.notifications('EC0001')).notifications[0].decision,'Revoked');
 await assert.rejects(service.review('HODECE',saved.approvalId,{decision:'Revoked',revision:1,remarks:'Repeat'}),{status:409});
 const resubmitted=await service.submit('EC0001',{...input,revision:1});
 assert.equal(resubmitted.hodStatus,'Submitted');assert.equal(resubmitted.revision,2);
});
