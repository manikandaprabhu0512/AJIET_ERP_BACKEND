const bcrypt = require('bcryptjs');

// Legacy hashes remain usable until the account password is changed.
const isLegacyHash = value => typeof value === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
async function matchesPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  if (isLegacyHash(stored)) return bcrypt.compare(password, stored);
  return password === stored;
}
module.exports = { matchesPassword, isLegacyHash };
