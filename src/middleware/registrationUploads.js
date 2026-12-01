const multer = require('multer');

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const parseUploads = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 2,
    fileSize: 2 * 1024 * 1024,
    fields: 1,
    fieldSize: 10 * 1024 * 1024,
    fieldArrayIndexLimit: 0,
  },
  fileFilter(req, file, callback) {
    if (!imageTypes.has(file.mimetype)) {
      return callback(new Error('Choose a JPEG, PNG, or WebP image.'));
    }
    callback(null, true);
  },
}).fields([
  { name: 'profilePhoto', maxCount: 1 },
  { name: 'signature', maxCount: 1 },
]);

module.exports = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();

  parseUploads(req, res, (error) => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Photo and signature images must each be 2 MB or smaller.'
        : error instanceof multer.MulterError
          ? 'Invalid registration attachments or registration data exceeds the upload limit.'
          : 'Unable to read the attachments. Choose JPEG, PNG, or WebP images.';
      return res.status(400).json({ message });
    }
    try {
      const data = JSON.parse(req.body.registration);
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid registration data');
      }
      req.body = data;
    } catch {
      return res.status(400).json({ message: 'Valid registration details are required.' });
    }
    next();
  });
};
