const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const facultyController = require('../controllers/facultyController');
const verifyToken = require('../middleware/auth');
const registrationUploads = require('../middleware/registrationUploads');
const facultyProfileUpdateUpload = require('../middleware/facultyProfileUpdateUpload');

const { rateLimit } = require('express-rate-limit');
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many authentication requests. Please try again later.' } });

// Public endpoints
router.post('/register-student', registrationUploads, authController.registerStudent);
router.post('/register-faculty', registrationUploads, facultyController.registerFaculty);
router.post('/login', loginLimit, authController.login);
router.post('/first-login/resend', loginLimit, authController.resendFirstLoginOtp);
router.post('/first-login/update-email', loginLimit, authController.updateFirstLoginEmail);
router.post('/first-login/verify', loginLimit, authController.verifyFirstLoginOtp);
router.post('/first-login/complete', loginLimit, authController.completeFirstLogin);
router.post('/update-password', loginLimit, authController.updatePassword);

// Protected endpoints (Requires Authorization: Bearer <token>)
router.get('/profile', verifyToken, authController.getProfile);
router.put('/profile', verifyToken, authController.updateStudentProfile);
router.post('/student-edit-notice/read', verifyToken, authController.markStudentProfileEditNoticeRead);
router.get('/faculty-profile', verifyToken, facultyController.getFacultyProfile);
router.put('/faculty-profile', verifyToken, facultyProfileUpdateUpload, facultyController.updateFacultyProfile);
router.post('/change-password', verifyToken, authController.changePassword);

const mobileVerification = require('../services/mobileVerification').createMobileVerification(require('../config/db'));
for (const [path, method, handler] of [
  ['/mobile-verification', 'get', req => mobileVerification.status(req.user)],
  ['/mobile-verification/send', 'post', req => mobileVerification.send(req.user)],
  ['/mobile-verification/verify', 'post', req => mobileVerification.verify(req.user, req.body.otp)],
]) router[method](path, verifyToken, loginLimit, async (req, res) => {
  try { res.json(await handler(req)); } catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to verify mobile number. Please try again.' }); }
});
module.exports = router;
