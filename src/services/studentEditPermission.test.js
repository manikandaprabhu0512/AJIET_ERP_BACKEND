const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  getStudentProfileEditStatus,
  setStudentProfileEditStatus,
  markStudentEditNoticeRead,
} = require('./studentEditPermission');

function makeDb() {
  const settings = new Map();
  const reads = new Set();

  return {
    async query(sql, params = []) {
      if (sql.includes('CREATE TABLE IF NOT EXISTS')) return [[]];
      if (sql.includes('FROM erp_system_settings')) {
        const row = settings.get(params[0]);
        return [row ? [row] : []];
      }
      if (sql.includes('FROM student_edit_notice_reads')) {
        const found = reads.has(`${params[0]}:${params[1]}`);
        return [found ? [{ found: 1 }] : []];
      }
      if (sql.includes('INSERT INTO erp_system_settings')) {
        const [setting_key, setting_value, version, updated_by] = params;
        settings.set(setting_key, {
          setting_key,
          setting_value,
          version,
          updated_by,
          updated_at: new Date('2026-12-17T12:00:00Z'),
        });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT IGNORE INTO student_edit_notice_reads')) {
        reads.add(`${params[0]}:${params[1]}`);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

test('student profile edit permission tracks versions and per-student notice reads', async () => {
  const db = makeDb();

  const initial = await getStudentProfileEditStatus(db, 101);
  assert.equal(initial.enabled, false);
  assert.equal(initial.version, 0);
  assert.equal(initial.noticeRead, false);

  const enabled1 = await setStudentProfileEditStatus(db, true, 'admin');
  assert.equal(enabled1.enabled, true);
  assert.equal(enabled1.version, 1);

  const studentView1 = await getStudentProfileEditStatus(db, 101);
  assert.equal(studentView1.enabled, true);
  assert.equal(studentView1.noticeRead, false);

  await markStudentEditNoticeRead(db, 101, 1);
  const studentAfterRead = await getStudentProfileEditStatus(db, 101);
  assert.equal(studentAfterRead.noticeRead, true);

  const disabled = await setStudentProfileEditStatus(db, false, 'admin');
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.version, 1);

  const enabled2 = await setStudentProfileEditStatus(db, true, 'admin');
  assert.equal(enabled2.enabled, true);
  assert.equal(enabled2.version, 2);

  const studentView2 = await getStudentProfileEditStatus(db, 101);
  assert.equal(studentView2.enabled, true);
  assert.equal(studentView2.noticeRead, false);
});
