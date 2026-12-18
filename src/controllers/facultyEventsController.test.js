const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadController() {
  let nextId = 1;
  const rows = [];
  const customDepartments = [];
  const savedFiles = [];
  const removedKeys = [];

  const db = {
    async query(sql, params = []) {
      if (sql.includes('CREATE TABLE IF NOT EXISTS faculty_events')) return [[]];
      if (sql.includes('CREATE TABLE IF NOT EXISTS faculty_event_departments')) return [[]];
      if (sql.includes('SELECT name FROM faculty_event_departments WHERE normalized_name')) {
        const hit = customDepartments.find((d) => d.normalized_name === params[0]);
        return [hit ? [{ name: hit.name }] : []];
      }
      if (sql.includes('SELECT name FROM faculty_event_departments')) {
        return [customDepartments.map((d) => ({ name: d.name }))];
      }
      if (sql.includes('INSERT INTO faculty_event_departments')) {
        customDepartments.push({ name: params[0], normalized_name: params[1], created_by: params[2] });
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SHOW COLUMNS FROM faculty_events')) {
        return [[{ Field: 'from_date' }, { Field: 'to_date' }, { Field: 'total_days' }]];
      }
      if (sql.includes('FROM faculty_profiles')) {
        return [[{ title: 'Mr.', full_name: 'nikhil', department: 'Electronics & Communication Engineering' }]];
      }
      if (sql.includes('INSERT INTO faculty_events')) {
        const record = {
          id: nextId++,
          faculty_id: params[0],
          faculty_name: params[1],
          faculty_department: params[2],
          academic_year: params[3],
          category: params[4],
          title: params[5],
          program_date: params[6],
          from_date: params[7],
          to_date: params[8],
          total_days: params[9],
          resource_person_details: params[10],
          organizing_department: params[11],
          associated_department: params[12],
          student_count: params[13],
          faculty_count: params[14],
          external_participant_count: params[15],
          total_participants: params[16],
          po_mapping: params[17],
          coordinators: params[18],
          expenditure: params[19],
          social_media_link: params[20],
          report_file_name: params[21],
          report_file_key: params[22],
          status: params[23],
          created_at: new Date('2026-12-17T12:00:00Z'),
        };
        rows.push(record);
        return [{ insertId: record.id }];
      }
      if (sql.includes('SELECT * FROM faculty_events WHERE id = ? AND UPPER(faculty_id) = ?')) {
        const found = rows.find((r) => r.id === params[0] && r.faculty_id.toUpperCase() === params[1]);
        return [found ? [found] : []];
      }
      if (sql.includes('UPDATE faculty_events')) {
        const id = params[21];
        const facultyId = params[22];
        const found = rows.find((r) => r.id === id && r.faculty_id.toUpperCase() === facultyId);
        if (found) {
          found.academic_year = params[0];
          found.category = params[1];
          found.title = params[2];
          found.program_date = params[3];
          found.from_date = params[4];
          found.to_date = params[5];
          found.total_days = params[6];
          found.resource_person_details = params[7];
          found.organizing_department = params[8];
          found.associated_department = params[9];
          found.student_count = params[10];
          found.faculty_count = params[11];
          found.external_participant_count = params[12];
          found.total_participants = params[13];
          found.po_mapping = params[14];
          found.coordinators = params[15];
          found.expenditure = params[16];
          found.social_media_link = params[17];
          found.report_file_name = params[18];
          found.report_file_key = params[19];
          found.status = params[20];
        }
        return [{ affectedRows: found ? 1 : 0 }];
      }
      if (sql.includes('SELECT * FROM faculty_events WHERE id = ?')) {
        const found = rows.find((r) => r.id === params[0]);
        return [found ? [found] : []];
      }
      if (sql.includes('FROM faculty_events') && sql.includes('WHERE UPPER(faculty_id) = ?')) {
        return [rows.filter((r) => r.faculty_id.toUpperCase() === params[0]).reverse()];
      }
      if (sql.includes('SELECT id, report_file_key FROM faculty_events')) {
        const found = rows.find((r) => r.id === params[0] && r.faculty_id.toUpperCase() === params[1]);
        return [found ? [found] : []];
      }
      if (sql.includes('DELETE FROM faculty_events')) {
        const idx = rows.findIndex((r) => r.id === params[0] && r.faculty_id.toUpperCase() === params[1]);
        if (idx >= 0) rows.splice(idx, 1);
        return [{ affectedRows: idx >= 0 ? 1 : 0 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const localFiles = {
    async save(buffer, folder, mime) {
      const key = `local/${folder}/mock-report.pdf`;
      savedFiles.push({ key, folder, mime, size: buffer.length });
      return key;
    },
    url(key) {
      return `http://localhost:5000/api/uploads/file?token=${encodeURIComponent(key)}`;
    },
    async remove(key) {
      removedKeys.push(key);
    },
  };

  const exports = {};
  const deps = {
    '../config/db': db,
    '../services/localFiles': localFiles,
    '../services/facultyEventsSchema': require('../services/facultyEventsSchema'),
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'facultyEventsController.js'), 'utf8'),
    { exports, require: (name) => deps[name], console: { error() {} } },
  );

  return { exports, rows, savedFiles, removedKeys };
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

test('createFacultyEvent validates required fields, stores event + report file, and lists faculty events', async () => {
  const { exports, rows, savedFiles } = loadController();

  const missingTypeRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: { title: 'AI Seminar', programDate: '2026-12-20' },
    },
    missingTypeRes,
  );
  assert.equal(missingTypeRes.statusCode, 400);

  const createRes = makeRes();
  const localUploads = [];
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      localUploads,
      body: {
        academicYear: '2026-27',
        category: 'Workshop',
        title: 'Embedded AI Hands-on',
        programDate: '2026-12-20',
        resourcePersonDetails: 'Dr. Rao, IISc',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Computer Science & Engineering',
        studentCount: '45',
        facultyCount: '5',
        externalParticipantCount: '10',
        poMapping: 'PO1, PO3',
        coordinators: 'Mr. nikhil',
        expenditure: '5000',
        socialMediaLink: 'https://ajiet.edu.in/event',
      },
      file: {
        originalname: 'report.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 mock'),
      },
    },
    createRes,
  );

  assert.equal(createRes.statusCode, 201);
  assert.equal(createRes.body.event.title, 'Embedded AI Hands-on');
  assert.equal(createRes.body.event.category, 'Workshop');
  assert.equal(createRes.body.event.participants, 60);
  assert.equal(createRes.body.event.facultyDepartment, 'Electronics & Communication Engineering');
  assert.equal(savedFiles.length, 1);
  assert.equal(localUploads.length, 1);
  assert.ok(createRes.body.event.reportFileUrl.includes('/api/uploads/file'));

  const listRes = makeRes();
  await exports.listFacultyEvents({ user: { role: 'faculty', username: 'EC0001' }, query: {} }, listRes);
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.events.length, 1);
  assert.equal(rows.length, 1);
});

test('deleteFacultyEvent removes owned event and uploaded file, rejecting non-owners', async () => {
  const { exports, rows, removedKeys } = loadController();

  const createRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: {
        category: 'FDP',
        title: 'VLSI Bootcamp',
        programDate: '2026-12-22',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
      },
      file: {
        originalname: 'fdp.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 mock'),
      },
    },
    createRes,
  );
  const id = createRes.body.event.id;

  const wrongOwnerRes = makeRes();
  await exports.deleteFacultyEvent(
    { user: { role: 'faculty', username: 'EC9999' }, params: { id: String(id) } },
    wrongOwnerRes,
  );
  assert.equal(wrongOwnerRes.statusCode, 404);
  assert.equal(rows.length, 1);

  const deleteRes = makeRes();
  await exports.deleteFacultyEvent(
    { user: { role: 'faculty', username: 'EC0001' }, params: { id: String(id) } },
    deleteRes,
  );
  assert.equal(deleteRes.statusCode, 200);
  assert.equal(rows.length, 0);
  assert.equal(removedKeys.length, 1);
});

test('updateFacultyEvent updates owned event fields and handles report retention/replacement', async () => {
  const { exports, removedKeys } = loadController();

  const createRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: {
        category: 'Workshop',
        title: 'AI Talk',
        programDate: '2026-12-20',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
        studentCount: '30',
      },
      file: {
        originalname: 'old.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 old'),
      },
    },
    createRes,
  );
  const id = createRes.body.event.id;

  const wrongOwnerUpdate = makeRes();
  await exports.updateFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC9999' },
      params: { id: String(id) },
      body: {
        category: 'Conference',
        title: 'Hacked',
        programDate: '2026-12-21',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
      },
    },
    wrongOwnerUpdate,
  );
  assert.equal(wrongOwnerUpdate.statusCode, 404);

  const updateRes = makeRes();
  await exports.updateFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      params: { id: String(id) },
      body: {
        category: 'Tech Talk',
        title: 'Embedded AI Summit',
        programDate: '2026-12-21',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Computer Science & Engineering',
        studentCount: '40',
        facultyCount: '6',
      },
    },
    updateRes,
  );
  assert.equal(updateRes.statusCode, 200);
  assert.equal(updateRes.body.event.title, 'Embedded AI Summit');
  assert.equal(updateRes.body.event.category, 'Tech Talk');
  assert.equal(updateRes.body.event.participants, 46);
  assert.equal(updateRes.body.event.reportFileName, 'old.pdf');

  const removeReportRes = makeRes();
  await exports.updateFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      params: { id: String(id) },
      body: {
        category: 'Tech Talk',
        title: 'Embedded AI Summit',
        programDate: '2026-12-21',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Computer Science & Engineering',
        removeReport: 'true',
      },
    },
    removeReportRes,
  );
  assert.equal(removeReportRes.statusCode, 200);
  assert.equal(removeReportRes.body.event.reportFileName, '');
  assert.equal(removeReportRes.body.event.reportFileUrl, '');
  assert.equal(removedKeys.length, 1);
});

test('event date range calculates totalDays (1 when only fromDate given, inclusive when toDate given) and rejects inverted ranges', async () => {
  const { exports } = loadController();

  const singleDayRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: {
        category: 'Workshop',
        title: 'One Day Workshop',
        fromDate: '2026-12-17',
        toDate: '',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
      },
    },
    singleDayRes,
  );
  assert.equal(singleDayRes.statusCode, 201);
  assert.equal(singleDayRes.body.event.fromDate, '2026-12-17');
  assert.equal(singleDayRes.body.event.toDate, '');
  assert.equal(singleDayRes.body.event.totalDays, 1);

  const multiDayRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: {
        category: 'FDP',
        title: 'Three Day FDP',
        fromDate: '2026-12-17',
        toDate: '2026-12-19',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
      },
    },
    multiDayRes,
  );
  assert.equal(multiDayRes.statusCode, 201);
  assert.equal(multiDayRes.body.event.totalDays, 3);
  assert.equal(multiDayRes.body.event.dates, '2026-12-17 to 2026-12-19');

  const invertedRes = makeRes();
  await exports.createFacultyEvent(
    {
      user: { role: 'faculty', username: 'EC0001' },
      body: {
        category: 'FDP',
        title: 'Invalid Range',
        fromDate: '2026-12-19',
        toDate: '2026-12-17',
        organizingDepartment: 'Electronics & Communication Engineering',
        associatedDepartment: 'Electronics & Communication Engineering',
      },
    },
    invertedRes,
  );
  assert.equal(invertedRes.statusCode, 400);
});

test('custom event departments can be added once and listed dynamically', async () => {
  const { exports } = loadController();

  const addRes = makeRes();
  await exports.addEventDepartment(
    { user: { role: 'faculty', username: 'EC0001' }, body: { name: '  Robotics   Club ' } },
    addRes,
  );
  assert.equal(addRes.statusCode, 201);
  assert.equal(addRes.body.name, 'Robotics Club');

  const dupRes = makeRes();
  await exports.addEventDepartment(
    { user: { role: 'faculty', username: 'EC0001' }, body: { name: 'robotics club' } },
    dupRes,
  );
  assert.equal(dupRes.statusCode, 200);
  assert.equal(dupRes.body.alreadyExists, true);

  const listRes = makeRes();
  await exports.listEventDepartments({ user: { role: 'faculty', username: 'EC0001' } }, listRes);
  assert.equal(listRes.statusCode, 200);
  assert.deepEqual(listRes.body.departments, ['Robotics Club']);
});
