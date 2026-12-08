const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  computeSubjectEvaluation,
  calculateSemesterGpa,
  calculateCumulativeCgpa,
  buildStudentAcademicSummary,
} = require("./studentGpa");

test("calculateSemesterGpa computes SGPA matching Credits * GradePoint / Credits", () => {
  const semSubjects = [
    { credits: 4, ia1: 25, ia2: 25, task1: 25, task2: 25, external: 45 }, // total 95 -> GP 10
    { credits: 3, ia1: 20, ia2: 20, task1: 20, task2: 20, external: 42 }, // total 82 -> GP 9
    { credits: 3, ia1: 18, ia2: 18, task1: 18, task2: 18, external: 37 }, // total 73 -> GP 8
    { credits: 4, ia1: 20, ia2: 20, task1: 20, task2: 20, external: null }, // ungraded -> excluded
  ];

  const stats = calculateSemesterGpa(semSubjects);
  assert.equal(stats.totalCredits, 10);
  assert.equal(stats.totalCreditPoints, 91);
  assert.equal(stats.eligibleSubjects, 3);
  assert.equal(stats.sgpa, 9.1);
});

test("calculateCumulativeCgpa computes weighted CGPA across completed semesters only", () => {
  const sem1 = [
    { credits: 4, gradePoint: 10 },
    { credits: 3, gradePoint: 9 },
    { credits: 3, gradePoint: 8 },
  ]; // 91 / 10 = 9.10
  const sem2 = [
    { credits: 4, gradePoint: 8 },
    { credits: 6, gradePoint: 8 },
  ]; // 80 / 10 = 8.00
  const sem3Ongoing = [
    { credits: 4, ia1: 19, ia2: 21, task1: 18, task2: 20, external: null },
  ];

  const result = calculateCumulativeCgpa([sem1, sem2, sem3Ongoing]);
  assert.equal(result.completedSemesters, 2);
  assert.equal(result.cgpaCredits, 20);
  assert.equal(result.cgpaCreditPoints, 171);
  assert.equal(result.cgpa, 8.55);
});

test("buildStudentAcademicSummary computes selected semester SGPA and cumulative CGPA from DB rows", () => {
  const allFacultyAssessments = [
    {
      semester: 1,
      subjectCode: "BCS101",
      credits: "4",
      ia1: 25,
      ia2: 25,
      task1: 25,
      task2: 25,
      external: 45,
    },
    {
      semester: 1,
      subjectCode: "BCS102",
      credits: "3",
      ia1: 20,
      ia2: 20,
      task1: 20,
      task2: 20,
      external: 42,
    },
    {
      semester: 1,
      subjectCode: "BCS103",
      credits: "3",
      ia1: 18,
      ia2: 18,
      task1: 18,
      task2: 18,
      external: 37,
    },
    {
      semester: 2,
      subjectCode: "BCS201",
      credits: "4",
      ia1: 20,
      ia2: 20,
      task1: 18,
      task2: 18,
      external: 34, // CIE=38 + 34 = 72 -> GP 8
    },
  ];

  const { effectiveSemester, enrichAssessment, summary } =
    buildStudentAcademicSummary({
      selectedSemester: 2,
      allRecords: [],
      allFacultyAssessments,
      availableSemesters: [1, 2],
    });

  assert.equal(effectiveSemester, 2);
  assert.equal(summary.sgpa, 8);
  assert.equal(summary.totalCredits, 4);
  assert.equal(summary.totalCreditPoints, 32);
  assert.equal(summary.cgpa, 8.79); // (91 + 32) / (10 + 4) = 123 / 14 = 8.7857 -> 8.79
  assert.equal(summary.completedSemesters, 2);

  const enrichedSem2 = enrichAssessment(allFacultyAssessments[3]);
  assert.equal(enrichedSem2.gradePoint, 8);
  assert.equal(enrichedSem2.creditPoints, 32);
  assert.equal(computeSubjectEvaluation({ credits: 4, ia1: 5, ia2: 5, task1: 5, task2: 5, external: 10 }).gradePoint, 0);
});
