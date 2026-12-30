ALTER TABLE students ADD COLUMN pronouns TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS student_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term TEXT NOT NULL DEFAULT 'Term 1, 2026',
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  strengths TEXT NOT NULL DEFAULT '',
  growth_areas TEXT NOT NULL DEFAULT '',
  recommendations TEXT NOT NULL DEFAULT '',
  effort_rating TEXT NOT NULL DEFAULT '',
  homework_rating TEXT NOT NULL DEFAULT '',
  participation_rating TEXT NOT NULL DEFAULT '',
  teacher_inputs TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'formal',
  model_used TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  student_read_at TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_student ON student_reports(student_id);
