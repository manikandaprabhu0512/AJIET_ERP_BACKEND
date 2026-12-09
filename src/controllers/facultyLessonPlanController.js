const service = require('../services/lessonPlanApprovalService');
for (const operation of ['load', 'save']) {
  exports[operation] = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.user?.role !== 'faculty') return res.status(403).json({ message: 'Faculty access is required.' });
    try {
      const lessonPlan = await service[operation === 'save' ? 'submit' : 'load'](String(req.user.username || '').trim().toUpperCase(), operation === 'load' ? req.query : req.body);
      return res.json({ lessonPlan, ...(operation === 'save' ? { message: 'Lesson plan submitted successfully.' } : {}) });
    } catch (error) {
      if (!error.status) console.error('Lesson plan storage failed:', error.code || error.name);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to access lesson-plan storage. Please try again.' });
    }
  };
}
