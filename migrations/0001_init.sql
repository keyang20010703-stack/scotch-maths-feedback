CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  year_level TEXT NOT NULL,
  term TEXT NOT NULL DEFAULT 'Term 1, 2026',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL REFERENCES classes(id),
  student_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL REFERENCES classes(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Topic Test',
  assessment_date TEXT NOT NULL,
  term TEXT NOT NULL DEFAULT 'Term 1, 2026',
  max_score REAL NOT NULL CHECK(max_score > 0),
  topic_focus TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score REAL NULL,
  absent INTEGER NOT NULL DEFAULT 0,
  mastery_level TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  strengths TEXT NOT NULL DEFAULT '',
  next_steps TEXT NOT NULL DEFAULT '',
  student_read_at TEXT NULL,
  student_reflection TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(assessment_id, student_id)
);

CREATE TABLE IF NOT EXISTS general_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term TEXT NOT NULL DEFAULT 'Term 1, 2026',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  student_read_at TEXT NULL,
  student_reflection TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comment_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  body TEXT NOT NULL,
  target_field TEXT NOT NULL CHECK(target_field IN ('comment', 'strengths', 'next_steps')),
  category TEXT NOT NULL DEFAULT 'General',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('teacher', 'student')),
  student_id INTEGER NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
CREATE INDEX IF NOT EXISTS idx_assessments_class ON assessments(class_id);
CREATE INDEX IF NOT EXISTS idx_entries_assessment ON feedback_entries(assessment_id);
CREATE INDEX IF NOT EXISTS idx_entries_student ON feedback_entries(student_id);
CREATE INDEX IF NOT EXISTS idx_notes_student ON general_notes(student_id);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id);
