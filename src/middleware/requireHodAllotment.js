const db = require('../config/db');

module.exports = async (req, res, next) => {
  if (req.user?.role !== 'hod') return res.status(403).json({ message: 'Only the HOD can create subject allotments.' });
  try {
    const [[hod]] = await db.query('SELECT dept_code FROM faculty WHERE faculty_id = ? AND is_hod = TRUE', [req.user.username]);
    const requested = String(req.body.deptCode || req.body.dept_code || '').trim().toUpperCase();
    if (!hod || hod.dept_code !== requested) return res.status(403).json({ message: 'You can only create allotments for your own department.' });
    req.body.allocatedBy = req.user.username;
    req.body.allocated_by = req.user.username;
    next();
  } catch (error) { console.error('Allotment authorization failed:', error.code); res.status(500).json({ message: 'Unable to verify the HOD department.' }); }
};
