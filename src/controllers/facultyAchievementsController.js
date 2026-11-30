const db = require('../config/db');

// Helper to format publication row to frontend camelCase
function formatPublication(row) {
  return {
    id: `PUB-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    author: row.author,
    coAuthor: row.co_author || '',
    titleOfPaper: row.title_of_paper,
    journalConferenceName: row.journal_conference_name,
    nationalOrInternational: row.national_or_international || 'International',
    publicationType: row.publication_type || 'Journal',
    issnIsbn: row.issn_isbn || '',
    doiLink: row.doi_link || '',
    indexing: row.indexing || 'Scopus',
    qFactor: row.q_factor || 'Q1',
    citations: Number(row.citations) || 0,
    isStarredCitation: Boolean(row.is_starred_citation),
    year: row.year ? Number(row.year) : (row.created_at ? new Date(row.created_at).getFullYear() : 2025),
    createdAt: row.created_at
  };
}

// Helper to format patent row
function formatPatent(row) {
  return {
    id: `PAT-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    applicantName: row.applicant_name,
    coApplicantName: row.co_applicant_name || '',
    title: row.title,
    applicationNumber: row.application_number,
    filedDate: row.filed_date || '',
    publishedDate: row.published_date || '',
    status: row.status || 'Published',
    patentType: row.patent_type || 'Utility',
    certificateName: row.certificate_name || '',
    createdAt: row.created_at
  };
}

// Helper to format funding row
function formatFunding(row) {
  return {
    id: `FUND-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    submissionDate: row.submission_date || '',
    projectTitle: row.project_title,
    pi: row.pi,
    coPi: row.co_pi || '',
    agency: row.agency,
    fundAmount: row.fund_amount,
    status: row.status || 'Submitted',
    documentName: row.document_name || '',
    createdAt: row.created_at
  };
}

// Helper to format research row
function formatResearch(row) {
  return {
    id: `RES-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    category: row.category || 'PhD Scholar',
    scholarName: row.scholar_name,
    usn: row.usn || '',
    researchArea: row.research_area,
    year: row.year || '',
    status: row.status || 'Active',
    createdAt: row.created_at
  };
}

// Helper to format award row
function formatAward(row) {
  return {
    id: `AWD-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    awardTitle: row.award_title,
    conferringBody: row.conferring_body,
    description: row.description || '',
    awardDate: row.award_date || '',
    recognitionLevel: row.recognition_level || 'National',
    certificateName: row.certificate_name || '',
    createdAt: row.created_at
  };
}

// Helper to format workshop row
function formatWorkshop(row) {
  return {
    id: `WS-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    workshopTitle: row.workshop_title,
    role: row.role || 'Participant',
    organizingInstitute: row.organizing_institute,
    durationDates: row.duration_dates,
    audience: row.audience || '',
    certificateName: row.certificate_name || '',
    createdAt: row.created_at
  };
}

// Helper to format FDP row
function formatFdp(row) {
  return {
    id: `FDP-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || '2026-27',
    fdpTitle: row.fdp_title,
    fdpType: row.fdp_type || 'ATAL',
    organizingInstitute: row.organizing_institute,
    durationDates: row.duration_dates,
    status: row.status || 'Certified',
    certificateName: row.certificate_name || '',
    createdAt: row.created_at
  };
}

// GET all achievements for a faculty
exports.getFacultyAchievements = async (req, res) => {
  try {
    const facultyId = req.params.faculty_id || req.query.faculty_id || req.user?.username || 'DEFAULT';

    const [pubs] = await db.query(
      `SELECT * FROM faculty_publications WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [patents] = await db.query(
      `SELECT * FROM faculty_patents WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [funding] = await db.query(
      `SELECT * FROM faculty_funding WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [research] = await db.query(
      `SELECT * FROM faculty_research WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [awards] = await db.query(
      `SELECT * FROM faculty_awards WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [workshops] = await db.query(
      `SELECT * FROM faculty_workshops WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    const [fdp] = await db.query(
      `SELECT * FROM faculty_fdp WHERE faculty_id = ? OR faculty_id = 'ABCDEF1233' OR faculty_id = 'DEFAULT' ORDER BY id DESC`,
      [facultyId]
    );

    return res.json({
      success: true,
      facultyId,
      publications: pubs.map(formatPublication),
      patents: patents.map(formatPatent),
      funding: funding.map(formatFunding),
      research: research.map(formatResearch),
      awards: awards.map(formatAward),
      workshops: workshops.map(formatWorkshop),
      fdp: fdp.map(formatFdp)
    });
  } catch (error) {
    console.error('Error fetching faculty achievements:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch faculty achievements', error: error.message });
  }
};

// 1. ADD / DELETE PUBLICATION
exports.addPublication = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.titleOfPaper || !data.journalConferenceName || !data.author) {
      return res.status(400).json({ success: false, message: 'Title of paper, Journal/Conference name, and Author are required.' });
    }

    const yearVal = data.year ? parseInt(data.year, 10) : new Date().getFullYear();

    const [result] = await db.query(`
      INSERT INTO faculty_publications 
      (faculty_id, academic_year, author, co_author, title_of_paper, journal_conference_name, national_or_international, publication_type, issn_isbn, doi_link, indexing, q_factor, citations, year)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.author.trim(),
      (data.coAuthor || '').trim(),
      data.titleOfPaper.trim(),
      data.journalConferenceName.trim(),
      data.nationalOrInternational || 'International',
      data.publicationType || 'Journal',
      (data.issnIsbn || '').trim(),
      (data.doiLink || '').trim(),
      data.indexing || 'Scopus',
      data.qFactor || 'Q1',
      data.citations ? parseInt(data.citations, 10) : 0,
      yearVal
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_publications WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Publication added successfully to database.',
      publication: formatPublication(newRow[0])
    });
  } catch (error) {
    console.error('Error adding publication:', error);
    return res.status(500).json({ success: false, message: 'Failed to save publication to database', error: error.message });
  }
};

exports.deletePublication = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^PUB-/, ''), 10);
    await db.query('DELETE FROM faculty_publications WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Publication deleted successfully.' });
  } catch (error) {
    console.error('Error deleting publication:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete publication', error: error.message });
  }
};

// 2. ADD / DELETE PATENT
exports.addPatent = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.title || !data.applicantName || !data.applicationNumber) {
      return res.status(400).json({ success: false, message: 'Title, Applicant Name, and Application Number are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_patents
      (faculty_id, academic_year, applicant_name, co_applicant_name, title, application_number, filed_date, published_date, status, patent_type, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.applicantName.trim(),
      (data.coApplicantName || '').trim(),
      data.title.trim(),
      data.applicationNumber.trim(),
      data.filedDate || null,
      data.publishedDate || null,
      data.status || 'Published',
      data.patentType || 'Utility',
      data.certificateName || ''
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_patents WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Patent registered successfully in database.',
      patent: formatPatent(newRow[0])
    });
  } catch (error) {
    console.error('Error adding patent:', error);
    return res.status(500).json({ success: false, message: 'Failed to save patent to database', error: error.message });
  }
};

exports.deletePatent = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^PAT-/, ''), 10);
    await db.query('DELETE FROM faculty_patents WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Patent deleted successfully.' });
  } catch (error) {
    console.error('Error deleting patent:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete patent', error: error.message });
  }
};

// 3. ADD / DELETE FUNDING
exports.addFunding = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.projectTitle || !data.pi || !data.agency) {
      return res.status(400).json({ success: false, message: 'Project Title, PI, and Agency are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_funding
      (faculty_id, academic_year, submission_date, project_title, pi, co_pi, agency, fund_amount, status, document_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.submissionDate || null,
      data.projectTitle.trim(),
      data.pi.trim(),
      (data.coPi || '').trim(),
      data.agency.trim(),
      String(data.fundAmount || '0'),
      data.status || 'Submitted',
      data.documentName || ''
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_funding WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Funding record saved successfully in database.',
      funding: formatFunding(newRow[0])
    });
  } catch (error) {
    console.error('Error adding funding:', error);
    return res.status(500).json({ success: false, message: 'Failed to save funding to database', error: error.message });
  }
};

exports.deleteFunding = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^FUND-/, ''), 10);
    await db.query('DELETE FROM faculty_funding WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Funding record deleted successfully.' });
  } catch (error) {
    console.error('Error deleting funding:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete funding record', error: error.message });
  }
};

// 4. ADD / DELETE RESEARCH
exports.addResearch = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.scholarName || !data.researchArea) {
      return res.status(400).json({ success: false, message: 'Scholar/Domain name and Research Area are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_research
      (faculty_id, academic_year, category, scholar_name, usn, research_area, year, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.category || 'PhD Scholar',
      data.scholarName.trim(),
      (data.usn || '').trim(),
      data.researchArea.trim(),
      data.year || String(new Date().getFullYear()),
      data.status || 'Active'
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_research WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Research guidance / domain record saved in database.',
      research: formatResearch(newRow[0])
    });
  } catch (error) {
    console.error('Error adding research:', error);
    return res.status(500).json({ success: false, message: 'Failed to save research record to database', error: error.message });
  }
};

exports.deleteResearch = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^RES-/, ''), 10);
    await db.query('DELETE FROM faculty_research WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Research record deleted successfully.' });
  } catch (error) {
    console.error('Error deleting research:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete research record', error: error.message });
  }
};

// 5. ADD / DELETE AWARDS
exports.addAward = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.awardTitle || !data.conferringBody) {
      return res.status(400).json({ success: false, message: 'Award title and Conferring body are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_awards
      (faculty_id, academic_year, award_title, conferring_body, description, award_date, recognition_level, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.awardTitle.trim(),
      data.conferringBody.trim(),
      (data.description || '').trim(),
      data.awardDate || '',
      data.recognitionLevel || 'National',
      data.certificateName || ''
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_awards WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Honor / Award added successfully to database.',
      award: formatAward(newRow[0])
    });
  } catch (error) {
    console.error('Error adding award:', error);
    return res.status(500).json({ success: false, message: 'Failed to save award to database', error: error.message });
  }
};

exports.deleteAward = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^AWD-/, ''), 10);
    await db.query('DELETE FROM faculty_awards WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Award deleted successfully.' });
  } catch (error) {
    console.error('Error deleting award:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete award', error: error.message });
  }
};

// 6. ADD / DELETE WORKSHOP
exports.addWorkshop = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.workshopTitle || !data.organizingInstitute) {
      return res.status(400).json({ success: false, message: 'Workshop title and Organizing institute are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_workshops
      (faculty_id, academic_year, workshop_title, role, organizing_institute, duration_dates, audience, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.workshopTitle.trim(),
      data.role || 'Participant',
      data.organizingInstitute.trim(),
      data.durationDates || '1 Day',
      data.audience || '',
      data.certificateName || ''
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_workshops WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'Workshop record added successfully to database.',
      workshop: formatWorkshop(newRow[0])
    });
  } catch (error) {
    console.error('Error adding workshop:', error);
    return res.status(500).json({ success: false, message: 'Failed to save workshop to database', error: error.message });
  }
};

exports.deleteWorkshop = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^WS-/, ''), 10);
    await db.query('DELETE FROM faculty_workshops WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'Workshop record deleted successfully.' });
  } catch (error) {
    console.error('Error deleting workshop:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete workshop', error: error.message });
  }
};

// 7. ADD / DELETE FDP
exports.addFdp = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = data.facultyId || req.user?.username || 'DEFAULT';

    if (!data.fdpTitle || !data.organizingInstitute) {
      return res.status(400).json({ success: false, message: 'FDP title and Organizing institute are required.' });
    }

    const [result] = await db.query(`
      INSERT INTO faculty_fdp
      (faculty_id, academic_year, fdp_title, fdp_type, organizing_institute, duration_dates, status, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      facultyId,
      data.academicYear || '2026-27',
      data.fdpTitle.trim(),
      data.fdpType || 'ATAL',
      data.organizingInstitute.trim(),
      data.durationDates || '5 Days',
      data.status || 'Certified',
      data.certificateName || ''
    ]);

    const [newRow] = await db.query('SELECT * FROM faculty_fdp WHERE id = ?', [result.insertId]);
    return res.status(201).json({
      success: true,
      message: 'FDP record added successfully to database.',
      fdp: formatFdp(newRow[0])
    });
  } catch (error) {
    console.error('Error adding FDP:', error);
    return res.status(500).json({ success: false, message: 'Failed to save FDP to database', error: error.message });
  }
};

exports.deleteFdp = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^FDP-/, ''), 10);
    await db.query('DELETE FROM faculty_fdp WHERE id = ?', [dbId]);
    return res.json({ success: true, message: 'FDP record deleted successfully.' });
  } catch (error) {
    console.error('Error deleting FDP:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete FDP record', error: error.message });
  }
};
