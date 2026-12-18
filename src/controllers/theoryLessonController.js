const db = require('../config/db');
const { generateTheoryPlan, extractSyllabusText } = require('../services/theoryLessonGenerator');
const { generateLabPlan } = require('../services/labLessonGenerator');

exports.generate = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.user?.role !== 'faculty') return res.status(403).json({ message: 'Faculty access is required.' });
  const allocationId = Number(req.body.allocationId);
  const totalHours = Number(req.body.totalHours);
  const sessionType = req.body.sessionType === 'Lab' ? 'Lab' : 'Theory';
  if (!Number.isSafeInteger(allocationId) || allocationId < 1) return res.status(400).json({ message: 'Select an allotted subject.' });
  if (!Number.isInteger(totalHours) || totalHours < (sessionType === 'Lab' ? 1 : 5) || totalHours > 120) return res.status(400).json({ message: `Enter a whole number of ${sessionType.toLowerCase()} hours between ${sessionType === 'Lab' ? 1 : 5} and 120.` });
  try {
    const [[subject]] = await db.query(`SELECT cs.subject_name, cs.subject_code, cs.semester, cs.subject_category, csa.section, csa.academic_year
      FROM curriculum_subject_allotments csa
      JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
      WHERE csa.id = ? AND UPPER(csa.faculty_id) = ?`, [allocationId, String(req.user.username || '').trim().toUpperCase()]);
    if (!subject) return res.status(403).json({ message: 'This subject and class are not allotted to you.' });
    if (sessionType === 'Theory' && String(subject.subject_category).toUpperCase() === 'LAB') return res.status(400).json({ message: 'Select Lab for a laboratory subject.' });
    await require('../services/lessonPlanApprovalService').assertEditable(String(req.user.username || '').trim().toUpperCase(), { ...subject, session_type: sessionType });
    const faculty = String(req.user.username || '').trim().toUpperCase();
    const workflow = require('../services/cisWorkflow').getCisWorkflow();
    const syllabusText = await extractSyllabusText(req.file);
    await workflow.saveSource(faculty, allocationId, req.file, { deferExtraction: true, syllabusText });
    const [lesson, cis] = await Promise.allSettled([
      (sessionType === 'Lab' ? generateLabPlan : generateTheoryPlan)({ file: req.file, syllabusText, totalHours, subjectName: subject.subject_name }),
      workflow.generateFromText(faculty, allocationId),
    ]);
    if (lesson.status === 'rejected') throw lesson.reason;
    const plan = { ...lesson.value, cis: cis.status === 'fulfilled'
      ? { ready: true, message: 'Prefilled CIS is ready in the CIS tab.' }
      : { ready: false, message: 'Lesson plan generated. CIS could not be completed; retry from the CIS tab using the saved syllabus.' } };
    return res.json(plan);
  } catch (error) {
    if (!error.status) console.error('Theory lesson generation failed:', error.code || error.name);
    if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
    return res.status(error.status || 500).json({ code: ['OPENAI_RATE_LIMIT', 'OPENAI_TOKEN_LIMIT'].includes(error.code) ? error.code : undefined, retryAfter: error.retryAfter || undefined, message: error.status ? error.message : 'Unable to generate the theory lesson plan. Please try again.' });
  }
};
