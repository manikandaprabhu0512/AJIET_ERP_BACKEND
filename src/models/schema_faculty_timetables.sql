CREATE TABLE IF NOT EXISTS faculty_timetables (
  user_id INT NOT NULL,
  academic_year VARCHAR(7) NOT NULL,
  semester ENUM('Odd', 'Even') NOT NULL,
  public_id VARCHAR(255) NOT NULL,
  resource_type ENUM('image', 'raw') NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, academic_year, semester),
  CONSTRAINT fk_faculty_timetable_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
