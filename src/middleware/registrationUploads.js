const multer = require('multer');

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const parseUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 2,
    fileSize: 2 * 1024 * 1024,
    fields: 1,
    fieldSize: 10 * 1024 * 1024,
    fieldArrayIndexLimit: 0,
  },
  fileFilter(req, file, callback) {
    if (!imageTypes.includes(file.mimetype)) {
      return callback(new Error('Unsupported registration image type'));
    }
    callback(null, true);
  },
}).fields([
  { name: 'profilePhoto', maxCount: 1 },
  { name: 'signature', maxCount: 1 },
]);

module.exports = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return res.status(400).json({ message: 'A profile photo and signature are required.' });
  }

  parseUpload(req, res, (error) => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Photo and signature images must each be 2 MB or smaller.'
        : 'Invalid registration upload. Choose JPEG, PNG, or WebP images.';
      return res.status(400).json({ message });
    }

    try {
      const data = JSON.parse(req.body.registration);
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid registration details');
      }
      req.body = data;
    } catch {
      return res.status(400).json({ message: 'Valid registration details are required.' });
    }

    if (!req.files?.profilePhoto?.[0] || !req.files?.signature?.[0]) {
      return res.status(400).json({ message: 'A profile photo and signature are required.' });
    }

    next();
  });
};
