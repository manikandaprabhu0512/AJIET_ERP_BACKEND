const multer = require('multer');

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const parseOptionalUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 2,
    fileSize: 2 * 1024 * 1024,
    fields: 2,
    fieldSize: 10 * 1024 * 1024,
    fieldArrayIndexLimit: 0,
  },
  fileFilter(req, file, callback) {
    if (!imageTypes.includes(file.mimetype)) {
      return callback(new Error('Unsupported profile image type'));
    }
    callback(null, true);
  },
}).fields([
  { name: 'profilePhoto', maxCount: 1 },
  { name: 'signature', maxCount: 1 },
]);

module.exports = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return next();
  }

  parseOptionalUpload(req, res, (error) => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Photo and signature images must each be 2 MB or smaller.'
        : 'Invalid image upload. Choose JPEG, PNG, or WebP images.';
      return res.status(400).json({ message });
    }

    try {
      const raw = req.body.profile || req.body.registration;
      const data = typeof raw === 'string' ? JSON.parse(raw) : {};
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid profile details');
      }
      req.body = data;
    } catch {
      return res.status(400).json({ message: 'Valid profile details are required.' });
    }

    next();
  });
};
