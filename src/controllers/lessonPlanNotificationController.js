const service = require('../services/lessonPlanApprovalService');
for (const operation of ['list', 'read']) exports[operation] = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.user?.role !== 'faculty') return res.status(403).json({ message: 'Faculty access is required.' });
  try {
    const facultyId = String(req.user.username || '').trim().toUpperCase();
    if (operation === 'list') return res.json(await service.notifications(facultyId));
    await service.readNotification(facultyId, req.params.id);
    return res.json({ message: 'Notification marked as read.' });
  } catch (error) {
    if (!error.status) console.error('Lesson-plan notification failed:', error.code || error.name);
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load lesson-plan notifications.' });
  }
};
