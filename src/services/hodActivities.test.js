const { test } = require('node:test');
const assert = require('node:assert/strict');
const { facultyActivity, facultyActivityTypes, studentActivity } = require('./hodActivities');

test('maps every faculty category while preserving its submitted details', () => {
  for (const [category, type] of Object.entries(facultyActivityTypes)) {
    const result = facultyActivity({ id: 1, faculty_id: 'EC0001', faculty_name: 'Faculty', [type.title]: 'Activity Title', [type.organization]: 'Organization', certificate_name: 'proof.pdf', academic_year: '2026-27' }, category);
    assert.equal(result.title, 'Activity Title');
    assert.equal(result.ownerId, 'EC0001');
    assert.ok(result.details.some(({ label, value }) => label === 'Certificate File Name' && value === 'proof.pdf'));
  }
});

test('keeps custom student categories and never returns the certificate body in list data', () => {
  const result = studentActivity({ id: 1, usn: '4JK25EC001', student_name: 'Student', category: 'Others', other_category_title: 'Volunteering', semester: 3, has_certificate: 1, certificate_url: 'private-data' });
  assert.equal(result.category, 'Volunteering');
  assert.equal(result.hasCertificate, true);
  assert.equal(JSON.stringify(result).includes('private-data'), false);
});

test('does not turn unsafe publication URLs into clickable links', () => {
  assert.equal(facultyActivity({ doi_link: 'javascript:alert(1)' }, 'publications').link, null);
  assert.equal(facultyActivity({ doi_link: 'https://doi.org/example' }, 'publications').link, 'https://doi.org/example');
});
