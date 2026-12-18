const localFiles = require("../services/localFiles");
const db = require("../config/db");

function buildDocumentUrl(documentData) {
  if (!documentData || !String(documentData).startsWith("local/")) return null;
  try {
    return localFiles.url(documentData, false, "30d");
  } catch {
    return null;
  }
}

// Helper to format publication row to frontend camelCase
function formatPublication(row) {
  return {
    id: `PUB-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    author: row.author,
    coAuthor: row.co_author || "",
    titleOfPaper: row.title_of_paper,
    journalConferenceName: row.journal_conference_name,
    nationalOrInternational: row.national_or_international || "International",
    publicationType: row.publication_type || "Journal",
    issnIsbn: row.issn_isbn || "",
    doiLink: row.doi_link || "",
    indexing: row.indexing || "Scopus",
    qFactor: row.q_factor || "Q1",
    citations: Number(row.citations) || 0,
    isStarredCitation: Boolean(row.is_starred_citation),
    year: row.year
      ? Number(row.year)
      : row.created_at
        ? new Date(row.created_at).getFullYear()
        : 2025,
    publicationDate:
      row.publication_date instanceof Date
        ? `${row.publication_date.getFullYear()}-${String(row.publication_date.getMonth() + 1).padStart(2, "0")}-${String(row.publication_date.getDate()).padStart(2, "0")}`
        : row.publication_date || "",
    documentName: row.document_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

// Helper to format patent row
function formatPatent(row) {
  return {
    id: `PAT-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    applicantName: row.applicant_name,
    coApplicantName: row.co_applicant_name || "",
    title: row.title,
    applicationNumber: row.application_number,
    filedDate: row.filed_date || "",
    publishedDate: row.published_date || "",
    status: row.status || "Published",
    patentType: row.patent_type || "Utility",
    certificateName: row.certificate_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

// Helper to format funding row
function formatFunding(row) {
  return {
    id: `FUND-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    submissionDate: row.submission_date || "",
    projectTitle: row.project_title,
    pi: row.pi,
    coPi: row.co_pi || "",
    agency: row.agency,
    fundAmount: row.fund_amount,
    status: row.status || "Submitted",
    documentName: row.document_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

// Helper to format research row
function formatResearch(row) {
  return {
    id: `RES-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    category: row.category || "PhD Scholar",
    candidateName: row.scholar_name,
    scholarName: row.scholar_name,
    usn: row.usn || "",
    researchTitle: row.research_area,
    researchArea: row.research_area,
    researchDate: row.research_date || row.year || "",
    year: row.year || "",
    status: row.status || "Course Work Completion",
    documentName: row.document_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

// Helper to format award row
function formatAward(row) {
  return {
    id: `AWD-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    awardName: row.award_title,
    awardTitle: row.award_title,
    awardAgency: row.conferring_body,
    conferringBody: row.conferring_body,
    description: row.description || "",
    awardDate: row.award_date || "",
    recognitionLevel: row.recognition_level || "National",
    certificateName: row.certificate_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

// Helper to compute inclusive day count from YYYY-MM-DD dates
function computeInclusiveDays(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const [fy, fm, fd] = String(fromDate).split("-").map(Number);
  const [ty, tm, td] = String(toDate).split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return null;
  const diffMs = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  if (diffMs < 0) return null;
  return Math.floor(diffMs / 86400000) + 1;
}

// Helper to format workshop row
function formatWorkshop(row) {
  return {
    id: `WS-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    workshopTitle: row.workshop_title,
    role: row.role || "Participant",
    conductedBy: row.organizing_institute,
    organizingInstitute: row.organizing_institute,
    fromDate: row.from_date || "",
    toDate: row.to_date || "",
    totalDays: row.total_days != null ? Number(row.total_days) : null,
    durationDates: row.duration_dates || "",
    audience: row.audience || "",
    certificateName: row.certificate_name || "",
    createdAt: row.created_at,
  };
}

// Helper to format FDP row
function formatFdp(row) {
  return {
    id: `FDP-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026-27",
    fdpTitle: row.fdp_title,
    fdpType: row.fdp_type || "ATAL",
    conductedBy: row.organizing_institute,
    organizingInstitute: row.organizing_institute,
    fromDate: row.from_date || "",
    toDate: row.to_date || "",
    totalDays: row.total_days != null ? Number(row.total_days) : null,
    durationDates: row.duration_dates || "",
    status: row.status || "Certified",
    certificateName: row.certificate_name || "",
    createdAt: row.created_at,
  };
}

// Helper to format University Responsibility row
function formatUniversityResponsibility(row) {
  return {
    id: `UR-${row.id}`,
    dbId: row.id,
    facultyId: row.faculty_id,
    academicYear: row.academic_year || "2026",
    responsibility: row.responsibility || "",
    fromDate: row.from_date || "",
    toDate: row.to_date || "",
    documentName: row.document_name || "",
    hasDocument: Boolean(row.document_data),
    documentUrl: buildDocumentUrl(row.document_data),
    createdAt: row.created_at,
  };
}

const ACHIEVEMENT_DOCUMENT_SECTIONS = {
  publications: {
    table: "faculty_publications",
    afterColumn: "year",
    nameColumn: "document_name",
    prefix: /^PUB-/,
  },
  patents: {
    table: "faculty_patents",
    afterColumn: "patent_type",
    nameColumn: "certificate_name",
    prefix: /^PAT-/,
  },
  funding: {
    table: "faculty_funding",
    afterColumn: "status",
    nameColumn: "document_name",
    prefix: /^FUND-/,
  },
  research: {
    table: "faculty_research",
    afterColumn: "status",
    nameColumn: "document_name",
    prefix: /^RES-/,
  },
  awards: {
    table: "faculty_awards",
    afterColumn: "recognition_level",
    nameColumn: "certificate_name",
    prefix: /^AWD-/,
  },
  "university-responsibilities": {
    table: "faculty_university_responsibilities",
    afterColumn: "document_name",
    nameColumn: "document_name",
    prefix: /^UR-/,
  },
};

const MAX_DOCUMENT_DATA_CHARS = 4.5 * 1024 * 1024;
const ALLOWED_DOCUMENT_DATA_URL =
  /^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,[A-Za-z0-9+/=]+$/i;

async function normalizeAchievementDocumentData(rawValue, req) {
  if (rawValue === undefined || rawValue === null || rawValue === "") return "";
  if (typeof rawValue !== "string") {
    throw Object.assign(new Error("Invalid achievement document payload."), {
      status: 400,
    });
  }
  const trimmed = rawValue.trim();
  if (!trimmed) return "";
  if (trimmed.length > MAX_DOCUMENT_DATA_CHARS) {
    throw Object.assign(
      new Error("Uploaded document exceeds the 2.5 MB limit."),
      { status: 400 },
    );
  }
  if (!ALLOWED_DOCUMENT_DATA_URL.test(trimmed)) {
    throw Object.assign(
      new Error(
        "Unsupported document format. Upload a JPEG, PNG, WebP, PDF, DOC, or DOCX file.",
      ),
      { status: 400 },
    );
  }
  return localFiles.saveDataUrl(trimmed, "faculty/achievements", req);
}

const ensuredDocumentColumns = new Set();
const ensuredDocumentDataTables = new Set();
let publicationDateColumnEnsured = false;

async function ensurePublicationDateColumn() {
  if (publicationDateColumnEnsured) return;
  const [cols] = await db.query(
    "SHOW COLUMNS FROM faculty_publications LIKE 'publication_date'",
  );
  if (cols.length === 0) {
    try {
      await db.query(
        "ALTER TABLE faculty_publications ADD COLUMN publication_date DATE NULL AFTER year",
      );
    } catch (error) {
      if (error.code !== "ER_DUP_FIELDNAME") throw error;
    }
  }
  publicationDateColumnEnsured = true;
}
let universityResponsibilityTableEnsured = false;

async function ensureUniversityResponsibilityTable() {
  if (!universityResponsibilityTableEnsured) {
    await db.query(`
      CREATE TABLE IF NOT EXISTS faculty_university_responsibilities (
        id INT AUTO_INCREMENT PRIMARY KEY,
        faculty_id VARCHAR(50) NOT NULL,
        academic_year VARCHAR(20) NOT NULL DEFAULT '2026',
        responsibility VARCHAR(255) NOT NULL,
        from_date VARCHAR(50) DEFAULT '',
        to_date VARCHAR(50) DEFAULT '',
        document_name VARCHAR(255) DEFAULT '',
        document_data MEDIUMTEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_fur_fac_year (faculty_id, academic_year)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    universityResponsibilityTableEnsured = true;
  }
  await ensureAchievementDocumentDataColumn(
    "faculty_university_responsibilities",
    "document_name",
  );
}

async function ensureAchievementDocumentDataColumn(tableName, afterColumn) {
  if (ensuredDocumentDataTables.has(tableName)) return;
  const [cols] = await db.query(
    `SHOW COLUMNS FROM ${tableName} LIKE 'document_data'`,
  );
  if (cols.length === 0) {
    try {
      await db.query(
        `ALTER TABLE ${tableName} ADD COLUMN document_data MEDIUMTEXT NULL AFTER ${afterColumn}`,
      );
    } catch (error) {
      if (error.code !== "ER_DUP_FIELDNAME") throw error;
    }
  }
  ensuredDocumentDataTables.add(tableName);
}

async function ensureAchievementDocumentColumn(tableName, afterColumn) {
  if (!ensuredDocumentColumns.has(tableName)) {
    const [cols] = await db.query(
      `SHOW COLUMNS FROM ${tableName} LIKE 'document_name'`,
    );
    if (cols.length === 0) {
      try {
        await db.query(
          `ALTER TABLE ${tableName} ADD COLUMN document_name VARCHAR(255) DEFAULT '' AFTER ${afterColumn}`,
        );
      } catch (error) {
        if (error.code !== "ER_DUP_FIELDNAME") throw error;
      }
    }
    ensuredDocumentColumns.add(tableName);
  }
  await ensureAchievementDocumentDataColumn(tableName, "document_name");
}

// Helper to resolve normalized faculty_id cleanly
function resolveFacultyId(req) {
  const raw =
    req.params?.faculty_id ||
    req.query?.faculty_id ||
    req.body?.facultyId ||
    req.user?.username ||
    "";
  return String(raw).trim().toUpperCase();
}

async function fetchFacultyAchievementsByFacultyId(facultyId) {
  await ensureAchievementDocumentColumn("faculty_publications", "year");
  await ensurePublicationDateColumn();
  await ensureAchievementDocumentDataColumn(
    "faculty_patents",
    "certificate_name",
  );
  await ensureAchievementDocumentDataColumn("faculty_funding", "document_name");
  await ensureAchievementDocumentColumn("faculty_research", "status");
  await ensureAchievementDocumentDataColumn(
    "faculty_awards",
    "certificate_name",
  );
  await ensureUniversityResponsibilityTable();

  const [pubs] = await db.query(
    `SELECT * FROM faculty_publications WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [patents] = await db.query(
    `SELECT * FROM faculty_patents WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [funding] = await db.query(
    `SELECT * FROM faculty_funding WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [research] = await db.query(
    `SELECT * FROM faculty_research WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [awards] = await db.query(
    `SELECT * FROM faculty_awards WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [workshops] = await db.query(
    `SELECT * FROM faculty_workshops WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [fdp] = await db.query(
    `SELECT * FROM faculty_fdp WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  const [universityResponsibilities] = await db.query(
    `SELECT * FROM faculty_university_responsibilities WHERE UPPER(faculty_id) = ? ORDER BY id DESC`,
    [facultyId],
  );

  return {
    publications: pubs.map(formatPublication),
    patents: patents.map(formatPatent),
    funding: funding.map(formatFunding),
    research: research.map(formatResearch),
    awards: awards.map(formatAward),
    workshops: workshops.map(formatWorkshop),
    fdp: fdp.map(formatFdp),
    universityResponsibilities: universityResponsibilities.map(
      formatUniversityResponsibility,
    ),
  };
}

exports.fetchFacultyAchievementsByFacultyId =
  fetchFacultyAchievementsByFacultyId;

// GET all achievements for a faculty
exports.getFacultyAchievements = async (req, res) => {
  try {
    const facultyId = resolveFacultyId(req);
    if (!facultyId) {
      return res
        .status(400)
        .json({ success: false, message: "Faculty ID is required." });
    }

    const achievements = await fetchFacultyAchievementsByFacultyId(facultyId);

    return res.json({
      success: true,
      facultyId,
      ...achievements,
    });
  } catch (error) {
    console.error("Error fetching faculty achievements:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to fetch faculty achievements",
        error: error.message,
      });
  }
};

// 1. ADD / DELETE PUBLICATION
exports.addPublication = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";

    if (!data.titleOfPaper || !data.journalConferenceName || !data.author) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Title of paper, Journal/Conference name, and Author are required.",
        });
    }

    const publicationDate = String(data.publicationDate || "").trim();
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(publicationDate)
      ? new Date(`${publicationDate}T00:00:00.000Z`)
      : null;
    if (
      !parsedDate ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== publicationDate
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Enter a valid publication date." });
    }

    await ensureAchievementDocumentColumn("faculty_publications", "year");
    await ensurePublicationDateColumn();

    const yearVal = parsedDate.getUTCFullYear();
    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_publications 
      (faculty_id, academic_year, author, co_author, title_of_paper, journal_conference_name, national_or_international, publication_type, issn_isbn, doi_link, indexing, q_factor, citations, year, publication_date, document_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        data.author.trim(),
        (data.coAuthor || "").trim(),
        data.titleOfPaper.trim(),
        data.journalConferenceName.trim(),
        data.nationalOrInternational || "International",
        data.publicationType || "Journal",
        (data.issnIsbn || "").trim(),
        (data.doiLink || "").trim(),
        data.indexing || "Scopus",
        data.qFactor || "Q1",
        data.citations ? parseInt(data.citations, 10) : 0,
        yearVal,
        publicationDate,
        (data.documentName || "").trim(),
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_publications WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Publication added successfully to database.",
      publication: formatPublication(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding publication:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save publication to database",
        error: error.message,
      });
  }
};

exports.deletePublication = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^PUB-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_publications WHERE id = ?",
      [dbId],
    );
    await db.query("DELETE FROM faculty_publications WHERE id = ?", [dbId]);
    await localFiles.remove(attachment?.document_data);
    return res.json({
      success: true,
      message: "Publication deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting publication:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete publication",
        error: error.message,
      });
  }
};

// 2. ADD / DELETE PATENT
exports.addPatent = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";

    if (!data.title || !data.applicantName || !data.applicationNumber) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Title, Applicant Name, and Application Number are required.",
        });
    }

    await ensureAchievementDocumentDataColumn(
      "faculty_patents",
      "certificate_name",
    );
    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_patents
      (faculty_id, academic_year, applicant_name, co_applicant_name, title, application_number, filed_date, published_date, status, patent_type, certificate_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        data.applicantName.trim(),
        (data.coApplicantName || "").trim(),
        data.title.trim(),
        data.applicationNumber.trim(),
        data.filedDate || null,
        data.publishedDate || null,
        data.status || "Published",
        data.patentType || "Utility",
        data.certificateName || "",
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_patents WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Patent registered successfully in database.",
      patent: formatPatent(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding patent:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save patent to database",
        error: error.message,
      });
  }
};

exports.deletePatent = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^PAT-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_patents WHERE id = ?",
      [dbId],
    );
    await db.query("DELETE FROM faculty_patents WHERE id = ?", [dbId]);
    await localFiles.remove(attachment?.document_data);
    return res.json({ success: true, message: "Patent deleted successfully." });
  } catch (error) {
    console.error("Error deleting patent:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete patent",
        error: error.message,
      });
  }
};

// 3. ADD / DELETE FUNDING
exports.addFunding = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";

    if (!data.projectTitle || !data.pi || !data.agency) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Project Title, PI, and Agency are required.",
        });
    }

    await ensureAchievementDocumentDataColumn(
      "faculty_funding",
      "document_name",
    );
    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_funding
      (faculty_id, academic_year, submission_date, project_title, pi, co_pi, agency, fund_amount, status, document_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        data.submissionDate || null,
        data.projectTitle.trim(),
        data.pi.trim(),
        (data.coPi || "").trim(),
        data.agency.trim(),
        String(data.fundAmount || "0"),
        data.status || "Submitted",
        data.documentName || "",
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_funding WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Funding record saved successfully in database.",
      funding: formatFunding(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding funding:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save funding to database",
        error: error.message,
      });
  }
};

exports.deleteFunding = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^FUND-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_funding WHERE id = ?",
      [dbId],
    );
    await db.query("DELETE FROM faculty_funding WHERE id = ?", [dbId]);
    await localFiles.remove(attachment?.document_data);
    return res.json({
      success: true,
      message: "Funding record deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting funding:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete funding record",
        error: error.message,
      });
  }
};

// 4. ADD / DELETE RESEARCH
exports.addResearch = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";
    const candidateName = (data.candidateName || data.scholarName || "").trim();
    const researchTitle = (
      data.researchTitle ||
      data.researchArea ||
      ""
    ).trim();
    const researchDate = (data.researchDate || data.date || "").trim();
    const yearVal =
      data.year ||
      (researchDate
        ? researchDate.split("-")[0]
        : String(new Date().getFullYear()));

    if (!candidateName || !researchTitle) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Candidate Name and Research Title are required.",
        });
    }

    await ensureAchievementDocumentColumn("faculty_research", "status");
    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_research
      (faculty_id, academic_year, category, scholar_name, usn, research_area, research_date, year, status, document_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        data.category || "PhD Scholar",
        candidateName,
        (data.usn || "").trim(),
        researchTitle,
        researchDate,
        yearVal,
        data.status || "Course Work Completion",
        (data.documentName || "").trim(),
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_research WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Research record saved in database.",
      research: formatResearch(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding research:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save research record to database",
        error: error.message,
      });
  }
};

exports.deleteResearch = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^RES-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_research WHERE id = ?",
      [dbId],
    );
    await db.query("DELETE FROM faculty_research WHERE id = ?", [dbId]);
    await localFiles.remove(attachment?.document_data);
    return res.json({
      success: true,
      message: "Research record deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting research:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete research record",
        error: error.message,
      });
  }
};

// 5. ADD / DELETE AWARDS
exports.addAward = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";
    const awardTitle = (data.awardName || data.awardTitle || "").trim();
    const conferringBody = (
      data.awardAgency ||
      data.conferringBody ||
      ""
    ).trim();

    if (!awardTitle || !conferringBody) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Name of the Award and Award Agency are required.",
        });
    }

    await ensureAchievementDocumentDataColumn(
      "faculty_awards",
      "certificate_name",
    );
    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_awards
      (faculty_id, academic_year, award_title, conferring_body, description, award_date, recognition_level, certificate_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        awardTitle,
        conferringBody,
        (data.description || "").trim(),
        (data.awardDate || "").trim(),
        data.recognitionLevel || "National",
        (data.certificateName || "").trim(),
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_awards WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Award added successfully to database.",
      award: formatAward(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding award:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save award to database",
        error: error.message,
      });
  }
};

exports.deleteAward = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^AWD-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_awards WHERE id = ?",
      [dbId],
    );
    await db.query("DELETE FROM faculty_awards WHERE id = ?", [dbId]);
    await localFiles.remove(attachment?.document_data);
    return res.json({ success: true, message: "Award deleted successfully." });
  } catch (error) {
    console.error("Error deleting award:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete award",
        error: error.message,
      });
  }
};

// 6. ADD / DELETE WORKSHOP
exports.addWorkshop = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";
    const workshopTitle = (data.workshopTitle || "").trim();
    const conductedBy = (
      data.conductedBy ||
      data.organizingInstitute ||
      ""
    ).trim();
    const fromDate = (data.fromDate || "").trim();
    const toDate = (data.toDate || "").trim();
    const computedDays =
      data.totalDays !== undefined &&
      data.totalDays !== "" &&
      data.totalDays !== null
        ? parseInt(data.totalDays, 10)
        : computeInclusiveDays(fromDate, toDate);

    if (!workshopTitle || !conductedBy) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Workshop title and Conducted By are required.",
        });
    }

    const durationDates =
      data.durationDates ||
      (fromDate && toDate
        ? `${fromDate} to ${toDate}${computedDays ? ` (${computedDays} ${computedDays === 1 ? "Day" : "Days"})` : ""}`
        : computedDays
          ? `${computedDays} ${computedDays === 1 ? "Day" : "Days"}`
          : "1 Day");

    const [result] = await db.query(
      `
      INSERT INTO faculty_workshops
      (faculty_id, academic_year, workshop_title, role, organizing_institute, from_date, to_date, total_days, duration_dates, audience, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        workshopTitle,
        data.role || "Participant",
        conductedBy,
        fromDate,
        toDate,
        Number.isFinite(computedDays) ? computedDays : null,
        durationDates,
        data.audience || "",
        data.certificateName || "",
      ],
    );

    const [newRow] = await db.query(
      "SELECT * FROM faculty_workshops WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "Workshop record added successfully to database.",
      workshop: formatWorkshop(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding workshop:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to save workshop to database",
        error: error.message,
      });
  }
};

exports.deleteWorkshop = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^WS-/, ""), 10);
    await db.query("DELETE FROM faculty_workshops WHERE id = ?", [dbId]);
    return res.json({
      success: true,
      message: "Workshop record deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting workshop:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete workshop",
        error: error.message,
      });
  }
};

// 7. ADD / DELETE FDP
exports.addFdp = async (req, res) => {
  try {
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";
    const fdpTitle = (data.fdpTitle || "").trim();
    const conductedBy = (
      data.conductedBy ||
      data.organizingInstitute ||
      ""
    ).trim();
    const fromDate = (data.fromDate || "").trim();
    const toDate = (data.toDate || "").trim();
    const computedDays =
      data.totalDays !== undefined &&
      data.totalDays !== "" &&
      data.totalDays !== null
        ? parseInt(data.totalDays, 10)
        : computeInclusiveDays(fromDate, toDate);

    if (!fdpTitle || !conductedBy) {
      return res
        .status(400)
        .json({
          success: false,
          message: "FDP title and Conducted By are required.",
        });
    }

    const durationDates =
      data.durationDates ||
      (fromDate && toDate
        ? `${fromDate} to ${toDate}${computedDays ? ` (${computedDays} ${computedDays === 1 ? "Day" : "Days"})` : ""}`
        : computedDays
          ? `${computedDays} ${computedDays === 1 ? "Day" : "Days"}`
          : "1 Day");

    const [result] = await db.query(
      `
      INSERT INTO faculty_fdp
      (faculty_id, academic_year, fdp_title, fdp_type, organizing_institute, from_date, to_date, total_days, duration_dates, status, certificate_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || "2026-27",
        fdpTitle,
        data.fdpType || "ATAL",
        conductedBy,
        fromDate,
        toDate,
        Number.isFinite(computedDays) ? computedDays : null,
        durationDates,
        data.status || "Certified",
        data.certificateName || "",
      ],
    );

    const [newRow] = await db.query("SELECT * FROM faculty_fdp WHERE id = ?", [
      result.insertId,
    ]);
    return res.status(201).json({
      success: true,
      message: "FDP record added successfully to database.",
      fdp: formatFdp(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding FDP:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to save FDP to database",
        error: error.message,
      });
  }
};

exports.deleteFdp = async (req, res) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(rawId.replace(/^FDP-/, ""), 10);
    await db.query("DELETE FROM faculty_fdp WHERE id = ?", [dbId]);
    return res.json({
      success: true,
      message: "FDP record deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting FDP:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete FDP record",
        error: error.message,
      });
  }
};

// 8. ADD / DELETE UNIVERSITY RESPONSIBILITY
exports.addUniversityResponsibility = async (req, res) => {
  try {
    await ensureUniversityResponsibilityTable();
    const data = req.body;
    const facultyId = resolveFacultyId(req) || "DEFAULT";
    const responsibility = (data.responsibility || "").trim();
    const fromDate = (data.fromDate || "").trim();
    const toDate = (data.toDate || "").trim();

    if (!responsibility) {
      return res
        .status(400)
        .json({ success: false, message: "Responsibility is required." });
    }
    if (!fromDate || !toDate) {
      return res
        .status(400)
        .json({
          success: false,
          message: "From Date and To Date are required.",
        });
    }

    const documentData = await normalizeAchievementDocumentData(
      data.documentData,
      req,
    );

    const [result] = await db.query(
      `
      INSERT INTO faculty_university_responsibilities
      (faculty_id, academic_year, responsibility, from_date, to_date, document_name, document_data)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      [
        facultyId,
        data.academicYear || String(new Date().getFullYear()),
        responsibility,
        fromDate,
        toDate,
        (data.documentName || "").trim(),
        documentData || null,
      ],
    );
    if (req.localUploads)
      req.localUploads = req.localUploads.filter((key) => key !== documentData);

    const [newRow] = await db.query(
      "SELECT * FROM faculty_university_responsibilities WHERE id = ?",
      [result.insertId],
    );
    return res.status(201).json({
      success: true,
      message: "University Responsibility saved to database.",
      universityResponsibility: formatUniversityResponsibility(newRow[0]),
    });
  } catch (error) {
    console.error("Error adding university responsibility:", error);
    return res
      .status(error.status || 500)
      .json({
        success: false,
        message: error.status
          ? error.message
          : "Failed to save university responsibility",
        error: error.message,
      });
  }
};

exports.getAchievementDocument = async (req, res) => {
  try {
    const section = String(req.params.section || "")
      .trim()
      .toLowerCase();
    const spec = ACHIEVEMENT_DOCUMENT_SECTIONS[section];
    if (!spec) {
      return res
        .status(400)
        .json({ success: false, message: "Unsupported achievement section." });
    }
    if (section === "university-responsibilities") {
      await ensureUniversityResponsibilityTable();
    } else if (spec.table === "faculty_publications") {
      await ensureAchievementDocumentColumn("faculty_publications", "year");
    } else if (spec.table === "faculty_research") {
      await ensureAchievementDocumentColumn("faculty_research", "status");
    } else {
      await ensureAchievementDocumentDataColumn(spec.table, spec.nameColumn);
    }

    const dbId = parseInt(
      String(req.params.id || "").replace(spec.prefix, ""),
      10,
    );
    if (!Number.isInteger(dbId) || dbId <= 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid achievement record ID." });
    }

    const [rows] = await db.query(
      `SELECT faculty_id, ${spec.nameColumn} AS document_name, document_data
       FROM ${spec.table}
       WHERE id = ?
       LIMIT 1`,
      [dbId],
    );
    if (rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Achievement record not found." });
    }

    const row = rows[0];
    if (
      req.user?.role &&
      !["faculty", "hod", "admin"].includes(String(req.user.role).toLowerCase())
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Access denied for this achievement document.",
        });
    }
    if (
      req.user?.role === "faculty" &&
      String(row.faculty_id || "")
        .trim()
        .toUpperCase() !==
        String(req.user.username || "")
          .trim()
          .toUpperCase()
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Access denied for this achievement document.",
        });
    }

    return res.json({
      success: true,
      documentName: row.document_name || "",
      documentData: await localFiles.dataUrl(row.document_data),
    });
  } catch (error) {
    console.error("Error loading achievement document:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to load achievement document.",
      });
  }
};

exports.deleteUniversityResponsibility = async (req, res) => {
  try {
    await ensureUniversityResponsibilityTable();
    const rawId = req.params.id;
    const dbId = parseInt(String(rawId).replace(/^UR-/, ""), 10);
    const [[attachment]] = await db.query(
      "SELECT document_data FROM faculty_university_responsibilities WHERE id = ?",
      [dbId],
    );
    await db.query(
      "DELETE FROM faculty_university_responsibilities WHERE id = ?",
      [dbId],
    );
    await localFiles.remove(attachment?.document_data);
    return res.json({
      success: true,
      message: "University Responsibility deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting university responsibility:", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete university responsibility",
        error: error.message,
      });
  }
};
