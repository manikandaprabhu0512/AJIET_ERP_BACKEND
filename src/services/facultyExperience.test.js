const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareExperience, calculateExperience } = require('./facultyExperience');

const now = new Date('2026-12-06T12:00:00Z');
const baseline = {
  designation: 'Assistant Professor',
  experienceAsOfDate: '2025-12-06',
  experienceCategory: 'teachingExpLecturerAsstProf',
  teachingExpLecturerAsstProf: 5.5,
  teachingExpAssocProf: 2,
  industryExpYears: 3,
};

test('increments only the selected category and never mutates saved baseline', () => {
  const result = calculateExperience(baseline, now);
  assert.equal(result.teachingExpLecturerAsstProf, 6.5);
  assert.equal(result.teachingExpAssocProf, 2);
  assert.equal(result.industryExpYears, 3);
  assert.equal(result.totalProfessionalExperience, 11.5);
  assert.equal(baseline.teachingExpLecturerAsstProf, 5.5);
  assert.deepEqual(calculateExperience(baseline, now), result);
});

test('tracks a manually selected category for visiting faculty', () => {
  const prepared = prepareExperience({ designation: 'Visiting Faculty', experienceCategory: 'researchExpYears', researchExpYears: '2' }, now);
  assert.equal(prepared.experienceAsOfDate, '2026-12-06');
  assert.equal(calculateExperience(prepared, new Date('2027-12-06T12:00:00Z')).researchExpYears, 3);
});

test('uses designation mapping and validates date, category and years', () => {
  assert.equal(prepareExperience({ ...baseline, experienceCategory: 'industryExpYears' }, now).experienceCategory, 'teachingExpLecturerAsstProf');
  for (const experienceAsOfDate of ['2026-02-30', '2027-01-01', 'invalid']) {
    assert.throws(() => prepareExperience({ ...baseline, experienceAsOfDate }, now));
  }
  assert.throws(() => prepareExperience({ designation: 'Visiting Faculty' }, now));
  for (const value of [-1, 51, 'abc']) assert.throws(() => prepareExperience({ ...baseline, industryExpYears: value }, now));
});

test('handles leap anniversaries and India date boundaries', () => {
  const prepared = prepareExperience({ designation: 'Professor' }, new Date('2026-12-05T20:00:00Z'));
  assert.equal(prepared.experienceAsOfDate, '2026-12-06');
  const result = calculateExperience({ ...baseline, experienceAsOfDate: '2024-02-29' }, new Date('2025-02-28T12:00:00Z'));
  assert.equal(result.teachingExpLecturerAsstProf, 6.5);
});

test('respects an effective end date and never subtracts experience', () => {
  const result = calculateExperience({ ...baseline, experienceEndDate: '2026-06-06' }, now);
  assert.equal(result.teachingExpLecturerAsstProf, 6);
  assert.equal(calculateExperience(baseline, new Date('2025-01-01')).teachingExpLecturerAsstProf, 5.5);
});

test('leaves legacy profiles unchanged without a confirmed baseline date', () => {
  const legacy = { designation: 'Professor', teachingExpProf: 10 };
  assert.deepEqual(calculateExperience(legacy, now), { ...legacy, totalProfessionalExperience: 10 });
});

test('sums fractional and blank categories and ignores a supplied total', () => {
  const result = calculateExperience({ teachingExpProf: '2.25', industryExpYears: '1.5', researchExpYears: '4', totalProfessionalExperience: 99 }, now);
  assert.equal(result.researchExpYears, '4');
  assert.equal(result.totalProfessionalExperience, 3.75);
});
