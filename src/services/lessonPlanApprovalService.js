const db = require('../config/db');
const storage = require('./facultyLessonPlans').createFacultyLessonPlans(db);
module.exports = require('./lessonPlanApprovals').createLessonPlanApprovals(db, storage);
