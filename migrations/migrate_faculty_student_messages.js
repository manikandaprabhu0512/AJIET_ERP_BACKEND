const db = require('../src/config/db');

(async () => {
  await db.query(`CREATE TABLE IF NOT EXISTS faculty_student_messages (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    faculty_id VARCHAR(50) NOT NULL,
    faculty_name VARCHAR(200) NOT NULL,
    allocation_id INT NOT NULL,
    department VARCHAR(150) NOT NULL,
    subject_code VARCHAR(20) NOT NULL,
    subject_name VARCHAR(200) NOT NULL,
    semester TINYINT UNSIGNED NOT NULL,
    section VARCHAR(30) NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    subject VARCHAR(160) NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    recipient_mode VARCHAR(10) NOT NULL,
    recipient_count INT UNSIGNED NOT NULL,
    request_id CHAR(36) NOT NULL,
    content_hash CHAR(64) NOT NULL,
    sent_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_faculty_message_request (faculty_id, request_id),
    INDEX idx_message_sender (faculty_id, sent_at, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [[nameColumn]] = await db.query("SHOW COLUMNS FROM faculty_student_messages LIKE 'faculty_name'");
  if (nameColumn.Type === 'varchar(150)') await db.query('ALTER TABLE faculty_student_messages MODIFY faculty_name VARCHAR(200) NOT NULL');
  await db.query(`CREATE TABLE IF NOT EXISTS faculty_student_message_recipients (
    message_id INT UNSIGNED NOT NULL,
    student_user_id INT NOT NULL,
    usn VARCHAR(20) NOT NULL,
    student_name VARCHAR(150) NOT NULL,
    read_at DATETIME(3) NULL,
    PRIMARY KEY (message_id, student_user_id),
    INDEX idx_student_inbox (student_user_id, message_id),
    CONSTRAINT fk_message_recipient_message FOREIGN KEY (message_id) REFERENCES faculty_student_messages(id) ON DELETE CASCADE,
    CONSTRAINT fk_message_recipient_user FOREIGN KEY (student_user_id) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  console.log('Allocation-scoped faculty/student message storage is ready. Legacy broadcasts were not copied.');
})().catch(error => { console.error('Message migration failed:', error.code || error.message); process.exitCode = 1; })
  .finally(() => db.end());
