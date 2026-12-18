const multer = require('multer');

const ALLOWED_EVENT_REPORT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 1,
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter(req, file, done) {
    if (!ALLOWED_EVENT_REPORT_MIMES.has(file.mimetype)) {
      return done(
        Object.assign(
          new Error('Upload a PDF, DOC, DOCX, PNG, JPG, or WEBP report file.'),
          { status: 400 },
        ),
      );
    }
    return done(null, true);
  },
}).single('report');

exports.optionalEventReportUpload = (req, res, next) => {
  upload(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Report file must be 10 MB or smaller.' });
    }
    return res.status(error.status || 400).json({
      message: error.message || 'Invalid event report file upload.',
    });
  });
};
