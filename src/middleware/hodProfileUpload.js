const multer = require('multer');
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { files: 2, fileSize: 2 * 1024 * 1024, fields: 1, fieldSize: 12000 },
  fileFilter(req, file, next) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return next(new Error('Invalid photo type'));
    next(null, true);
  },
}).fields([{ name: 'profilePhoto', maxCount: 1 }, { name: 'signature', maxCount: 1 }]);

module.exports = (req, res, next) => {
  if (!req.is('multipart/form-data')) return res.status(400).json({ message: 'Submit profile details using the profile setup form.' });
  parse(req, res, error => {
    if (error) return res.status(400).json({ message: 'Choose JPEG, PNG, or WebP photo/signature images up to 2 MB each.' });
    try {
      const data = JSON.parse(req.body.profile);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid details');
      req.body = data;
      next();
    } catch { res.status(400).json({ message: 'Valid profile details are required.' }); }
  });
};
