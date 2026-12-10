const db = require('../config/db');
const { generateTheoryPlan } = require('../services/theoryLessonGenerator');

exports.generate = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.user?.role !== 'faculty') return res.status(403).json({ message: 'Faculty access is required.' });
  const allocationId = Number(req.body.allocationId);
  const totalHours = Number(req.body.totalHours);
  if (!Number.isSafeInteger(allocationId) || allocationId < 1) return res.status(400).json({ message: 'Select an allotted subject.' });
  if (!Number.isInteger(totalHours) || totalHours < 5 || totalHours > 120) return res.status(400).json({ message: 'Enter a whole number of theory hours between 5 and 120.' });
  try {
    const [[subject]] = await db.query(`SELECT cs.subject_name, cs.subject_code, cs.semester, cs.subject_category, csa.section, csa.academic_year
      FROM curriculum_subject_allotments csa
      JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
      WHERE csa.id = ? AND UPPER(csa.faculty_id) = ?`, [allocationId, String(req.user.username || '').trim().toUpperCase()]);
    if (!subject) return res.status(403).json({ message: 'This subject and class are not allotted to you.' });
    if (String(subject.subject_category).toUpperCase() === 'LAB') return res.status(400).json({ message: 'AI generation currently supports theory only.' });
    await require('../services/lessonPlanApprovalService').assertEditable(String(req.user.username || '').trim().toUpperCase(), { ...subject, session_type: 'Theory' });
    await require('../services/cisWorkflow').getCisWorkflow().saveSource(String(req.user.username || '').trim().toUpperCase(), allocationId, req.file, { deferExtraction: true });
    const plan = await generateTheoryPlan({ file: req.file, totalHours, subjectName: subject.subject_name });
    return res.json(plan);
  } catch (error) {
    if (!error.status) console.error('Theory lesson generation failed:', error.code || error.name);
    if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
    return res.status(error.status || 500).json({ code: ['GROQ_RATE_LIMIT', 'GROQ_TOKEN_LIMIT'].includes(error.code) ? error.code : undefined, retryAfter: error.retryAfter || undefined, message: error.status ? error.message : 'Unable to generate the theory lesson plan. Please try again.' });
  }
};
