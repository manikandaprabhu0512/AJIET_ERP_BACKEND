const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Zip = require("pizzip");
const { DOMParser } = require("@xmldom/xmldom");
const { extractCis } = require("./cisExtraction");
const { buildCisDocx, validateDocx } = require("./cisDocx");
const { createCisWorkflow } = require("./cisWorkflow");

const syllabus = `Teaching methods should support the
course outcomes.
Module-1
Introduction to networks. Link Layer addressing: Types of addresses, ARP.
Teaching-Learning Process
Chalk and Talk
Module-2
Framing, Flow and Error Control.
Module-3
Routing and switching.
Module-4
Transport protocols.
Module-5
Application protocols.
PRACTICAL COMPONENT
1 Implement a network.
2 Implement routing.
Course Outcomes
At the end of the course the student will be able to:
1. Understand networking.
2. Identify protocols.
3. Distinguish basic configurations and
standards.
4. Analyze applications.
@#Nov2024
Assessment Details
Do not include assessment content.
Suggested Learning Resources:
Text Book:
Networking textbook, Author, 2025.
Reference Books:
1.A.S Author, Networks, 4th Edition.
2.Another reference book.
Activity Based Learning
Projects.
`;
const subject = {
  allocation_id: 1,
  faculty_id: "EC0001",
  dept_code: "EC",
  dept_name: "Electronics & Communication Engineering",
  degree: "B.E.",
  subject_name: "Computer Networks",
  subject_code: "25EC42",
  semester: 4,
  subject_category: "IPCC",
  scheme_year: 25,
  credits: 4,
  teaching_hours: "3:0:2:0",
  section: "Section A",
  academic_year: "2026-27",
};
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const children = (node, name) =>
  Array.from(node.childNodes).filter((n) => n.localName === name);

test("extracts original module boundaries, outcomes, numbered references and experiments", () => {
  const data = extractCis(syllabus);
  assert.equal(data.modules.length, 5);
  assert.match(data.modules[0].details, /ARP/);
  assert.doesNotMatch(data.modules[1].details, /ARP/);
  assert.doesNotMatch(data.modules[0].details, /Chalk|Teaching/);
  assert.deepEqual(data.outcomes, [
    "Understand networking.",
    "Identify protocols.",
    "Distinguish basic configurations and standards.",
    "Analyze applications.",
  ]);
  assert.equal(data.experiments.length, 2);
  assert.equal(data.references.length, 2);
  assert.match(data.references[0], /^A.S Author/);
  assert.equal(data.textbooks.length, 1);
  assert.throws(() => extractCis("Module-1\nIncomplete"), { status: 422 });
});

test("generated DOCX has variable CO rows, blank manual cells, module six and six unchecked Word controls", () => {
  const data = extractCis(syllabus),
    result = buildCisDocx(subject, data),
    zip = validateDocx(result);
  const xml = zip.file("word/document.xml").asText();
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const tables = children(document.getElementsByTagNameNS(W, "body")[0], "tbl");
  assert.equal(tables.length, 10);
  assert.equal(children(tables[1], "tr").length, 7); // header, modules 1-5, lab module 6
  assert.equal(children(tables[5], "tr").length, 8); // four header rows + four COs
  assert.equal(children(tables[6], "tr").length, 5);
  for (const row of children(tables[5], "tr").slice(4)) {
    const cells = children(row, "tc");
    assert.equal(cells.length, 17);
    assert.ok(cells.slice(2).every((cell) => !cell.textContent));
  }
  for (const row of children(tables[6], "tr").slice(1))
    assert.ok(
      children(row, "tc")
        .slice(2)
        .every((cell) => !cell.textContent),
    );
  for (const row of children(tables[0], "tr").slice(9))
    assert.equal(children(row, "tc")[1].textContent, "");
  assert.equal(
    document.getElementsByTagNameNS(
      "http://schemas.microsoft.com/office/word/2010/wordml",
      "checkbox",
    ).length,
    6,
  );
  assert.doesNotMatch(xml, /<w14:checked w14:val="1"/);
  assert.match(xml, /3:0:2:0/);
  // All branding, section geometry and relationship parts survive unchanged.
  const reference = new Zip(
    fs.readFileSync(path.join(__dirname, "../assets/cis-template.docx")),
  );
  for (const [name, entry] of Object.entries(reference.files))
    if (!entry.dir && name !== "word/document.xml") {
      if (/^word\/header\d+\.xml$/.test(name))
        assert.equal(
          zip.file(name).asText().replaceAll("AJIET-25EC42", "AJIET-1BCHES102"),
          entry.asText(),
        );
      else
        assert.deepEqual(
          zip.file(name).asNodeBuffer(),
          entry.asNodeBuffer(),
          name,
        );
    }
  const theoryOnly = new DOMParser().parseFromString(
    validateDocx(buildCisDocx({ ...subject, subject_category: "PCC" }, data))
      .file("word/document.xml")
      .asText(),
    "application/xml",
  );
  assert.equal(
    children(
      children(theoryOnly.getElementsByTagNameNS(W, "body")[0], "tbl")[1],
      "tr",
    ).length,
    6,
  );
});

test("rejects renamed, oversized, macro and embedded-object documents", () => {
  assert.throws(() => validateDocx(Buffer.from("not word")), { status: 400 });
  assert.throws(() => validateDocx(Buffer.alloc(5 * 1024 * 1024 + 1)), {
    status: 400,
  });
  const zip = new Zip(buildCisDocx(subject, extractCis(syllabus)));
  zip.file("word/vbaProject.bin", "macro");
  assert.throws(() => validateDocx(zip.generate({ type: "nodebuffer" })), {
    status: 400,
  });
});

function fixture() {
  const rows = [],
    notices = [],
    sources = [],
    uploads = [],
    removed = [];
  let snapshot;
  const db = {
    async query(sql, values = []) {
      if (sql.startsWith("CREATE")) return [[]];
      if (sql.includes("FROM curriculum_subject_allotments"))
        return [
          [
            values[1] === "EC0001" && [1, 2].includes(Number(values[0]))
              ? { ...subject, allocation_id: Number(values[0]) }
              : null,
          ].filter(Boolean),
        ];
      if (sql.includes("FROM faculty WHERE"))
        return [
          [
            values[0] === "HODEC"
              ? { dept_code: "EC" }
              : values[0] === "HODCS"
                ? { dept_code: "CS" }
                : null,
          ].filter(Boolean),
        ];
      if (sql.startsWith("SELECT * FROM cis_submissions WHERE allocation_id"))
        return [
          [...rows]
            .filter((r) => r.allocation_id === Number(values[0]))
            .sort((a, b) => b.revision - a.revision)
            .slice(0, 1),
        ];
      if (sql.startsWith("INSERT INTO cis_submissions")) {
        const [
          allocation_id,
          faculty_id,
          dept_code,
          revision,
          context_json,
          asset_json,
          original_name,
        ] = values;
        rows.push({
          id: rows.length + 1,
          allocation_id: Number(allocation_id),
          faculty_id,
          dept_code,
          revision,
          context_json,
          asset_json,
          original_name,
          status: "Submitted",
          remarks: "",
        });
        return [{ insertId: rows.length }];
      }
      if (sql.startsWith("SELECT * FROM cis_submissions WHERE id"))
        return [
          rows.filter(
            (r) =>
              r.id === Number(values[0]) &&
              (!values[1] || r.dept_code === values[1]),
          ),
        ];
      if (sql.startsWith("UPDATE cis_submissions")) {
        Object.assign(
          rows.find((r) => r.id === values[3]),
          { status: values[0], remarks: values[1] },
        );
        return [{}];
      }
      if (sql.startsWith("INSERT INTO cis_notifications")) {
        notices.push({
          id: notices.length + 1,
          faculty_id: values[0],
          submission_id: values[1],
          decision: values[2],
          context_json: values[3],
          remarks: values[4],
          read_at: null,
        });
        return [{}];
      }
      if (sql.startsWith("SELECT COUNT"))
        return [
          [
            {
              unread: notices.filter(
                (r) => r.faculty_id === values[0] && !r.read_at,
              ).length,
            },
          ],
        ];
      if (sql.startsWith("SELECT * FROM cis_notifications"))
        return [notices.filter((r) => r.faculty_id === values[0])];
      if (sql.startsWith("UPDATE cis_notifications")) {
        const n = notices.find(
          (r) => r.id === values[0] && r.faculty_id === values[1],
        );
        if (n) n.read_at = new Date();
        return [{}];
      }
      if (sql.startsWith("INSERT INTO cis_sources")) {
        sources.push(values);
        return [{}];
      }
      throw new Error("Unhandled test query: " + sql);
    },
    async getConnection() {
      return {
        query: db.query,
        beginTransaction: async () => {
          snapshot = structuredClone({ rows, notices });
        },
        commit: async () => {},
        rollback: async () => {
          rows.splice(0, rows.length, ...snapshot.rows);
          notices.splice(0, notices.length, ...snapshot.notices);
        },
        release() {},
      };
    },
  };
  const storage = {
    upload: async (file, folder) => {
      const asset = { publicId: folder + "/" + uploads.length };
      uploads.push(asset);
      return asset;
    },
    remove: async (asset) => removed.push(asset),
    sign: async (asset) => "https://example.test/" + asset.publicId,
  };
  const service = createCisWorkflow(db, storage);
  const file = {
    originalname: "completed.docx",
    buffer: buildCisDocx(subject, extractCis(syllabus)),
  };
  return { service, file, rows, notices, uploads, removed, db, sources };
}

test("CIS approval is per allocation; rejection allows a new revision, approval locks it and sends an owned notification", async () => {
  const f = fixture();
  const first = await f.service.submit("EC0001", 1, f.file);
  await assert.rejects(f.service.submit("EC0001", 1, f.file), { status: 409 });
  await assert.rejects(
    f.service.review("HODCS", first.id, {
      decision: "Approved",
      remarks: "OK",
      revision: 1,
    }),
    { status: 403 },
  );
  await assert.rejects(
    f.service.review("HODEC", first.id, {
      decision: "Approved",
      remarks: "",
      revision: 1,
    }),
    { status: 400 },
  );
  await f.service.review("HODEC", first.id, {
    decision: "Rejected",
    remarks: "Complete the mappings",
    revision: 1,
  });
  const second = await f.service.submit("EC0001", 1, f.file);
  assert.equal(second.revision, 2);
  await f.service.review("HODEC", second.id, {
    decision: "Approved",
    remarks: "Reviewed",
    revision: 2,
  });
  await assert.rejects(f.service.submit("EC0001", 1, f.file), { status: 409 });
  await assert.rejects(
    f.service.review("HODEC", second.id, {
      decision: "Rejected",
      remarks: "Stale",
      revision: 1,
    }),
    { status: 409 },
  );
  assert.equal(
    (await f.service.submit("EC0001", 2, f.file)).status,
    "Submitted",
  );
  const inbox = await f.service.notifications("EC0001");
  assert.equal(inbox.unreadCount, 2);
  assert.equal(inbox.notifications[1].context.subjectCode, "25EC42");
  assert.equal(inbox.notifications[1].context.documentType, "CIS");
  await f.service.read("EC9999", 1);
  assert.equal((await f.service.notifications("EC0001")).unreadCount, 2);
  await f.service.read("EC0001", 1);
  assert.equal((await f.service.notifications("EC0001")).unreadCount, 1);
});

test("unauthorized faculties cannot upload; document links require owner or department HOD", async () => {
  const f = fixture();
  await assert.rejects(f.service.submit("EC9999", 1, f.file), { status: 403 });
  assert.equal(f.uploads.length, 0);
  const saved = await f.service.submit("EC0001", 1, f.file);
  for (const user of [
    { role: "student", username: "EC0001" },
    { role: "faculty", username: "EC9999" },
    { role: "hod", username: "HODCS" },
  ])
    await assert.rejects(f.service.download(user, saved.id), { status: 403 });
  assert.match(
    await f.service.download({ role: "hod", username: "HODEC" }, saved.id),
    /^https:/,
  );
  await assert.rejects(
    f.service.download({ role: "faculty", username: "EC0001" }, -1),
    { status: 400 },
  );
});

test("failed database connection cleans up only the just-uploaded CIS asset", async () => {
  const f = fixture();
  f.db.getConnection = async () => {
    throw new Error("offline");
  };
  await assert.rejects(f.service.submit("EC0001", 1, f.file), /offline/);
  assert.deepEqual(f.removed, [f.uploads[0]]);
  assert.equal(f.rows.length, 0);
});
