const multer = require('multer');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 2, fieldSize: 30 },
  fileFilter(req, file, next) {
    if (!/\.(pdf|txt)$/i.test(file.originalname)) return next(new Error('Invalid syllabus file type'));
    next(null, true);
  },
}).single('syllabus');

module.exports = (req, res, next) => upload(req, res, error => {
  if (error) return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'The syllabus must be 5 MB or smaller.' : 'Upload one syllabus PDF or TXT file up to 5 MB.' });
  if (!req.file) return res.status(400).json({ message: 'Upload a syllabus PDF or TXT file.' });
  next();
});
