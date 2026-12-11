const cloudinary = require("cloudinary").v2;
const { randomUUID, createHash } = require("node:crypto");
const { extractCisFile, VERSION } = require("./cisExtraction");
const { buildCisDocx, validateDocx } = require("./cisDocx");
const validId = (id) => {
  if (!Number.isSafeInteger(Number(id)) || Number(id) < 1)
    throw Object.assign(Error("Select a valid CIS record."), { status: 400 });
};
const fail = (m, s = 400) => Object.assign(Error(m), { status: s });
const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
function createCisWorkflow(
  db,
  storage,
  { extractFile = extractCisFile, env = process.env } = {},
) {
  const allowsMismatchedSyllabus = () => env.NODE_ENV === "development";
  const mismatched = (content, subject) =>
    Boolean(
      content?.subjectCode &&
      content.subjectCode.toUpperCase() !== subject.subject_code.toUpperCase(),
    );
  let ready;
  const extracting = new Map();
  async function extract(file) {
    const key = createHash("sha256").update(file.buffer).digest("hex");
    if (!extracting.has(key))
      extracting.set(
        key,
        extractFile(file).finally(() => extracting.delete(key)),
      );
    return extracting.get(key);
  }
  async function readSource(source) {
    if (storage?.read) return storage.read(parse(source.asset_json));
    configure();
    const url = cloudinary.utils.private_download_url(
      parse(source.asset_json).publicId,
      "",
      {
        resource_type: "raw",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 300,
      },
    );
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (
      !response.ok ||
      Number(response.headers.get("content-length")) > 5 * 1024 * 1024
    )
      throw fail(
        "Unable to retrieve the saved syllabus. Please attach it again.",
        502,
      );
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 5 * 1024 * 1024)
      throw fail("The saved syllabus exceeds 5 MB.");
    return buffer;
  }
  function ensure() {
    return (ready ||= db
      .query(
        "CREATE TABLE IF NOT EXISTS cis_sources (allocation_id INT PRIMARY KEY, faculty_id VARCHAR(50) NOT NULL, asset_json LONGTEXT NOT NULL, content_json LONGTEXT NOT NULL, original_name VARCHAR(255), updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)",
      )
      .then(() =>
        db.query(
          "CREATE TABLE IF NOT EXISTS cis_submissions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, allocation_id INT NOT NULL, faculty_id VARCHAR(50) NOT NULL, dept_code VARCHAR(30) NOT NULL, revision INT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'Submitted', context_json LONGTEXT NOT NULL, asset_json LONGTEXT NOT NULL, original_name VARCHAR(255) NOT NULL, remarks VARCHAR(2000) NOT NULL DEFAULT '', reviewed_by VARCHAR(50), submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, reviewed_at DATETIME, UNIQUE KEY uq_cis_revision (allocation_id, revision))",
        ),
      )
      .then(() =>
        db.query(
          "CREATE TABLE IF NOT EXISTS cis_notifications (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, faculty_id VARCHAR(50) NOT NULL, submission_id BIGINT UNSIGNED NOT NULL UNIQUE, decision VARCHAR(20), context_json LONGTEXT NOT NULL, remarks VARCHAR(2000), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, read_at DATETIME)",
        ),
      )
      .catch((e) => {
        ready = null;
        throw e;
      }));
  }
  function configure() {
    const e = process.env;
    if (
      !e.cloudinary_cloud_name ||
      !e.cloudinary_api_key ||
      !e.cloudinary_api_secret
    )
      throw fail("Document storage is not configured.", 503);
    cloudinary.config({
      cloud_name: e.cloudinary_cloud_name,
      api_key: e.cloudinary_api_key,
      api_secret: e.cloudinary_api_secret,
      secure: true,
    });
  }
  async function upload(file, folder) {
    if (storage) return storage.upload(file, folder);
    configure();
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id:
            "ajiet-erp/cis/" +
            folder +
            "/" +
            randomUUID() +
            (/\.docx$/i.test(file.originalname)
              ? ".docx"
              : /\.txt$/i.test(file.originalname)
                ? ".txt"
                : ".pdf"),
          resource_type: "raw",
          type: "authenticated",
          overwrite: false,
          timeout: 30000,
        },
        (e, r) =>
          e
            ? reject(
                fail("Unable to upload the document. Please try again.", 502),
              )
            : resolve({ publicId: r.public_id, resourceType: "raw" }),
      );
      stream.on("error", reject);
      stream.end(file.buffer);
    });
  }
  async function remove(asset) {
    if (storage) return storage.remove(asset);
    configure();
    await cloudinary.uploader.destroy(asset.publicId, {
      resource_type: "raw",
      type: "authenticated",
    });
  }
  async function subject(faculty, id, runner = db, lock = false) {
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1)
      throw fail("Select an allotted subject.");
    const [[s]] = await runner.query(
      "SELECT csa.id AS allocation_id, csa.faculty_id, csa.dept_code, csa.section, csa.academic_year, cs.subject_code, cs.subject_name, cs.semester, cs.subject_category, cs.scheme_year, cs.credits, cs.teaching_hours, d.dept_name, fp.full_name AS faculty_name FROM curriculum_subject_allotments csa JOIN curriculum_subjects cs ON cs.id=csa.curriculum_subject_id AND cs.dept_code=csa.dept_code JOIN departments d ON d.dept_code=csa.dept_code LEFT JOIN faculty_profiles fp ON CONVERT(fp.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(csa.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci WHERE csa.id=? AND UPPER(csa.faculty_id)=?" +
        (lock ? " FOR UPDATE" : ""),
      [id, faculty],
    );
    if (!s) throw fail("This subject is not allotted to you.", 403);
    return s;
  }
  async function hod(hodId) {
    const [[h]] = await db.query(
      "SELECT dept_code FROM faculty WHERE UPPER(faculty_id)=? AND is_hod=TRUE",
      [hodId],
    );
    if (!h) throw fail("HOD access is required.", 403);
    return h.dept_code;
  }
  async function latest(id, runner = db) {
    const [[row]] = await runner.query(
      "SELECT * FROM cis_submissions WHERE allocation_id=? ORDER BY revision DESC LIMIT 1",
      [id],
    );
    return row;
  }
  const present = (r) =>
    r
      ? {
          id: r.id,
          allocationId: r.allocation_id,
          facultyId: r.faculty_id,
          revision: r.revision,
          status: r.status,
          context: parse(r.context_json),
          fileName: r.original_name,
          remarks: r.remarks,
          submittedAt: r.submitted_at,
          reviewedAt: r.reviewed_at,
        }
      : null;
  return {
    ensure,
    subject,
    async saveSource(faculty, id, file, { deferExtraction = false } = {}) {
      await ensure();
      await subject(faculty, id);
      const sourceHash = createHash("sha256").update(file.buffer).digest("hex");
      const [[previous]] = await db.query(
        "SELECT content_json FROM cis_sources WHERE allocation_id=?",
        [id],
      );
      const cached = previous ? parse(previous.content_json) : null;
      if (
        cached?.sourceHash === sourceHash &&
        cached.extractionVersion === VERSION
      )
        return {
          modules: cached.modules.length,
          outcomes: cached.outcomes.length,
          experiments: cached.experiments.length,
        };
      const data = deferExtraction
        ? {
            sourceHash,
            modules: [],
            outcomes: [],
            experiments: [],
            extractionVersion: "pending",
          }
        : await extract(file);
      const asset = await upload(file, "syllabi/" + id);
      try {
        await db.query(
          "INSERT INTO cis_sources (allocation_id,faculty_id,asset_json,content_json,original_name) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE faculty_id=VALUES(faculty_id),asset_json=VALUES(asset_json),content_json=VALUES(content_json),original_name=VALUES(original_name)",
          [
            id,
            faculty,
            JSON.stringify(asset),
            JSON.stringify(data),
            file.originalname,
          ],
        );
      } catch (e) {
        await remove(asset).catch(() => {});
        throw e;
      }
      return {
        modules: data.modules.length,
        outcomes: data.outcomes.length,
        experiments: data.experiments.length,
      };
    },
    async state(faculty, id) {
      await ensure();
      const s = await subject(faculty, id);
      const [[source]] = await db.query(
        "SELECT original_name, content_json,updated_at FROM cis_sources WHERE allocation_id=?",
        [id],
      );
      const content = source ? parse(source.content_json) : null;
      return {
        subject: s,
        source: source
          ? {
              fileName: source.original_name,
              mismatchWarning: mismatched(content, s)
                ? `Syllabus code ${content.subjectCode} differs from selected subject ${s.subject_code}. ${allowsMismatchedSyllabus() ? "Development preview: download is allowed for testing." : "Attach the correct syllabus before downloading."}`
                : "",
              needsExtraction: content.extractionVersion !== VERSION,
              updatedAt: source.updated_at,
              modules: content.modules.length,
              outcomes: content.outcomes.length,
              experiments: content.experiments.length,
            }
          : null,
        submission: present(await latest(id)),
      };
    },
    async template(faculty, id) {
      await ensure();
      const s = await subject(faculty, id);
      const [[source]] = await db.query(
        "SELECT content_json,asset_json,original_name FROM cis_sources WHERE allocation_id=?",
        [id],
      );
      if (!source) throw fail("Attach the subject syllabus first.", 409);
      let data = parse(source.content_json);
      if (data.extractionVersion !== VERSION) {
        data = await extract({
          originalname: source.original_name,
          buffer: await readSource(source),
        });
        const [updated] = await db.query(
          "UPDATE cis_sources SET content_json=? WHERE allocation_id=? AND asset_json=?",
          [
            JSON.stringify(data),
            id,
            typeof source.asset_json === "string"
              ? source.asset_json
              : JSON.stringify(source.asset_json),
          ],
        );
        if (!updated.affectedRows)
          throw fail(
            "The syllabus changed during extraction. Download again.",
            409,
          );
      }
      if (mismatched(data, s) && !allowsMismatchedSyllabus())
        throw fail(
          "Syllabus subject code " +
            data.subjectCode +
            " does not match the selected subject " +
            s.subject_code +
            ". Attach the correct syllabus before downloading.",
          409,
        );
      if (data.formatVersion !== 1) {
        data = {
          ...data,
          ...(await require("./cisFormatting").extractCisFormatting({
            originalname: source.original_name,
            buffer: await readSource(source),
          })),
        };
        const [updated] = await db.query(
          "UPDATE cis_sources SET content_json=? WHERE allocation_id=? AND asset_json=?",
          [
            JSON.stringify(data),
            id,
            typeof source.asset_json === "string"
              ? source.asset_json
              : JSON.stringify(source.asset_json),
          ],
        );
        if (!updated.affectedRows)
          throw fail("The syllabus changed. Download again.", 409);
      }
      s.degree = ["MBA", "MCA"].includes(s.dept_code)
        ? "P.G."
        : data.degree || "";
      return {
        buffer: buildCisDocx(s, data),
        fileName: s.subject_code + "_CIS.docx",
      };
    },
    async submit(faculty, id, file) {
      await ensure();
      const s = await subject(faculty, id);
      validateDocx(file.buffer);
      const previous = await latest(id);
      if (previous && ["Submitted", "Approved"].includes(previous.status))
        throw fail(
          "This CIS is approved or awaiting review and cannot be replaced.",
          409,
        );
      const asset = await upload(file, "completed/" + id);
      let c;
      try {
        c = await db.getConnection();
        await c.beginTransaction();
        await subject(faculty, id, c, true);
        const current = await latest(id, c);
        if (current && ["Submitted", "Approved"].includes(current.status))
          throw fail("This CIS is approved or awaiting review.", 409);
        const revision = (current?.revision || 0) + 1;
        const [r] = await c.query(
          "INSERT INTO cis_submissions (allocation_id,faculty_id,dept_code,revision,context_json,asset_json,original_name) VALUES (?,?,?,?,?,?,?)",
          [
            id,
            faculty,
            s.dept_code,
            revision,
            JSON.stringify(s),
            JSON.stringify(asset),
            file.originalname,
          ],
        );
        await c.commit();
        return { id: r.insertId, revision, status: "Submitted" };
      } catch (e) {
        if (c) await c.rollback();
        await remove(asset).catch(() => {});
        throw e;
      } finally {
        c?.release();
      }
    },
    async list(hodId) {
      await ensure();
      const dept = await hod(hodId);
      const [rows] = await db.query(
        "SELECT a.* FROM cis_submissions a JOIN (SELECT allocation_id,MAX(revision) AS revision FROM cis_submissions GROUP BY allocation_id) b ON b.allocation_id=a.allocation_id AND b.revision=a.revision WHERE a.dept_code=? ORDER BY a.submitted_at DESC",
        [dept],
      );
      return rows.map(present);
    },
    async download(user, id) {
      validId(id);
      await ensure();
      const [[row]] = await db.query(
        "SELECT * FROM cis_submissions WHERE id=?",
        [id],
      );
      if (!row) throw fail("CIS document not found.", 404);
      if (user.role === "hod") {
        if (row.dept_code !== (await hod(user.username)))
          throw fail("This CIS is outside your department.", 403);
      } else if (
        user.role !== "faculty" ||
        row.faculty_id.toUpperCase() !== user.username.toUpperCase()
      )
        throw fail("You cannot access this CIS.", 403);
      const asset = parse(row.asset_json);
      if (storage) return storage.sign(asset);
      configure();
      return cloudinary.utils.private_download_url(asset.publicId, "", {
        resource_type: "raw",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 300,
        attachment: true,
      });
    },
    async review(hodId, id, input) {
      validId(id);
      await ensure();
      const dept = await hod(hodId);
      const remarks = String(input.remarks || "").trim();
      if (
        !["Approved", "Rejected"].includes(input.decision) ||
        !remarks ||
        remarks.length > 2000
      )
        throw fail(
          "Choose a decision and enter remarks up to 2,000 characters.",
        );
      const c = await db.getConnection();
      try {
        await c.beginTransaction();
        const [[r]] = await c.query(
          "SELECT * FROM cis_submissions WHERE id=? AND dept_code=? FOR UPDATE",
          [id, dept],
        );
        if (!r) throw fail("CIS not available in your department.", 403);
        if (r.status !== "Submitted" || r.revision !== Number(input.revision))
          throw fail(
            "This CIS was already reviewed or has changed. Refresh the list.",
            409,
          );
        await c.query(
          "UPDATE cis_submissions SET status=?,remarks=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?",
          [input.decision, remarks, hodId, id],
        );
        await c.query(
          "INSERT INTO cis_notifications (faculty_id,submission_id,decision,context_json,remarks) VALUES (?,?,?,?,?)",
          [
            r.faculty_id,
            r.id,
            input.decision,
            JSON.stringify({ ...parse(r.context_json), documentType: "CIS" }),
            remarks,
          ],
        );
        await c.commit();
        return { status: input.decision };
      } catch (e) {
        await c.rollback();
        throw e;
      } finally {
        c.release();
      }
    },
    async notifications(faculty) {
      await ensure();
      const [rows] = await db.query(
        "SELECT * FROM cis_notifications WHERE faculty_id=? ORDER BY id DESC LIMIT 100",
        [faculty],
      );
      const [[count]] = await db.query(
        "SELECT COUNT(*) AS unread FROM cis_notifications WHERE faculty_id=? AND read_at IS NULL",
        [faculty],
      );
      return {
        notifications: rows.map((r) => ({
          id: "cis-" + r.id,
          decision: r.decision,
          context: {
            ...parse(r.context_json),
            documentType: "CIS",
            subjectCode: parse(r.context_json).subject_code,
            academicYear: parse(r.context_json).academic_year,
            sessionType: "CIS",
          },
          remarks: r.remarks,
          createdAt: r.created_at,
          readAt: r.read_at,
        })),
        unreadCount: Number(count.unread),
      };
    },
    async read(faculty, id) {
      validId(id);
      await ensure();
      await db.query(
        "UPDATE cis_notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE id=? AND faculty_id=?",
        [id, faculty],
      );
    },
  };
}
const instance = () => {
  const db = require("../config/db");
  return createCisWorkflow(db);
};
let singleton;
module.exports = {
  createCisWorkflow,
  getCisWorkflow: () => (singleton ||= instance()),
};
