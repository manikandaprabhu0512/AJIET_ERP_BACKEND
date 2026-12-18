const express = require('express');
const router = express.Router();
const verifyToken = require('../middleware/auth');
const superAdminController = require('../controllers/superAdminController');

function requireSuperAdmin(req, res, next) {
  if (req.user?.role !== 'superadmin') {
    return res.status(403).json({ message: 'Super Admin privileges required.' });
  }
  return next();
}

router.use(verifyToken, requireSuperAdmin);

router.get('/directory', superAdminController.getDirectory);
router.get('/:role/:id/password', superAdminController.getPassword);
router.put('/students/:id', superAdminController.updateStudent);
router.put('/faculties/:id', superAdminController.updateFaculty);
router.put('/hods/:id', superAdminController.updateHod);
router.patch('/:role/:id/restrict', superAdminController.toggleRestrict);
router.delete('/:role/:id', superAdminController.deleteAccount);
router.patch('/settings/student-profile-edit', superAdminController.toggleStudentProfileEdit);

module.exports = router;
