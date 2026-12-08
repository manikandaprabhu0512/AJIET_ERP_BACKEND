const db = require('../src/config/db');

db.query(`CREATE TABLE IF NOT EXISTS first_login_challenges (
  username VARCHAR(100) NOT NULL PRIMARY KEY,
  source VARCHAR(10) NOT NULL,
  session_hash CHAR(64) NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  password_snapshot VARCHAR(255) NOT NULL,
  user_json JSON NOT NULL,
  expires_at BIGINT NOT NULL,
  sent_at BIGINT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  window_start BIGINT NOT NULL,
  sends INT NOT NULL DEFAULT 1,
  grant_hash CHAR(64) NULL,
  grant_expires_at BIGINT NULL,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY unique_first_login_session (session_hash)
)`).then(() => console.log('First login OTP storage is ready.'))
  .catch(error => { console.error('OTP migration failed:', error.code); process.exitCode = 1; })
  .finally(() => db.end());
