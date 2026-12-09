const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFacultyLessonPlans } = require('./facultyLessonPlans');
const criteria = { subjectCode: '25EC31', semester: 3, section: 'Section B', academicYear: '2026-27', sessionType: 'Theory' };
function fixture() {
  let stored;
  const calls = [];
  const service = createFacultyLessonPlans({ query: async (sql, args) => {
    calls.push({ sql, args });
    if (sql.startsWith('SELECT csa')) return [args[0] === 'EC0001' ? [{ id: 7, subject_name: 'Networks' }] : []];
    if (sql.startsWith('SELECT plan_json')) return [stored ? [{ plan_json: stored }] : []];
    if (sql.startsWith('INSERT')) stored = args[3];
    return [[]];
  } });
  return { service, calls };
}
test('an allotted class without a saved plan returns null, not a missing-resource error', async () => {
  const { service } = fixture();
  assert.equal(await service.load('EC0001', criteria), null);
});
test('saving and reloading retains lecture modes, module titles and supplementary rows separately from hours', async () => {
  const { service } = fixture();
  const entries = [{ hourNo: 1, plannedTopic: 'Networks: components and representations', teachingMode: 'Chalk & Talk', moduleTitle: 'Networks' }];
  const supplementaryRows = [{ rowId: 'intro', plannedTopic: 'Introduction to Course', afterLecture: 0, teachingMode: 'PPT' }];
  const saved = await service.save('EC0001', { ...criteria, entries, supplementaryRows, totalHours: 1, subjectName: 'Forged Name', hodStatus: 'Approved' });
  const loaded = await service.load('EC0001', criteria);
  assert.deepEqual(loaded, saved);
  assert.equal(loaded.subjectName, 'Networks');
  assert.equal(loaded.totalHours, 1);
  assert.equal(loaded.hodStatus, 'Submitted');
  assert.deepEqual(loaded.supplementaryRows, supplementaryRows);
  assert.equal(loaded.entries[0].teachingMode, 'Chalk & Talk');
});
test('faculty cannot load or overwrite another faculty allocation and invalid counts never write', async () => {
  const { service, calls } = fixture();
  await assert.rejects(service.load('EC0002', criteria), error => error.status === 403);
  await assert.rejects(service.save('EC0002', criteria), error => error.status === 403);
  await assert.rejects(service.save('EC0001', { ...criteria, entries: [{ hourNo: 1, plannedTopic: 'Topic' }], totalHours: 40 }), /lecture count/);
  assert.equal(calls.some(call => call.sql.startsWith('INSERT')), false);
});
