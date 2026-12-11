async function currentActivitySemester(db,usn) {
  const [[profile]] = await db.query('SELECT current_semester FROM student_profiles WHERE UPPER(usn) = ?', [usn]);
  const match = String(profile?.current_semester || '').match(/^\s*(?:Semester\s*)?([1-8])\s*$/i);
  return match ? Number(match[1]) : 1;
}
module.exports = {currentActivitySemester};
