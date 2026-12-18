const express = require('express');
const router = express.Router();
const academicController = require('../controllers/academicController');
const facultyAchievementsController = require('../controllers/facultyAchievementsController');
const facultySubjectResourcesController = require('../controllers/facultySubjectResourcesController');
const verifyToken = require('../middleware/auth');
const cis = require('../controllers/cisController');
router.get('/cis/notifications', verifyToken, cis.faculty, cis.notifications);
router.post('/cis/notifications/:id/read', verifyToken, cis.faculty, cis.read);
router.get('/cis/hod', verifyToken, cis.hod, cis.list);
router.post('/cis/submissions/:id/review', verifyToken, cis.hod, cis.review);
router.get('/cis/submissions/:id/download', verifyToken, cis.download);
router.get('/cis/:id', verifyToken, cis.faculty, cis.state);
router.get('/cis/:id/template', verifyToken, cis.faculty, cis.template);
router.post('/cis/:id/source', verifyToken, cis.faculty, cis.upload, cis.source);
router.post('/cis/:id/submit', verifyToken, cis.faculty, cis.upload, cis.submit);
const facultyTimetableController = require('../controllers/facultyTimetableController');
const { requireFaculty, timetableUpload } = require('../middleware/timetableUpload');
const hodReportsController = require('../controllers/hodReportsController');
const hodActivitiesController = require('../controllers/hodActivitiesController');
const facultyLeaveController = require('../controllers/facultyLeaveController');
const facultyEventsController = require('../controllers/facultyEventsController');
const { optionalEventReportUpload } = require('../middleware/facultyEventUpload');

// HOD & Department Endpoints
router.get('/hod/leave-requests', verifyToken, facultyLeaveController.listHodLeaves);
router.post('/hod/leave-requests/:id/review', verifyToken, facultyLeaveController.reviewHodLeave);
router.get('/hod/activities/students', verifyToken, hodActivitiesController.getStudentActivities);
router.get('/hod/activities/faculty', verifyToken, hodActivitiesController.getFacultyActivities);
router.get('/hod/activities/students/:id/certificate', verifyToken, hodActivitiesController.getStudentCertificate);
router.get('/hod/reports/options', verifyToken, hodReportsController.getOptions);
router.get('/hod/reports/:category', verifyToken, hodReportsController.getReport);
router.get('/overview', academicController.getDepartmentOverview);
router.get('/faculties', academicController.getFaculties);
router.get('/hod/faculties/:facultyId/dossier', verifyToken, academicController.getHodFacultyDossier);
router.get('/hod/students', verifyToken, academicController.getHodStudents);
router.get('/hod/practical-batches', verifyToken, academicController.getHodPracticalBatches);
router.post('/hod/practical-batches', verifyToken, academicController.createHodPracticalBatch);
router.delete('/hod/practical-batches/:batchId', verifyToken, academicController.deleteHodPracticalBatch);
router.post('/hod/practical-batches/:batchId/assign', verifyToken, academicController.assignStudentsToPracticalBatch);
router.delete('/hod/practical-batches/:batchId/students/:usn', verifyToken, academicController.removeStudentFromPracticalBatch);
router.get('/hod/attendance', verifyToken, academicController.getHodAttendance);
router.get('/hod/students/:usn/assessment-report', verifyToken, academicController.getHodStudentAssessmentReport);
router.get('/subjects', academicController.getSubjects);
router.get('/curriculum-schemes', academicController.getCurriculumSchemes);
router.get('/curriculum-subjects', academicController.getCurriculumSubjects);
router.post('/curriculum-subjects', academicController.createCurriculumSubject);
router.post('/curriculum-subjects/bulk', verifyToken, academicController.bulkImportCurriculumSubjects);
router.put('/curriculum-subjects/:id', academicController.updateCurriculumSubject);
router.get('/allocations', academicController.getAllocations);
router.post('/allocate', academicController.saveAllocations);
router.get('/subject-allotments', academicController.getSubjectAllotments);
router.post('/subject-allotments', verifyToken, require('../middleware/requireHodAllotment'), academicController.createSubjectAllotment);
router.post('/subject-allotments/bulk', verifyToken, require('../middleware/requireHodAllotment'), academicController.bulkCreateSubjectAllotments);

// Faculty Specific Endpoints
router.get('/faculty-leave-requests/colleagues', verifyToken, facultyLeaveController.listDepartmentColleagues);
router.get('/faculty-leave-requests', verifyToken, facultyLeaveController.listFacultyLeaves);
router.post('/faculty-leave-requests', verifyToken, facultyLeaveController.createFacultyLeave);
router.get('/faculty-events', verifyToken, facultyEventsController.listFacultyEvents);
router.post('/faculty-events', verifyToken, requireFaculty, optionalEventReportUpload, facultyEventsController.createFacultyEvent);
router.put('/faculty-events/:id', verifyToken, requireFaculty, optionalEventReportUpload, facultyEventsController.updateFacultyEvent);
router.delete('/faculty-events/:id', verifyToken, requireFaculty, facultyEventsController.deleteFacultyEvent);
router.get('/faculty-event-departments', verifyToken, facultyEventsController.listEventDepartments);
router.post('/faculty-event-departments', verifyToken, requireFaculty, facultyEventsController.addEventDepartment);
router.get('/faculty-timetable', verifyToken, requireFaculty, facultyTimetableController.getTimetable);
router.post('/faculty-timetable', verifyToken, requireFaculty, timetableUpload, facultyTimetableController.saveTimetable);
router.get('/faculty-subjects', verifyToken, academicController.getFacultyAssignedSubjects);
router.get('/faculty-subjects/:faculty_id', verifyToken, academicController.getFacultyAssignedSubjects);
router.get('/faculty-subject-roster', verifyToken, academicController.getFacultySubjectRoster);
router.get('/faculty-practical-batches', verifyToken, academicController.getFacultyPracticalBatches);
router.get('/faculty-attendance-report', verifyToken, academicController.getFacultyAttendanceReport);
router.get('/faculty-attendance-register', verifyToken, academicController.getFacultyAttendanceRegister);
router.post('/faculty-attendance', verifyToken, academicController.submitFacultyAttendance);
router.post('/faculty-ia-marks', verifyToken, academicController.submitFacultyIaMarks);

// Subject Resources: IA Question Papers, VTU Question Papers, Study Materials
router.get('/faculty-subject-resources/templates/:templateKey', verifyToken, facultySubjectResourcesController.downloadResourceTemplate);
router.get('/faculty-subject-resources', verifyToken, facultySubjectResourcesController.listSubjectResources);
router.get('/faculty-ia-templates/:kind', verifyToken, require('../controllers/iaTemplatesController').download);
router.post('/faculty-subject-resources', verifyToken, facultySubjectResourcesController.addSubjectResource);
router.get('/faculty-subject-resources/:id/file', verifyToken, facultySubjectResourcesController.getSubjectResourceFile);
router.delete('/faculty-subject-resources/:id', verifyToken, facultySubjectResourcesController.deleteSubjectResource);

// Faculty Achievements & Professional Portfolio (All 7 dynamic pill tabs)
router.get('/faculty-achievements', facultyAchievementsController.getFacultyAchievements);
router.get('/faculty-achievements/:section/:id/document', verifyToken, facultyAchievementsController.getAchievementDocument);
router.get('/faculty-achievements/:faculty_id', facultyAchievementsController.getFacultyAchievements);

// 1. Publications
router.post('/faculty-achievements/publications', facultyAchievementsController.addPublication);
router.delete('/faculty-achievements/publications/:id', facultyAchievementsController.deletePublication);

// 2. Patents
router.post('/faculty-achievements/patents', facultyAchievementsController.addPatent);
router.delete('/faculty-achievements/patents/:id', facultyAchievementsController.deletePatent);

// 3. Funding
router.post('/faculty-achievements/funding', facultyAchievementsController.addFunding);
router.delete('/faculty-achievements/funding/:id', facultyAchievementsController.deleteFunding);

// 4. Research
router.post('/faculty-achievements/research', facultyAchievementsController.addResearch);
router.delete('/faculty-achievements/research/:id', facultyAchievementsController.deleteResearch);

// 5. Awards
router.post('/faculty-achievements/awards', facultyAchievementsController.addAward);
router.delete('/faculty-achievements/awards/:id', facultyAchievementsController.deleteAward);

// 6. Workshops
router.post('/faculty-achievements/workshops', facultyAchievementsController.addWorkshop);
router.delete('/faculty-achievements/workshops/:id', facultyAchievementsController.deleteWorkshop);

// 7. FDP
router.post('/faculty-achievements/fdp', facultyAchievementsController.addFdp);
router.delete('/faculty-achievements/fdp/:id', facultyAchievementsController.deleteFdp);

// 8. University Responsibilities
router.post('/faculty-achievements/university-responsibilities', facultyAchievementsController.addUniversityResponsibility);
router.delete('/faculty-achievements/university-responsibilities/:id', facultyAchievementsController.deleteUniversityResponsibility);

// Student Academic Grades & Attendance Ledger
router.get('/student-grades/:usn', verifyToken, academicController.getStudentGrades);

// Student Extracurricular Activities (Tab 3)
function requireActivityOwner(req, res, next) {
  if (req.user.role !== 'student' || String(req.user.username || '').trim().toUpperCase() !== req.params.usn.trim().toUpperCase()) {
    return res.status(403).json({ message: 'You can only access your own extracurricular activities.' });
  }
  next();
}
router.get('/student-activities/:usn', verifyToken, requireActivityOwner, academicController.getStudentActivities);
router.post('/student-activities/:usn', verifyToken, requireActivityOwner, academicController.addStudentActivity);

// Authenticated, one-way faculty -> allocated students messaging.
const messageController = require('../controllers/facultyStudentMessageController');
const { rateLimit } = require('express-rate-limit');
const theoryGenerationLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: req => `faculty:${req.user.id}`, skip: () => process.env.NODE_ENV !== 'production', skipFailedRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, message: { code: 'APP_GENERATION_LIMIT', message: 'You have generated ten plans in fifteen minutes. Please wait before generating another.' } });
const lessonPlanController = require('../controllers/facultyLessonPlanController');
const hodLessonPlanController = require('../controllers/hodLessonPlanController');
const lessonPlanNotifications = require('../controllers/lessonPlanNotificationController');
router.get('/faculty-lesson-plan/notifications', verifyToken, requireFaculty, lessonPlanNotifications.list);
router.post('/faculty-lesson-plan/notifications/:id/read', verifyToken, requireFaculty, lessonPlanNotifications.read);
router.get('/hod/lesson-plans', verifyToken, hodLessonPlanController.list);
router.get('/hod/lesson-plans/:id', verifyToken, hodLessonPlanController.detail);
router.post('/hod/lesson-plans/:id/review', verifyToken, hodLessonPlanController.review);
router.get('/faculty-lesson-plan', verifyToken, requireFaculty, lessonPlanController.load);
router.post('/faculty-lesson-plan', verifyToken, requireFaculty, lessonPlanController.save);
router.post('/faculty-lesson-plan/generate', verifyToken, requireFaculty, theoryGenerationLimit, require('../middleware/syllabusUpload'), require('../controllers/theoryLessonController').generate);
const messageSendLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many message requests. Please try again later.' } });
router.get('/messages/classes', verifyToken, messageController.classes);
router.get('/messages/classes/:allocation_id/students', verifyToken, messageController.roster);
router.get('/messages/sent', verifyToken, messageController.sent);
router.get('/messages/inbox', verifyToken, messageController.inbox);
router.post('/messages', verifyToken, messageSendLimit, messageController.send);
router.post('/messages/:message_id/read', verifyToken, messageController.read);
// Guard legacy URLs too; they never return old global broadcasts.
router.get('/messages/faculty/:faculty_id', verifyToken, messageController.sent);
router.get('/messages/student/:usn', verifyToken, messageController.inbox);
router.post('/messages/:message_id/read/:usn', verifyToken, messageController.read);

module.exports = router;
