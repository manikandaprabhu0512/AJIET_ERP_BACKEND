const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { ensureAccountBlockColumns } = require('../services/accountBlockSchema');

module.exports = async function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ message: 'Access denied. No authorization header provided.' });
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return res.status(401).json({ message: 'Invalid token format. Expected: Bearer <token>' });
  }

  const token = parts[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET || 'ajiet_super_secret_jwt_key_2026_secure');
  } catch (error) {
    return res.status(401).json({ code: error.name === 'TokenExpiredError' ? 'AUTH_SESSION_EXPIRED' : 'AUTH_SESSION_INVALID', message: 'Invalid or expired session. Please log in again.' });
  }
  try {
    await ensureAccountBlockColumns(db);
    if (decoded.role === 'hod') {
      const [[hod]] = await db.query(`SELECT f.is_first_login, f.is_blocked, hp.is_active FROM faculty f
        LEFT JOIN hod_profiles hp ON hp.faculty_id = f.faculty_id WHERE f.faculty_id = ? AND f.is_hod = TRUE`, [decoded.username]);
      if (!hod || hod.is_blocked) return res.status(403).json({ message: 'Your account has been restricted by the Super Admin.' });
      if (hod.is_first_login || hod.is_active === 0 || hod.is_active === false) return res.status(403).json({ message: 'Complete HOD email verification or contact the administrator if this account is inactive.' });
    }
    if (decoded.role === 'superadmin') {
      const [[adminRow]] = await db.query(
        "SELECT id, is_blocked FROM users WHERE id = ? AND UPPER(username) = UPPER(?) AND role = 'superadmin' LIMIT 1",
        [decoded.id, decoded.username],
      );
      if (!adminRow || adminRow.is_blocked) return res.status(403).json({ message: 'Super Admin access could not be verified.' });
    }
    if (['student', 'faculty'].includes(decoded.role)) {
      const [rows] = await db.query('SELECT is_first_login, is_blocked FROM users WHERE id = ? AND username = ? AND role = ?', [decoded.id, decoded.username, decoded.role]);
      let account = rows[0];
      if (!account && decoded.role === 'faculty') {
        const [faculty] = await db.query('SELECT is_first_login, is_blocked FROM faculty WHERE faculty_id = ? AND is_hod = FALSE', [decoded.username]);
        account = faculty[0];
      }
      if (account?.is_blocked) return res.status(403).json({ message: 'Your account has been restricted by the Super Admin.' });
      if (!account || account.is_first_login) return res.status(403).json({ message: 'Complete email verification and change your initial password before accessing the portal.' });
    }
    req.user = decoded;
    next();
  } catch (err) {
    console.error('Session account check failed:', err.code || err.name);
    return res.status(503).json({ message: 'Unable to verify your account right now. Please try again.' });
  }
};
