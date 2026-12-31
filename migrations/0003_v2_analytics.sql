ALTER TABLE assessments ADD COLUMN assessment_type TEXT NOT NULL DEFAULT 'summative';

CREATE TABLE IF NOT EXISTS assessment_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  max_marks REAL NOT NULL CHECK(max_marks > 0),
  skill_tag TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS question_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  marks REAL NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(question_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_questions_assessment ON assessment_questions(assessment_id);
CREATE INDEX IF NOT EXISTS idx_qscores_question ON question_scores(question_id);
CREATE INDEX IF NOT EXISTS idx_qscores_student ON question_scores(student_id);
