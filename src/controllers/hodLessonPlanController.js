const service = require('../services/lessonPlanApprovalService');
for (const operation of ['list', 'detail', 'review']) exports[operation] = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.user?.role !== 'hod') return res.status(403).json({ message: 'HOD access is required.' });
  try {
    const hod = String(req.user.username || '').trim().toUpperCase();
    if (operation === 'list') return res.json({ plans: await service.list(hod) });
    if (operation === 'detail') return res.json({ lessonPlan: await service.detail(hod, req.params.id) });
    return res.json({ lessonPlan: await service.review(hod, req.params.id, req.body) });
  } catch (error) {
    if (!error.status) console.error('Lesson plan review failed:', error.code || error.name);
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to access lesson-plan approvals.' });
  }
};
