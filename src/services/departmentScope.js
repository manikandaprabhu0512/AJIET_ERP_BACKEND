const facultyDepartmentAliases = {
  BSH: [
    "Basic Science & Humanities (Physics)",
    "Basic Science & Humanities (Chemistry)",
    "Basic Science & Humanities (Mathematics)",
  ],
  MBA: ["Master of Business Administration (MBA)"],
  MCA: ["Master of Computer Applications (MCA)"],
};

const getFacultyDepartmentFilter = (deptCode) => {
  const aliases = facultyDepartmentAliases[deptCode] || [];
  const aliasFilter = aliases.length
    ? ` OR UPPER(TRIM(fp.department)) IN (${aliases.map(() => "?").join(", ")})`
    : "";

  return {
    sql: `(UPPER(TRIM(fp.department)) = UPPER(TRIM(d.dept_name))${aliasFilter})`,
    values: aliases.map((department) => department.toUpperCase()),
  };
};

const getStudentBranchValues = (deptCode, deptName) => {
  const departmentNames = [
    deptName,
    ...(facultyDepartmentAliases[deptCode] || []),
  ];

  return [
    ...new Set(
      departmentNames.flatMap((name) => [
        name,
        `B.E. in ${name}`,
        `B.E in ${name}`,
      ]).map((name) => name.trim().toUpperCase()),
    ),
  ];
};


module.exports = {
  getStudentBranchValues,
  getFacultyDepartmentFilter,
  facultyDepartmentAliases,
};
