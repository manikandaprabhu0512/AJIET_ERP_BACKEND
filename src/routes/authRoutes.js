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
router.post('/hod/complete-profile', loginLimit, require('../middleware/hodProfileUpload'), require('../controllers/hodProfileController').complete);
router.post('/update-password', loginLimit, authController.updatePassword);

// Protected endpoints (Requires Authorization: Bearer <token>)
router.get('/profile', verifyToken, authController.getProfile);
router.put('/profile', verifyToken, authController.updateStudentProfile);
router.post('/student-edit-notice/read', verifyToken, authController.markStudentProfileEditNoticeRead);
router.get('/faculty-profile', verifyToken, facultyController.getFacultyProfile);
router.put('/faculty-profile', verifyToken, facultyProfileUpdateUpload, facultyController.updateFacultyProfile);
router.post('/change-password', verifyToken, authController.changePassword);

module.exports = router;
