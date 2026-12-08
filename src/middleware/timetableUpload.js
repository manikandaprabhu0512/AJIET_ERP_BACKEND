const multer = require('multer');

const parse = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 2, fieldSize: 100 },
  fileFilter(req, file, done) {
    done(null, ['application/pdf', 'image/png', 'image/jpeg'].includes(file.mimetype));
  },
}).single('timetable');

exports.requireFaculty = (req, res, next) => {
  if (req.user.role !== 'faculty') return res.status(403).json({ message: 'Faculty access is required.' });
  if (!Number.isInteger(req.user.id)) return res.status(401).json({ message: 'Please log out and log in again with your faculty account.' });
  next();
};

exports.timetableUpload = (req, res, next) => parse(req, res, (error) => {
  if (error) return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'Timetable must be 5 MB or smaller.' : 'Upload one PDF, PNG, or JPEG timetable.' });
  if (!req.file) return res.status(400).json({ message: 'Choose a PDF, PNG, or JPEG timetable.' });
  next();
});
