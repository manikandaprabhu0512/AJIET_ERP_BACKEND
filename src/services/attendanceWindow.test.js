const { test } = require('node:test');
const assert = require('node:assert/strict');
const { attendanceClock, attendanceWindowError } = require('./attendanceWindow');

const noon = new Date('2026-12-07T06:48:00Z'); // 12:18 PM India

test('12:18 PM permits periods 1–4 and rejects later periods on the server', () => {
  assert.equal(attendanceClock(noon).date, '2026-12-07');
  for (const period of [1, 2, 3, 4]) assert.equal(attendanceWindowError('2026-12-07', period, noon), '');
  for (const period of [5, 6, 7]) assert.notEqual(attendanceWindowError('2026-12-07', period, noon), '');
});

test('rejects future dates but retains all periods on past dates', () => {
  for (let period = 1; period <= 7; period++) {
    assert.notEqual(attendanceWindowError('2026-12-08', period, noon), '');
    assert.equal(attendanceWindowError('2026-12-06', period, noon), '');
  }
});

test('uses India date at midnight rather than the UTC date', () => {
  const now = new Date('2026-12-06T20:00:00Z');
  assert.equal(attendanceClock(now).date, '2026-12-07');
  assert.notEqual(attendanceWindowError('2026-12-07', 1, now), '');
  assert.equal(attendanceWindowError('2026-12-06', 7, now), '');
});

test('unlocks each period exactly at its start time', () => {
  for (const [index, minute] of [540, 595, 670, 725, 840, 905, 960].entries()) {
    const start = new Date(Date.UTC(2026, 11, 7, 0, minute - 330));
    assert.notEqual(attendanceWindowError('2026-12-07', index + 1, new Date(start.getTime() - 1000)), '');
    assert.equal(attendanceWindowError('2026-12-07', index + 1, start), '');
  }
});
