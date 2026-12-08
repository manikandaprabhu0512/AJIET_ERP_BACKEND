const GRADE_SCALE = [
  [90, 10, "O"],
  [80, 9, "A"],
  [70, 8, "B"],
  [60, 7, "C"],
  [50, 6, "D"],
  [45, 5, "E"],
  [40, 4, "E"],
  [0, 0, "F"],
];

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

/**
 * Computes subject-level CIE/External totals, grade letter, grade point,
 * and weighted credit points (credits * gradePoint) from DB marks or stored grade records.
 */
function computeSubjectEvaluation(entry) {
  if (!entry) {
    return {
      credits: null,
      gradePoint: null,
      gradeLetter: null,
      creditPoints: null,
      finalIa: null,
      finalTask: null,
      finalCie: null,
      total: null,
    };
  }

  const ia1 = toNumber(entry.ia1 ?? entry.internal_marks_1);
  const ia2 = toNumber(entry.ia2 ?? entry.internal_marks_2);
  const task1 = toNumber(entry.task1);
  const task2 = toNumber(entry.task2);
  const external = toNumber(entry.external ?? entry.external_marks);

  const finalIa =
    ia1 != null && ia2 != null
      ? (ia1 + ia2) / 2
      : toNumber(entry.finalIa ?? entry.final_ia);
  const finalTask =
    task1 != null && task2 != null
      ? Math.min((task1 + task2) / 2, 25)
      : null;
  const finalCie =
    finalIa != null && finalTask != null
      ? finalIa + finalTask
      : toNumber(entry.cie_marks);
  const total =
    finalCie != null && external != null
      ? finalCie + external
      : toNumber(entry.total_marks);

  const scaleMatch =
    total != null ? GRADE_SCALE.find(([min]) => total >= min) : null;
  const directGradePoint = toNumber(entry.gradePoint ?? entry.grade_point);
  const directGradeLetter = entry.gradeLetter ?? entry.grade_letter ?? null;

  const gradePoint = scaleMatch ? scaleMatch[1] : directGradePoint;
  const gradeLetter = scaleMatch ? scaleMatch[2] : directGradeLetter;

  const credits = toNumber(entry.credits);
  const creditPoints =
    credits != null && credits > 0 && gradePoint != null
      ? Number((credits * gradePoint).toFixed(2))
      : null;

  return {
    credits,
    gradePoint,
    gradeLetter,
    creditPoints,
    finalIa,
    finalTask,
    finalCie,
    total,
  };
}

/**
 * Calculates SGPA = Sum(Course Credits * Grade Points) / Sum(Course Credits)
 * for all eligible graded subjects in a single semester.
 */
function calculateSemesterGpa(subjects = []) {
  let totalCredits = 0;
  let totalCreditPoints = 0;
  let eligibleSubjects = 0;

  for (const subject of subjects) {
    const { credits, gradePoint } = computeSubjectEvaluation(subject);
    if (credits == null || credits <= 0 || gradePoint == null) continue;
    eligibleSubjects += 1;
    totalCredits += credits;
    totalCreditPoints += credits * gradePoint;
  }

  if (eligibleSubjects === 0 || totalCredits <= 0) {
    return {
      sgpa: null,
      totalCredits: 0,
      totalCreditPoints: 0,
      eligibleSubjects: 0,
    };
  }

  return {
    sgpa: Number((totalCreditPoints / totalCredits).toFixed(2)),
    totalCredits: Number(totalCredits.toFixed(2)),
    totalCreditPoints: Number(totalCreditPoints.toFixed(2)),
    eligibleSubjects,
  };
}

/**
 * Calculates CGPA across all completed semesters:
 * CGPA = Sum(Course Credits * Grade Points across completed semesters) / Sum(Course Credits across completed semesters)
 */
function calculateCumulativeCgpa(semesterSubjectGroups = []) {
  let cgpaCredits = 0;
  let cgpaCreditPoints = 0;
  let completedSemesters = 0;

  for (const subjects of semesterSubjectGroups) {
    const semStats = calculateSemesterGpa(subjects);
    if (semStats.eligibleSubjects > 0 && semStats.totalCredits > 0) {
      completedSemesters += 1;
      cgpaCredits += semStats.totalCredits;
      cgpaCreditPoints += semStats.totalCreditPoints;
    }
  }

  if (completedSemesters === 0 || cgpaCredits <= 0) {
    return {
      cgpa: null,
      cgpaCredits: 0,
      cgpaCreditPoints: 0,
      completedSemesters: 0,
    };
  }

  return {
    cgpa: Number((cgpaCreditPoints / cgpaCredits).toFixed(2)),
    cgpaCredits: Number(cgpaCredits.toFixed(2)),
    cgpaCreditPoints: Number(cgpaCreditPoints.toFixed(2)),
    completedSemesters,
  };
}

/**
 * Builds enriched assessment rows plus semester SGPA and cumulative CGPA summaries
 * using actual DB course credits and grade points across all available semesters.
 */
function buildStudentAcademicSummary({
  selectedSemester,
  allRecords = [],
  allFacultyAssessments = [],
  availableSemesters = [],
}) {
  const bySemester = new Map();

  const addToBucket = (map, item) => {
    const sem = Number(item.semester);
    if (!Number.isFinite(sem)) return;
    if (!map.has(sem)) map.set(sem, []);
    map.get(sem).push(item);
  };

  const assessmentsBySem = new Map();
  const recordsBySem = new Map();
  allFacultyAssessments.forEach((item) => addToBucket(assessmentsBySem, item));
  allRecords.forEach((item) => addToBucket(recordsBySem, item));

  const allSems = [
    ...new Set([
      ...availableSemesters.map(Number).filter(Number.isFinite),
      ...assessmentsBySem.keys(),
      ...recordsBySem.keys(),
    ]),
  ].sort((a, b) => a - b);

  for (const sem of allSems) {
    const semAssessments = assessmentsBySem.get(sem) || [];
    const semRecords = recordsBySem.get(sem) || [];
    bySemester.set(
      sem,
      semAssessments.length > 0 ? semAssessments : semRecords,
    );
  }

  const effectiveSemester =
    selectedSemester != null && Number.isFinite(Number(selectedSemester))
      ? Number(selectedSemester)
      : allSems[0] ?? null;

  const selectedSubjects =
    effectiveSemester != null ? bySemester.get(effectiveSemester) || [] : [];
  const semesterStats = calculateSemesterGpa(selectedSubjects);
  const cgpaStats = calculateCumulativeCgpa([...bySemester.values()]);

  const registeredCredits = selectedSubjects.reduce((sum, item) => {
    const c = toNumber(item.credits);
    return c != null && c > 0 ? sum + c : sum;
  }, 0);

  const enrichAssessment = (assessment) => {
    const evaluated = computeSubjectEvaluation(assessment);
    return {
      ...assessment,
      credits: evaluated.credits,
      gradePoint: evaluated.gradePoint,
      gradeLetter: evaluated.gradeLetter,
      creditPoints: evaluated.creditPoints,
      finalTask: evaluated.finalTask,
      finalCie: evaluated.finalCie,
      totalMarks: evaluated.total,
    };
  };

  return {
    effectiveSemester,
    enrichAssessment,
    summary: {
      totalCredits:
        semesterStats.eligibleSubjects > 0
          ? semesterStats.totalCredits
          : Number(registeredCredits.toFixed(2)),
      totalCreditPoints: semesterStats.totalCreditPoints,
      eligibleSubjects: semesterStats.eligibleSubjects,
      sgpa: semesterStats.sgpa,
      cgpa: cgpaStats.cgpa,
      cgpaCredits: cgpaStats.cgpaCredits,
      cgpaCreditPoints: cgpaStats.cgpaCreditPoints,
      completedSemesters: cgpaStats.completedSemesters,
    },
  };
}

module.exports = {
  GRADE_SCALE,
  computeSubjectEvaluation,
  calculateSemesterGpa,
  calculateCumulativeCgpa,
  buildStudentAcademicSummary,
};
