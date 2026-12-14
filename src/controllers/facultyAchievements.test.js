const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function buildAchievementsController() {
  const pubRows = [];
  const patentRows = [];
  const db = {
    query: async (sql, params) => {
      if (sql.startsWith('SHOW COLUMNS')) {
        return [[{ Field: 'document_name' }, { Field: 'document_data' }]];
      }
      if (sql.startsWith('CREATE TABLE')) return [[]];
      if (sql.includes('INSERT INTO faculty_publications')) {
        const id = pubRows.length + 1;
        pubRows.push({
          id,
          faculty_id: params[0],
          academic_year: params[1],
          author: params[2],
          co_author: params[3],
          title_of_paper: params[4],
          journal_conference_name: params[5],
          national_or_international: params[6],
          publication_type: params[7],
          issn_isbn: params[8],
          doi_link: params[9],
          indexing: params[10],
          q_factor: params[11],
          citations: params[12],
          year: params[13],
          document_name: params[14],
          document_data: params[15],
        });
        return [{ insertId: id }];
      }
      if (sql.includes('INSERT INTO faculty_patents')) {
        const id = patentRows.length + 1;
        patentRows.push({
          id,
          faculty_id: params[0],
          academic_year: params[1],
          applicant_name: params[2],
          co_applicant_name: params[3],
          title: params[4],
          application_number: params[5],
          filed_date: params[6],
          published_date: params[7],
          status: params[8],
          patent_type: params[9],
          certificate_name: params[10],
          document_data: params[11],
        });
        return [{ insertId: id }];
      }
      if (sql.includes('SELECT * FROM faculty_publications WHERE id = ?')) {
        return [pubRows.filter((r) => r.id === params[0])];
      }
      if (sql.includes('SELECT * FROM faculty_patents WHERE id = ?')) {
        return [patentRows.filter((r) => r.id === params[0])];
      }
      if (sql.includes('FROM faculty_publications') && sql.includes('LIMIT 1')) {
        const row = pubRows.find((r) => r.id === params[0]);
        return [row ? [{ faculty_id: row.faculty_id, document_name: row.document_name, document_data: row.document_data }] : []];
      }
      if (sql.includes('SELECT * FROM faculty_publications')) return [pubRows];
      if (sql.includes('SELECT * FROM faculty_patents')) return [patentRows];
      if (sql.includes('SELECT * FROM faculty_')) return [[]];
      return [[]];
    },
  };

  const exports = {};
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'facultyAchievementsController.js'), 'utf8'),
    { exports, require: (name) => (name === '../config/db' ? db : require(name)), console },
  );
  return { exports };
}

function makeRes() {
  return {
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('achievement document upload persists document_data and serves it via getAchievementDocument', async (t) => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ajiet-achievement-'));
  process.env.UPLOAD_DIR = root;
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const { exports } = buildAchievementsController();
  const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=';

  const badRes = makeRes();
  await exports.addPublication({
    body: {
      facultyId: 'EC0001',
      titleOfPaper: 'Bad Upload',
      journalConferenceName: 'IEEE',
      author: 'Dr. Test',
      documentName: 'bad.exe',
      documentData: 'data:application/x-msdownload;base64,AAAA',
    },
  }, badRes);
  assert.equal(badRes.code, 400);

  const okRes = makeRes();
  await exports.addPublication({
    body: {
      facultyId: 'EC0001',
      titleOfPaper: 'Signal Processing Survey',
      journalConferenceName: 'IEEE Access',
      author: 'Dr. Nikhil',
      documentName: 'test_image_11.jpg',
      documentData: sampleDataUrl,
    },
  }, okRes);
  assert.equal(okRes.code, 201);
  assert.equal(okRes.body.publication.documentName, 'test_image_11.jpg');
  assert.equal(okRes.body.publication.hasDocument, true);
  assert.equal(okRes.body.publication.documentData, undefined);

  const deniedRes = makeRes();
  await exports.getAchievementDocument({
    params: { section: 'publications', id: 'PUB-1' },
    user: { role: 'faculty', username: 'EC0002' },
  }, deniedRes);
  assert.equal(deniedRes.code, 403);

  const docRes = makeRes();
  await exports.getAchievementDocument({
    params: { section: 'publications', id: 'PUB-1' },
    user: { role: 'faculty', username: 'EC0001' },
  }, docRes);
  assert.equal(docRes.code, 200);
  assert.equal(docRes.body.documentName, 'test_image_11.jpg');
  assert.equal(docRes.body.documentData, 'data:image/jpeg;base64,' + Buffer.from(sampleDataUrl.split(',')[1], 'base64').toString('base64'));
  assert.equal(fs.readdirSync(path.join(root, 'faculty/achievements')).length, 1);
});
