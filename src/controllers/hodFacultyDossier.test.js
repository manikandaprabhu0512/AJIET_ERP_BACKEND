const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const departmentScope = require('../services/departmentScope');

function loadAcademicController() {
  const db = {
    async query(sql, params = []) {
      if (sql.includes('FROM faculty f') && sql.includes('is_hod = TRUE')) {
        return [[{ dept_code: 'EC', dept_name: 'Electronics & Communication Engineering' }]];
      }
      if (sql.includes('FROM faculty_profiles fp')) {
        assert.match(sql, /JOIN departments d ON d\.dept_code = \?/);
        if (params[0] !== 'EC' || params[1] !== 'EC0001') return [[]];
        return [[{
          faculty_id: 'EC0001',
          title: 'Mr.',
          full_name: 'Nikhil',
          department: 'Electronics & Communication Engineering',
          designation: 'Assistant Professor',
          user_email: 'nikhil@ajiet.edu.in',
          profile_photo_public_id: 'local/faculty/photo/p1.jpg',
          signature_public_id: 'local/faculty/signature/s1.png',
          registration_data: JSON.stringify({
            facultyId: 'EC0001',
            title: 'Mr.',
            fullName: 'Nikhil',
            department: 'Electronics & Communication Engineering',
            designation: 'Assistant Professor',
            email: 'nikhil@ajiet.edu.in',
            teachingExpLecturerAsstProf: 2.5,
            vtuId: 'VTU123',
            pgCourse: 'M.Tech VLSI',
            pgStream: 'Engineering & Technology',
            ugCourse: 'B.E. ECE',
          }),
        }]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const exports = {};
  const deps = {
    '../config/db': db,
    '../services/departmentScope': departmentScope,
    '../services/facultyExperience': require('../services/facultyExperience'),
    '../services/facultyRegistration': require('../services/facultyRegistration'),
    '../services/registrationImages': {
      getProfilePhotoUrl: (id) => (id ? `https://signed.local/${id}` : null),
    },
    './facultyAchievementsController': {
      fetchFacultyAchievementsByFacultyId: async (facultyId) => ({
        publications: [{ id: 'PUB-1', titleOfPaper: 'Optical Fiber Paper', facultyId }],
        patents: [],
        funding: [],
        research: [],
        awards: [{ id: 'AWD-1', awardTitle: 'Best Teacher Award', facultyId }],
        workshops: [],
        fdp: [],
        universityResponsibilities: [],
      }),
    },
    '../services/facultyWorkload': {},
    '../services/attendanceWindow': {},
    '../models/ensureFacultyIaExternalColumn': async () => {},
    '../services/attendanceRegister': {},
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'academicController.js'), 'utf8'),
    { exports, require: (name) => deps[name] || require(name), console },
  );

  return exports;
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

test('getHodFacultyDossier enforces HOD role, department scope, and returns profile + achievements', async () => {
  const ctrl = loadAcademicController();

  const nonHodRes = makeRes();
  await ctrl.getHodFacultyDossier(
    { user: { role: 'faculty', username: 'EC0001' }, params: { facultyId: 'EC0001' } },
    nonHodRes,
  );
  assert.equal(nonHodRes.statusCode, 403);

  const outsideDeptRes = makeRes();
  await ctrl.getHodFacultyDossier(
    { user: { role: 'hod', username: 'HOD_EC' }, params: { facultyId: 'CS0001' } },
    outsideDeptRes,
  );
  assert.equal(outsideDeptRes.statusCode, 404);

  const okRes = makeRes();
  await ctrl.getHodFacultyDossier(
    { user: { role: 'hod', username: 'HOD_EC' }, params: { facultyId: 'ec0001' } },
    okRes,
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.facultyId, 'EC0001');
  assert.equal(okRes.body.profile.name, 'Mr. Nikhil');
  assert.equal(okRes.body.profile.profilePhotoUrl, 'https://signed.local/local/faculty/photo/p1.jpg');
  assert.equal(okRes.body.profile.signatureUrl, 'https://signed.local/local/faculty/signature/s1.png');
  assert.equal(okRes.body.achievements.counts.publications, 1);
  assert.equal(okRes.body.achievements.counts.awards, 1);
  assert.equal(okRes.body.achievements.totalCount, 2);
});
