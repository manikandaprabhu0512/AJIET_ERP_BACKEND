// Counts all assigned faculty, even when the outer query is filtered to one person.
function curriculumFacultyCountSql(alias = 'csa') {
  return `(SELECT COUNT(DISTINCT UPPER(TRIM(w.faculty_id)))
    FROM curriculum_subject_allotments w
    WHERE w.curriculum_subject_id = ${alias}.curriculum_subject_id
      AND w.dept_code = ${alias}.dept_code AND w.section = ${alias}.section
      AND w.academic_year = ${alias}.academic_year
      AND TRIM(w.faculty_id) <> '')`;
}

function legacyFacultyCountSql(alias = 'sa') {
  return `(SELECT COUNT(DISTINCT UPPER(TRIM(w.faculty_id)))
    FROM subject_allocations w
    WHERE w.subject_code = ${alias}.subject_code AND w.semester = ${alias}.semester
      AND w.dept_code = ${alias}.dept_code AND w.section = ${alias}.section
      AND w.academic_year = ${alias}.academic_year
      AND TRIM(w.faculty_id) <> '')`;
}

function withFacultyWorkload(row) {
  const count = Math.max(1, Number(row.assigned_faculty_count) || 1);
  const category = String(row.subject_category || row.subject_type || '').trim().toUpperCase();
  const lab = category === 'LAB' || /^LABORATORY(?:\s|$)/.test(category);
  const integrated = category === 'IPCC' || category.includes('INTEGRATED');
  const raw = String(row.teaching_hours ?? '').trim();
  const parts = raw.split(':').map((value) => Number(value.trim()));
  const valid = raw.split(':').every((part) => /^\d+(?:\.\d+)?$/.test(part.trim())) && (parts.length === 1 || parts.length === 4) && parts.every((value) => Number.isFinite(value) && value >= 0);
  const workload = valid ? parts.map((value, index) => lab || (integrated && index === 2) ? value : Math.ceil(value / count)) : null;
  return {
    ...row,
    assigned_faculty_count: count,
    workload_hours: workload ? workload.join(':') : null,
    workload_total_hours: workload ? workload.reduce((sum, value) => sum + value, 0) : null,
  };
}

module.exports = { curriculumFacultyCountSql, legacyFacultyCountSql, withFacultyWorkload };
