import { Hono, type Context } from 'hono';
import type { AuthSession, Env } from './types';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  getSession,
  hashSecret,
  setSessionCookie,
  verifySecret,
} from './auth';
import { ensureSeeded, getPublicSettings, getSetting, setSetting } from './seed';
import {
  ALLOWED_GEMINI_MODELS,
  draftEntryFeedbackWithGemini,
  generateStudentReportWithGemini,
  getAiStatus,
  normalizeModel,
  testGeminiConnection,
} from './ai';

type AppEnv = {
  Bindings: Env;
};

const app = new Hono<AppEnv>();

async function readJson<T extends Record<string, unknown>>(c: Context<AppEnv>): Promise<Partial<T>> {
  try {
    return (await c.req.json()) as Partial<T>;
  } catch {
    return {};
  }
}

async function getStudentById(db: D1Database, studentId: number) {
  return db
    .prepare(
      `SELECT s.id, s.class_id, c.name as class_name, c.year_level, s.student_code, s.name, s.pronouns, s.active
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .bind(studentId)
    .first<{
      id: number;
      class_id: number;
      class_name: string;
      year_level: string;
      student_code: string;
      name: string;
      pronouns: string;
      active: number;
    }>();
}

async function generateStudentCode(db: D1Database, className: string): Promise<string> {
  const digitMatch = className.match(/\d+/);
  const yearPrefix = digitMatch ? digitMatch[0].slice(0, 2) : '10';
  for (let attempt = 0; attempt < 50; attempt++) {
    const num = Math.floor(10 + Math.random() * 89);
    const code = `SC${yearPrefix}${num}`;
    const existing = await db
      .prepare('SELECT id FROM students WHERE student_code = ?')
      .bind(code)
      .first();
    if (!existing) return code;
  }
  return `SC${Date.now().toString().slice(-5)}`;
}

function generatePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function validatePin(pin: string): string | null {
  const trimmed = pin.trim();
  if (trimmed.length < 4 || trimmed.length > 20) {
    return 'PIN / passcode must be between 4 and 20 characters.';
  }
  if (/\s/.test(trimmed)) {
    return 'PIN / passcode cannot contain spaces.';
  }
  return null;
}

async function requireTeacher(c: Context<AppEnv>): Promise<AuthSession | null> {
  const session = await getSession(c);
  if (!session || session.role !== 'teacher') return null;
  return session;
}

async function requireStudent(c: Context<AppEnv>): Promise<AuthSession | null> {
  const session = await getSession(c);
  if (!session || session.role !== 'student' || !session.studentId) return null;
  return session;
}

// Seed on first API request
app.use('/api/*', async (c, next) => {
  await ensureSeeded(c.env.DB);
  await next();
});

// ================= PUBLIC & AUTH =================

app.get('/api/bootstrap', async (c) => {
  const settings = await getPublicSettings(c.env.DB);
  const session = await getSession(c);

  if (session?.role === 'teacher') {
    return c.json({
      authenticated: true,
      role: 'teacher',
      student: null,
      settings,
    });
  }

  if (session?.role === 'student' && session.studentId) {
    const student = await getStudentById(c.env.DB, session.studentId);
    if (student && student.active === 1) {
      return c.json({
        authenticated: true,
        role: 'student',
        student,
        settings,
      });
    }
    await deleteSession(c.env.DB, session.token);
    clearSessionCookie(c);
  }

  // Only expose minimal class/student picker list if teacher explicitly enabled it
  if (settings.allowNamePicker) {
    const [{ results: classes }, { results: roster }] = await Promise.all([
      c.env.DB.prepare(
        'SELECT id, name, year_level, term FROM classes WHERE archived = 0 ORDER BY year_level, name'
      ).all<{ id: number; name: string; year_level: string; term: string }>(),
      c.env.DB.prepare(
        `SELECT s.id, s.class_id, s.student_code, s.name
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.active = 1 AND c.archived = 0
         ORDER BY s.name`
      ).all<{ id: number; class_id: number; student_code: string; name: string }>(),
    ]);

    return c.json({
      authenticated: false,
      role: null,
      student: null,
      settings,
      classes,
      roster,
    });
  }

  return c.json({
    authenticated: false,
    role: null,
    student: null,
    settings,
  });
});

app.post('/api/auth/student-login', async (c) => {
  const body = await readJson<{ studentId: number; studentCode: string; pin: string }>(c);
  const pin = String(body.pin ?? '').trim();
  if (!pin) {
    return c.json({ error: 'Please enter your PIN.' }, 400);
  }

  let row: { id: number; pin_hash: string; active: number } | null = null;
  if (typeof body.studentId === 'number' && Number.isInteger(body.studentId)) {
    const settings = await getPublicSettings(c.env.DB);
    if (!settings.allowNamePicker) {
      return c.json({ error: 'Please sign in with your Student Code.' }, 403);
    }
    row = await c.env.DB.prepare('SELECT id, pin_hash, active FROM students WHERE id = ?')
      .bind(body.studentId)
      .first();
  } else if (body.studentCode && body.studentCode.trim()) {
    row = await c.env.DB.prepare('SELECT id, pin_hash, active FROM students WHERE UPPER(student_code) = ?')
      .bind(body.studentCode.trim().toUpperCase())
      .first();
  } else {
    return c.json({ error: 'Please enter your Student Code.' }, 400);
  }

  if (!row || row.active !== 1) {
    return c.json({ error: 'Invalid student code or PIN.' }, 401);
  }

  const valid = await verifySecret(pin, row.pin_hash);
  if (!valid) {
    return c.json({ error: 'Invalid student code or PIN.' }, 401);
  }

  const token = await createSession(c.env.DB, 'student', row.id);
  setSessionCookie(c, token);

  const [student, settings] = await Promise.all([
    getStudentById(c.env.DB, row.id),
    getPublicSettings(c.env.DB),
  ]);

  return c.json({
    authenticated: true,
    role: 'student',
    student,
    settings,
  });
});

app.post('/api/auth/teacher-login', async (c) => {
  const body = await readJson<{ passcode: string }>(c);
  const passcode = String(body.passcode ?? '').trim();
  if (!passcode) {
    return c.json({ error: 'Please enter the teacher passcode.' }, 400);
  }

  const storedHash = await getSetting(c.env.DB, 'teacher_passcode_hash');
  const valid = storedHash ? await verifySecret(passcode, storedHash) : false;
  if (!valid) {
    return c.json({ error: 'Incorrect teacher passcode.' }, 401);
  }

  const token = await createSession(c.env.DB, 'teacher', null);
  setSessionCookie(c, token);
  const settings = await getPublicSettings(c.env.DB);

  return c.json({
    authenticated: true,
    role: 'teacher',
    student: null,
    settings,
  });
});

app.post('/api/auth/logout', async (c) => {
  const session = await getSession(c);
  if (session) {
    await deleteSession(c.env.DB, session.token);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

// ================= STUDENT PORTAL (STRICTLY SCOPED TO session.studentId) =================

app.get('/api/student/dashboard', async (c) => {
  const session = await requireStudent(c);
  if (!session || !session.studentId) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const student = await getStudentById(c.env.DB, session.studentId);
  if (!student || student.active !== 1) {
    await deleteSession(c.env.DB, session.token);
    clearSessionCookie(c);
    return c.json({ error: 'Account inactive.' }, 401);
  }

  const [settings, { results: resultsRows }, { results: noteRows }, { results: reportRows }] =
    await Promise.all([
      getPublicSettings(c.env.DB),
      c.env.DB.prepare(
        `SELECT
           fe.id as entry_id,
           a.id as assessment_id,
           a.title,
           a.category,
           a.assessment_date,
           a.term,
           a.max_score,
           a.topic_focus,
           a.description,
           fe.score,
           fe.absent,
           fe.mastery_level,
           fe.comment,
           fe.strengths,
           fe.next_steps,
           fe.student_read_at,
           fe.student_reflection,
           fe.updated_at
         FROM feedback_entries fe
         JOIN assessments a ON a.id = fe.assessment_id
         WHERE fe.student_id = ?
           AND a.published = 1
           AND (
             fe.score IS NOT NULL
             OR fe.absent = 1
             OR TRIM(fe.comment) != ''
             OR TRIM(fe.strengths) != ''
             OR TRIM(fe.next_steps) != ''
           )
         ORDER BY a.assessment_date DESC, a.id DESC`
      )
        .bind(session.studentId)
        .all(),
      c.env.DB.prepare(
        `SELECT id, term, title, body, student_read_at, student_reflection, created_at, updated_at
         FROM general_notes
         WHERE student_id = ? AND published = 1
         ORDER BY created_at DESC, id DESC`
      )
        .bind(session.studentId)
        .all(),
      c.env.DB.prepare(
        `SELECT id, term, title, summary, strengths, growth_areas, recommendations,
                effort_rating, homework_rating, participation_rating,
                student_read_at, created_at, updated_at
         FROM student_reports
         WHERE student_id = ? AND published = 1
         ORDER BY updated_at DESC, id DESC`
      )
        .bind(session.studentId)
        .all(),
    ]);

  return c.json({
    student,
    settings,
    results: resultsRows,
    notes: noteRows,
    reports: reportRows,
  });
});

app.post('/api/student/reports/:reportId/acknowledge', async (c) => {
  const session = await requireStudent(c);
  if (!session || !session.studentId) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const reportId = Number(c.req.param('reportId'));
  if (!Number.isInteger(reportId)) {
    return c.json({ error: 'Invalid report ID.' }, 400);
  }

  const owned = await c.env.DB.prepare(
    'SELECT id, student_read_at FROM student_reports WHERE id = ? AND student_id = ? AND published = 1'
  )
    .bind(reportId, session.studentId)
    .first<{ id: number; student_read_at: string | null }>();

  if (!owned) {
    return c.json({ error: 'Report not found.' }, 404);
  }

  const readAt = owned.student_read_at ?? new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE student_reports SET student_read_at = ? WHERE id = ? AND student_id = ?'
  )
    .bind(readAt, reportId, session.studentId)
    .run();

  return c.json({ ok: true, student_read_at: readAt });
});

app.post('/api/student/results/:entryId/acknowledge', async (c) => {
  const session = await requireStudent(c);
  if (!session || !session.studentId) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const entryId = Number(c.req.param('entryId'));
  if (!Number.isInteger(entryId)) {
    return c.json({ error: 'Invalid result ID.' }, 400);
  }

  const body = await readJson<{ reflection: string }>(c);
  const settings = await getPublicSettings(c.env.DB);

  // Verify ownership AND published status strictly on server
  const owned = await c.env.DB.prepare(
    `SELECT fe.id, fe.student_read_at, fe.student_reflection
     FROM feedback_entries fe
     JOIN assessments a ON a.id = fe.assessment_id
     WHERE fe.id = ? AND fe.student_id = ? AND a.published = 1`
  )
    .bind(entryId, session.studentId)
    .first<{ id: number; student_read_at: string | null; student_reflection: string }>();

  if (!owned) {
    return c.json({ error: 'Feedback entry not found.' }, 404);
  }

  const now = new Date().toISOString();
  const readAt = owned.student_read_at ?? now;
  const reflection =
    settings.allowStudentReflection && typeof body.reflection === 'string'
      ? body.reflection.trim().slice(0, 500)
      : owned.student_reflection;

  await c.env.DB.prepare(
    'UPDATE feedback_entries SET student_read_at = ?, student_reflection = ? WHERE id = ? AND student_id = ?'
  )
    .bind(readAt, reflection, entryId, session.studentId)
    .run();

  return c.json({ ok: true, student_read_at: readAt, student_reflection: reflection });
});

app.post('/api/student/notes/:noteId/acknowledge', async (c) => {
  const session = await requireStudent(c);
  if (!session || !session.studentId) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const noteId = Number(c.req.param('noteId'));
  if (!Number.isInteger(noteId)) {
    return c.json({ error: 'Invalid note ID.' }, 400);
  }

  const body = await readJson<{ reflection: string }>(c);
  const settings = await getPublicSettings(c.env.DB);

  const owned = await c.env.DB.prepare(
    'SELECT id, student_read_at, student_reflection FROM general_notes WHERE id = ? AND student_id = ? AND published = 1'
  )
    .bind(noteId, session.studentId)
    .first<{ id: number; student_read_at: string | null; student_reflection: string }>();

  if (!owned) {
    return c.json({ error: 'Note not found.' }, 404);
  }

  const now = new Date().toISOString();
  const readAt = owned.student_read_at ?? now;
  const reflection =
    settings.allowStudentReflection && typeof body.reflection === 'string'
      ? body.reflection.trim().slice(0, 500)
      : owned.student_reflection;

  await c.env.DB.prepare(
    'UPDATE general_notes SET student_read_at = ?, student_reflection = ? WHERE id = ? AND student_id = ?'
  )
    .bind(readAt, reflection, noteId, session.studentId)
    .run();

  return c.json({ ok: true, student_read_at: readAt, student_reflection: reflection });
});

app.post('/api/student/change-pin', async (c) => {
  const session = await requireStudent(c);
  if (!session || !session.studentId) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const body = await readJson<{ currentPin: string; newPin: string }>(c);
  const currentPin = String(body.currentPin ?? '').trim();
  const newPin = String(body.newPin ?? '').trim();

  const pinErr = validatePin(newPin);
  if (pinErr) {
    return c.json({ error: pinErr }, 400);
  }

  const row = await c.env.DB.prepare('SELECT pin_hash FROM students WHERE id = ?')
    .bind(session.studentId)
    .first<{ pin_hash: string }>();

  if (!row || !(await verifySecret(currentPin, row.pin_hash))) {
    return c.json({ error: 'Current PIN is incorrect.' }, 400);
  }

  const nextHash = await hashSecret(newPin);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE students SET pin_hash = ? WHERE id = ?').bind(nextHash, session.studentId),
    c.env.DB.prepare('DELETE FROM sessions WHERE student_id = ? AND token != ?').bind(
      session.studentId,
      session.token
    ),
  ]);

  return c.json({ ok: true });
});

// ================= TEACHER PORTAL =================

app.get('/api/teacher/overview', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const [
    settings,
    ai,
    { results: classes },
    { results: students },
    { results: assessments },
    { results: templates },
    { results: reports },
    readStats,
  ] = await Promise.all([
    getPublicSettings(c.env.DB),
    getAiStatus(c.env),
    c.env.DB.prepare(
      `SELECT
         c.id, c.name, c.year_level, c.term, c.archived, c.created_at,
         (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) as student_count,
         (SELECT COUNT(*) FROM assessments a WHERE a.class_id = c.id) as assessment_count
       FROM classes c
       WHERE c.archived = 0
       ORDER BY c.year_level, c.name`
    ).all(),
    c.env.DB.prepare(
      `SELECT
         s.id, s.class_id, c.name as class_name, c.year_level, s.student_code, s.name, s.pronouns, s.active, s.created_at,
         (SELECT COUNT(*) FROM feedback_entries fe WHERE fe.student_id = s.id AND fe.score IS NOT NULL AND fe.absent = 0) as graded_count,
         (SELECT ROUND(AVG((fe.score * 100.0) / a.max_score), 1)
            FROM feedback_entries fe
            JOIN assessments a ON a.id = fe.assessment_id
           WHERE fe.student_id = s.id AND fe.score IS NOT NULL AND fe.absent = 0 AND a.max_score > 0) as avg_percentage,
         (SELECT COUNT(*)
            FROM feedback_entries fe
            JOIN assessments a ON a.id = fe.assessment_id
           WHERE fe.student_id = s.id AND a.published = 1 AND fe.student_read_at IS NULL
             AND (fe.score IS NOT NULL OR fe.absent = 1 OR TRIM(fe.comment) != '' OR TRIM(fe.strengths) != '' OR TRIM(fe.next_steps) != '')) as unread_count,
         (SELECT COUNT(*) FROM general_notes gn WHERE gn.student_id = s.id) as notes_count,
         (SELECT COUNT(*) FROM student_reports sr WHERE sr.student_id = s.id) as reports_count,
         (SELECT sr.published FROM student_reports sr WHERE sr.student_id = s.id ORDER BY sr.updated_at DESC, sr.id DESC LIMIT 1) as latest_report_published
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE c.archived = 0
       ORDER BY c.year_level, c.name, s.name`
    ).all(),
    c.env.DB.prepare(
      `SELECT
         a.id, a.class_id, c.name as class_name, c.year_level,
         a.title, a.category, a.assessment_date, a.term, a.max_score,
         a.topic_focus, a.description, a.published, a.created_at, a.updated_at,
         (SELECT COUNT(*) FROM students s WHERE s.class_id = a.class_id AND s.active = 1) as total_students,
         (SELECT COUNT(*) FROM feedback_entries fe WHERE fe.assessment_id = a.id AND (fe.score IS NOT NULL OR fe.absent = 1)) as graded_count,
         (SELECT COUNT(*) FROM feedback_entries fe WHERE fe.assessment_id = a.id AND (TRIM(fe.comment) != '' OR TRIM(fe.strengths) != '' OR TRIM(fe.next_steps) != '')) as feedback_count,
         (SELECT COUNT(*) FROM feedback_entries fe WHERE fe.assessment_id = a.id AND fe.student_read_at IS NOT NULL) as read_count,
         (SELECT ROUND(AVG((fe.score * 100.0) / a.max_score), 1)
            FROM feedback_entries fe
           WHERE fe.assessment_id = a.id AND fe.score IS NOT NULL AND fe.absent = 0 AND a.max_score > 0) as avg_percentage
       FROM assessments a
       JOIN classes c ON c.id = a.class_id
       WHERE c.archived = 0
       ORDER BY a.assessment_date DESC, a.id DESC`
    ).all(),
    c.env.DB.prepare(
      'SELECT id, label, body, target_field, category, sort_order FROM comment_templates ORDER BY sort_order ASC, id ASC'
    ).all(),
    c.env.DB.prepare(
      `SELECT sr.*, s.name as student_name, s.student_code, s.class_id, c.name as class_name
       FROM student_reports sr
       JOIN students s ON s.id = sr.student_id
       JOIN classes c ON c.id = s.class_id
       WHERE c.archived = 0
       ORDER BY sr.updated_at DESC, sr.id DESC`
    ).all(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) as published_entries,
         SUM(CASE WHEN fe.student_read_at IS NOT NULL THEN 1 ELSE 0 END) as read_entries
       FROM feedback_entries fe
       JOIN assessments a ON a.id = fe.assessment_id
       WHERE a.published = 1
         AND (fe.score IS NOT NULL OR fe.absent = 1 OR TRIM(fe.comment) != '' OR TRIM(fe.strengths) != '' OR TRIM(fe.next_steps) != '')`
    ).first<{ published_entries: number; read_entries: number | null }>(),
  ]);

  const activeStudents = students.filter((s: Record<string, unknown>) => s.active === 1).length;
  const publishedAssessments = assessments.filter((a: Record<string, unknown>) => a.published === 1).length;
  const draftAssessments = assessments.length - publishedAssessments;
  const pubEntries = Number(readStats?.published_entries ?? 0);
  const readEntries = Number(readStats?.read_entries ?? 0);

  return c.json({
    settings,
    ai,
    classes,
    students,
    assessments,
    templates,
    reports,
    stats: {
      activeStudents,
      totalAssessments: assessments.length,
      publishedAssessments,
      draftAssessments,
      publishedEntries: pubEntries,
      readEntries,
    },
  });
});

// ---- Assessments ----

app.post('/api/teacher/assessments', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    classId: number;
    title: string;
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
    published: boolean;
  }>(c);

  const title = String(body.title ?? '').trim();
  const classId = Number(body.classId);
  const maxScore = Number(body.maxScore);
  if (!title) return c.json({ error: 'Assessment title is required.' }, 400);
  if (!Number.isInteger(classId)) return c.json({ error: 'Select a valid class.' }, 400);
  if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) {
    return c.json({ error: 'Max score must be between 1 and 1000.' }, 400);
  }

  const cls = await c.env.DB.prepare('SELECT id, term FROM classes WHERE id = ?')
    .bind(classId)
    .first<{ id: number; term: string }>();
  if (!cls) return c.json({ error: 'Class not found.' }, 404);

  const now = new Date().toISOString();
  const assessmentDate = (body.assessmentDate || now.slice(0, 10)).slice(0, 10);
  const category = String(body.category || 'Topic Test').trim() || 'Topic Test';
  const term = String(body.term || cls.term || 'Term 1, 2026').trim();
  const topicFocus = String(body.topicFocus || '').trim();
  const description = String(body.description || '').trim();
  const published = body.published ? 1 : 0;

  const res = await c.env.DB.prepare(
    `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(classId, title, category, assessmentDate, term, maxScore, topicFocus, description, published, now, now)
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
});

app.patch('/api/teacher/assessments/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM assessments WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Assessment not found.' }, 404);

  const body = await readJson<{
    title: string;
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
    published: boolean;
  }>(c);

  const title = body.title !== undefined ? String(body.title).trim() : String(existing.title);
  if (!title) return c.json({ error: 'Title cannot be empty.' }, 400);

  const maxScore = body.maxScore !== undefined ? Number(body.maxScore) : Number(existing.max_score);
  if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) {
    return c.json({ error: 'Max score must be between 1 and 1000.' }, 400);
  }

  const category = body.category !== undefined ? String(body.category).trim() : String(existing.category);
  const assessmentDate =
    body.assessmentDate !== undefined ? String(body.assessmentDate).slice(0, 10) : String(existing.assessment_date);
  const term = body.term !== undefined ? String(body.term).trim() : String(existing.term);
  const topicFocus =
    body.topicFocus !== undefined ? String(body.topicFocus).trim() : String(existing.topic_focus);
  const description =
    body.description !== undefined ? String(body.description).trim() : String(existing.description);
  const published =
    body.published !== undefined ? (body.published ? 1 : 0) : Number(existing.published);

  await c.env.DB.prepare(
    `UPDATE assessments
     SET title = ?, category = ?, assessment_date = ?, term = ?, max_score = ?, topic_focus = ?, description = ?, published = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(title, category, assessmentDate, term, maxScore, topicFocus, description, published, new Date().toISOString(), id)
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/assessments/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM feedback_entries WHERE assessment_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM assessments WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

app.get('/api/teacher/assessments/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  const assessment = await c.env.DB.prepare(
    `SELECT a.*, c.name as class_name, c.year_level
     FROM assessments a
     JOIN classes c ON c.id = a.class_id
     WHERE a.id = ?`
  )
    .bind(id)
    .first<{
      id: number;
      class_id: number;
      class_name: string;
      year_level: string;
      title: string;
      category: string;
      assessment_date: string;
      term: string;
      max_score: number;
      topic_focus: string;
      description: string;
      published: number;
      created_at: string;
      updated_at: string;
    }>();

  if (!assessment) return c.json({ error: 'Assessment not found.' }, 404);

  const { results: rows } = await c.env.DB.prepare(
    `SELECT
       s.id as student_id,
       s.name as student_name,
       s.student_code,
       s.active as student_active,
       fe.id as entry_id,
       fe.score,
       COALESCE(fe.absent, 0) as absent,
       COALESCE(fe.mastery_level, '') as mastery_level,
       COALESCE(fe.comment, '') as comment,
       COALESCE(fe.strengths, '') as strengths,
       COALESCE(fe.next_steps, '') as next_steps,
       fe.student_read_at,
       COALESCE(fe.student_reflection, '') as student_reflection,
       fe.updated_at
     FROM students s
     LEFT JOIN feedback_entries fe
       ON fe.student_id = s.id AND fe.assessment_id = ?
     WHERE s.class_id = ? AND (s.active = 1 OR fe.id IS NOT NULL)
     ORDER BY s.name ASC`
  )
    .bind(id, assessment.class_id)
    .all();

  return c.json({ assessment, entries: rows });
});

app.put('/api/teacher/assessments/:id/entries/:studentId', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const assessmentId = Number(c.req.param('id'));
  const studentId = Number(c.req.param('studentId'));
  if (!Number.isInteger(assessmentId) || !Number.isInteger(studentId)) {
    return c.json({ error: 'Invalid ID.' }, 400);
  }

  const assessment = await c.env.DB.prepare('SELECT id, max_score FROM assessments WHERE id = ?')
    .bind(assessmentId)
    .first<{ id: number; max_score: number }>();
  if (!assessment) return c.json({ error: 'Assessment not found.' }, 404);

  const student = await c.env.DB.prepare('SELECT id FROM students WHERE id = ?')
    .bind(studentId)
    .first<{ id: number }>();
  if (!student) return c.json({ error: 'Student not found.' }, 404);

  const body = await readJson<{
    score: number | null;
    absent: boolean;
    masteryLevel: string;
    comment: string;
    strengths: string;
    nextSteps: string;
  }>(c);

  const absent = body.absent ? 1 : 0;
  let score: number | null = null;
  if (!absent && body.score !== null && body.score !== undefined && String(body.score) !== '') {
    const parsed = Number(body.score);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > assessment.max_score * 1.5) {
      return c.json({ error: `Score must be between 0 and ${assessment.max_score * 1.5}.` }, 400);
    }
    score = Math.round(parsed * 100) / 100;
  }

  const allowedMastery = new Set(['', 'Exceeding', 'On Track', 'Developing', 'Needs Support']);
  const masteryLevel = allowedMastery.has(String(body.masteryLevel ?? ''))
    ? String(body.masteryLevel ?? '')
    : '';

  const comment = String(body.comment ?? '').trim();
  const strengths = String(body.strengths ?? '').trim();
  const nextSteps = String(body.nextSteps ?? '').trim();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO feedback_entries (
       assessment_id, student_id, score, absent, mastery_level, comment, strengths, next_steps, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(assessment_id, student_id) DO UPDATE SET
       score = excluded.score,
       absent = excluded.absent,
       mastery_level = excluded.mastery_level,
       comment = excluded.comment,
       strengths = excluded.strengths,
       next_steps = excluded.next_steps,
       updated_at = excluded.updated_at`
  )
    .bind(assessmentId, studentId, score, absent, masteryLevel, comment, strengths, nextSteps, now)
    .run();

  return c.json({ ok: true, updated_at: now });
});

app.put('/api/teacher/assessments/:id/bulk-scores', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const assessmentId = Number(c.req.param('id'));
  if (!Number.isInteger(assessmentId)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  const assessment = await c.env.DB.prepare('SELECT id, max_score FROM assessments WHERE id = ?')
    .bind(assessmentId)
    .first<{ id: number; max_score: number }>();
  if (!assessment) return c.json({ error: 'Assessment not found.' }, 404);

  const body = await readJson<{
    updates: Array<{
      studentId: number;
      score: number | null;
      absent: boolean;
      masteryLevel?: string;
    }>;
  }>(c);

  const updates = Array.isArray(body.updates) ? body.updates : [];
  if (updates.length === 0) return c.json({ ok: true, count: 0 });

  const now = new Date().toISOString();
  const allowedMastery = new Set(['', 'Exceeding', 'On Track', 'Developing', 'Needs Support']);
  const statements: D1PreparedStatement[] = [];

  for (const item of updates) {
    if (!Number.isInteger(item.studentId)) continue;
    const absent = item.absent ? 1 : 0;
    let score: number | null = null;
    if (!absent && item.score !== null && item.score !== undefined) {
      const parsed = Number(item.score);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > assessment.max_score * 1.5) {
        return c.json({ error: `Invalid score value (${item.score}).` }, 400);
      }
      score = Math.round(parsed * 100) / 100;
    }
    const mastery =
      item.masteryLevel !== undefined && allowedMastery.has(item.masteryLevel)
        ? item.masteryLevel
        : null;

    if (mastery !== null) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO feedback_entries (assessment_id, student_id, score, absent, mastery_level, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(assessment_id, student_id) DO UPDATE SET
             score = excluded.score,
             absent = excluded.absent,
             mastery_level = excluded.mastery_level,
             updated_at = excluded.updated_at`
        ).bind(assessmentId, item.studentId, score, absent, mastery, now)
      );
    } else {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO feedback_entries (assessment_id, student_id, score, absent, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(assessment_id, student_id) DO UPDATE SET
             score = excluded.score,
             absent = excluded.absent,
             updated_at = excluded.updated_at`
        ).bind(assessmentId, item.studentId, score, absent, now)
      );
    }
  }

  if (statements.length > 0) {
    await c.env.DB.batch(statements);
  }
  return c.json({ ok: true, count: statements.length });
});

// ---- Students & Classes ----

app.get('/api/teacher/students/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  const student = await getStudentById(c.env.DB, id);
  if (!student) return c.json({ error: 'Student not found.' }, 404);

  const [{ results: resultsRows }, { results: notesRows }, { results: reportRows }] =
    await Promise.all([
      c.env.DB.prepare(
        `SELECT
           fe.id as entry_id,
           a.id as assessment_id,
           a.title,
           a.category,
           a.assessment_date,
           a.term,
           a.max_score,
           a.topic_focus,
           a.published,
           fe.score,
           fe.absent,
           fe.mastery_level,
           fe.comment,
           fe.strengths,
           fe.next_steps,
           fe.student_read_at,
           fe.student_reflection,
           fe.updated_at
         FROM feedback_entries fe
         JOIN assessments a ON a.id = fe.assessment_id
         WHERE fe.student_id = ?
         ORDER BY a.assessment_date DESC, a.id DESC`
      )
        .bind(id)
        .all(),
      c.env.DB.prepare(
        `SELECT id, term, title, body, published, student_read_at, student_reflection, created_at, updated_at
         FROM general_notes
         WHERE student_id = ?
         ORDER BY created_at DESC, id DESC`
      )
        .bind(id)
        .all(),
      c.env.DB.prepare(
        `SELECT *
         FROM student_reports
         WHERE student_id = ?
         ORDER BY updated_at DESC, id DESC`
      )
        .bind(id)
        .all(),
    ]);

  return c.json({ student, results: resultsRows, notes: notesRows, reports: reportRows });
});

app.post('/api/teacher/classes', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ name: string; yearLevel: string; term: string }>(c);
  const name = String(body.name ?? '').trim();
  const yearLevel = String(body.yearLevel ?? 'Year 7').trim();
  const term = String(body.term ?? (await getSetting(c.env.DB, 'current_term', 'Term 1, 2026'))).trim();

  if (!name) return c.json({ error: 'Class name is required.' }, 400);

  const res = await c.env.DB.prepare(
    'INSERT INTO classes (name, year_level, term, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(name, yearLevel, term, new Date().toISOString())
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
});

app.patch('/api/teacher/classes/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid class ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM classes WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Class not found.' }, 404);

  const body = await readJson<{ name: string; yearLevel: string; term: string; archived: boolean }>(c);

  const name = body.name !== undefined ? String(body.name).trim() : String(existing.name);
  if (!name) return c.json({ error: 'Class name cannot be empty.' }, 400);
  const yearLevel = body.yearLevel !== undefined ? String(body.yearLevel).trim() : String(existing.year_level);
  const term = body.term !== undefined ? String(body.term).trim() : String(existing.term);
  const archived = body.archived !== undefined ? (body.archived ? 1 : 0) : Number(existing.archived);

  await c.env.DB.prepare('UPDATE classes SET name = ?, year_level = ?, term = ?, archived = ? WHERE id = ?')
    .bind(name, yearLevel, term, archived, id)
    .run();

  return c.json({ ok: true });
});

app.post('/api/teacher/students', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ classId: number; name: string; studentCode: string; pin: string }>(c);

  const classId = Number(body.classId);
  const name = String(body.name ?? '').trim();
  if (!Number.isInteger(classId)) return c.json({ error: 'Select a valid class.' }, 400);
  if (!name) return c.json({ error: 'Student name is required.' }, 400);

  const cls = await c.env.DB.prepare('SELECT id, name FROM classes WHERE id = ?')
    .bind(classId)
    .first<{ id: number; name: string }>();
  if (!cls) return c.json({ error: 'Class not found.' }, 404);

  const code = body.studentCode?.trim()
    ? body.studentCode.trim().toUpperCase()
    : await generateStudentCode(c.env.DB, cls.name);

  const dup = await c.env.DB.prepare('SELECT id FROM students WHERE UPPER(student_code) = ?')
    .bind(code)
    .first();
  if (dup) return c.json({ error: `Student code "${code}" is already in use.` }, 409);

  const rawPin = body.pin?.trim() ? body.pin.trim() : generatePin();
  const pinErr = validatePin(rawPin);
  if (pinErr) return c.json({ error: pinErr }, 400);

  const pinHash = await hashSecret(rawPin);
  const res = await c.env.DB.prepare(
    'INSERT INTO students (class_id, student_code, name, pin_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  )
    .bind(classId, code, name, pinHash, new Date().toISOString())
    .run();

  return c.json(
    {
      ok: true,
      student: {
        id: Number(res.meta.last_row_id),
        name,
        student_code: code,
        pin: rawPin,
      },
    },
    201
  );
});

app.post('/api/teacher/students/bulk', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    classId: number;
    rows: Array<{ name: string; studentCode?: string; pin?: string }>;
  }>(c);

  const classId = Number(body.classId);
  if (!Number.isInteger(classId)) return c.json({ error: 'Select a valid class.' }, 400);

  const cls = await c.env.DB.prepare('SELECT id, name FROM classes WHERE id = ?')
    .bind(classId)
    .first<{ id: number; name: string }>();
  if (!cls) return c.json({ error: 'Class not found.' }, 404);

  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 60) : [];
  if (rows.length === 0) return c.json({ error: 'Add at least one student.' }, 400);

  const created: Array<{ name: string; student_code: string; pin: string }> = [];
  const skipped: string[] = [];
  const now = new Date().toISOString();

  for (const r of rows) {
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    const code = r.studentCode?.trim()
      ? r.studentCode.trim().toUpperCase()
      : await generateStudentCode(c.env.DB, cls.name);

    const dup = await c.env.DB.prepare('SELECT id FROM students WHERE UPPER(student_code) = ?')
      .bind(code)
      .first();
    if (dup) {
      skipped.push(`${name} (${code} already exists)`);
      continue;
    }

    const pin = r.pin?.trim() && !validatePin(r.pin.trim()) ? r.pin.trim() : generatePin();
    const pinHash = await hashSecret(pin);
    await c.env.DB.prepare(
      'INSERT INTO students (class_id, student_code, name, pin_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    )
      .bind(classId, code, name, pinHash, now)
      .run();

    created.push({ name, student_code: code, pin });
  }

  return c.json({ ok: true, created, skipped }, 201);
});

app.patch('/api/teacher/students/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM students WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Student not found.' }, 404);

  const body = await readJson<{
    name: string;
    classId: number;
    studentCode: string;
    pronouns: string;
    active: boolean;
  }>(c);

  const name = body.name !== undefined ? String(body.name).trim() : String(existing.name);
  if (!name) return c.json({ error: 'Student name cannot be empty.' }, 400);

  const classId = body.classId !== undefined ? Number(body.classId) : Number(existing.class_id);
  const studentCode =
    body.studentCode !== undefined
      ? String(body.studentCode).trim().toUpperCase()
      : String(existing.student_code);
  const pronouns =
    body.pronouns !== undefined ? String(body.pronouns).trim() : String(existing.pronouns ?? '');
  const active = body.active !== undefined ? (body.active ? 1 : 0) : Number(existing.active);

  if (studentCode !== String(existing.student_code)) {
    const dup = await c.env.DB.prepare(
      'SELECT id FROM students WHERE UPPER(student_code) = ? AND id != ?'
    )
      .bind(studentCode, id)
      .first();
    if (dup) return c.json({ error: `Student code "${studentCode}" is already in use.` }, 409);
  }

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'UPDATE students SET name = ?, class_id = ?, student_code = ?, pronouns = ?, active = ? WHERE id = ?'
    ).bind(name, classId, studentCode, pronouns, active, id),
  ];
  if (active === 0) {
    stmts.push(c.env.DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id));
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

app.post('/api/teacher/students/:id/reset-pin', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  const body = await readJson<{ pin: string }>(c);
  const newPin = body.pin?.trim() ? body.pin.trim() : generatePin();
  const pinErr = validatePin(newPin);
  if (pinErr) return c.json({ error: pinErr }, 400);

  const existing = await c.env.DB.prepare('SELECT id FROM students WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Student not found.' }, 404);

  const hash = await hashSecret(newPin);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE students SET pin_hash = ? WHERE id = ?').bind(hash, id),
    c.env.DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id),
  ]);

  return c.json({ ok: true, pin: newPin });
});

app.delete('/api/teacher/students/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM feedback_entries WHERE student_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM general_notes WHERE student_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM student_reports WHERE student_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM students WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

// ---- General Student Notes ----

app.post('/api/teacher/students/:id/notes', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const studentId = Number(c.req.param('id'));
  if (!Number.isInteger(studentId)) return c.json({ error: 'Invalid student ID.' }, 400);

  const body = await readJson<{ title: string; body: string; term: string; published: boolean }>(c);

  const title = String(body.title ?? '').trim();
  const noteBody = String(body.body ?? '').trim();
  if (!title || !noteBody) {
    return c.json({ error: 'Both title and message are required.' }, 400);
  }

  const term = String(body.term ?? (await getSetting(c.env.DB, 'current_term', 'Term 1, 2026'))).trim();
  const published = body.published === false ? 0 : 1;
  const now = new Date().toISOString();

  const res = await c.env.DB.prepare(
    `INSERT INTO general_notes (student_id, term, title, body, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(studentId, term, title, noteBody, published, now, now)
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
});

app.patch('/api/teacher/notes/:noteId', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const noteId = Number(c.req.param('noteId'));
  if (!Number.isInteger(noteId)) return c.json({ error: 'Invalid note ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM general_notes WHERE id = ?')
    .bind(noteId)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Note not found.' }, 404);

  const body = await readJson<{ title: string; body: string; term: string; published: boolean }>(c);

  const title = body.title !== undefined ? String(body.title).trim() : String(existing.title);
  const noteBody = body.body !== undefined ? String(body.body).trim() : String(existing.body);
  const term = body.term !== undefined ? String(body.term).trim() : String(existing.term);
  const published = body.published !== undefined ? (body.published ? 1 : 0) : Number(existing.published);

  if (!title || !noteBody) return c.json({ error: 'Title and message cannot be empty.' }, 400);

  await c.env.DB.prepare(
    'UPDATE general_notes SET title = ?, body = ?, term = ?, published = ?, updated_at = ? WHERE id = ?'
  )
    .bind(title, noteBody, term, published, new Date().toISOString(), noteId)
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/notes/:noteId', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const noteId = Number(c.req.param('noteId'));
  if (!Number.isInteger(noteId)) return c.json({ error: 'Invalid note ID.' }, 400);

  await c.env.DB.prepare('DELETE FROM general_notes WHERE id = ?').bind(noteId).run();
  return c.json({ ok: true });
});

// ---- Comment Templates ----

app.post('/api/teacher/templates', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ label: string; body: string; targetField: string; category: string }>(c);

  const label = String(body.label ?? '').trim();
  const text = String(body.body ?? '').trim();
  const targetField = ['comment', 'strengths', 'next_steps'].includes(String(body.targetField))
    ? String(body.targetField)
    : 'comment';
  const category = String(body.category ?? 'General').trim() || 'General';

  if (!label || !text) return c.json({ error: 'Label and comment text are required.' }, 400);

  const maxSort = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM comment_templates').first<{
    m: number;
  }>();

  const res = await c.env.DB.prepare(
    'INSERT INTO comment_templates (label, body, target_field, category, sort_order) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(label, text, targetField, category, (maxSort?.m ?? 0) + 1)
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
});

app.patch('/api/teacher/templates/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid template ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM comment_templates WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Template not found.' }, 404);

  const body = await readJson<{ label: string; body: string; targetField: string; category: string }>(c);

  const label = body.label !== undefined ? String(body.label).trim() : String(existing.label);
  const text = body.body !== undefined ? String(body.body).trim() : String(existing.body);
  const targetField =
    body.targetField && ['comment', 'strengths', 'next_steps'].includes(body.targetField)
      ? body.targetField
      : String(existing.target_field);
  const category = body.category !== undefined ? String(body.category).trim() : String(existing.category);

  if (!label || !text) return c.json({ error: 'Label and text cannot be empty.' }, 400);

  await c.env.DB.prepare(
    'UPDATE comment_templates SET label = ?, body = ?, target_field = ?, category = ? WHERE id = ?'
  )
    .bind(label, text, targetField, category, id)
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/templates/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid template ID.' }, 400);

  await c.env.DB.prepare('DELETE FROM comment_templates WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ---- Gemini AI & Student Reports ----

app.post('/api/teacher/ai/config', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ apiKey: string; clearKey: boolean; model: string }>(c);

  if (body.clearKey) {
    await c.env.DB.prepare("DELETE FROM settings WHERE key = 'gemini_api_key'").run();
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    await setSetting(c.env.DB, 'gemini_api_key', body.apiKey.trim());
  }

  if (typeof body.model === 'string' && body.model.trim()) {
    const model = normalizeModel(body.model.trim());
    if (!(ALLOWED_GEMINI_MODELS as readonly string[]).includes(body.model.trim())) {
      return c.json({ error: 'Unsupported Gemini model selected.' }, 400);
    }
    await setSetting(c.env.DB, 'gemini_model', model);
  }

  return c.json({ ok: true, ai: await getAiStatus(c.env) });
});

app.post('/api/teacher/ai/test', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ apiKey: string; model: string }>(c);
  try {
    const result = await testGeminiConnection(
      c.env,
      typeof body.apiKey === 'string' ? body.apiKey : undefined,
      typeof body.model === 'string' ? body.model : undefined
    );
    return c.json({ ok: true, ...result });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Gemini connection test failed.' },
      400
    );
  }
});

app.post('/api/teacher/ai/generate-report', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    studentId: number;
    term: string;
    pronouns: string;
    tone: 'formal' | 'encouraging' | 'concise';
    length: 'short' | 'standard' | 'detailed';
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherNotes: string;
  }>(c);

  const studentId = Number(body.studentId);
  if (!Number.isInteger(studentId)) {
    return c.json({ error: 'Select a student first.' }, 400);
  }

  const student = await getStudentById(c.env.DB, studentId);
  if (!student) return c.json({ error: 'Student not found.' }, 404);

  const settings = await getPublicSettings(c.env.DB);
  const term = String(body.term ?? settings.currentTerm).trim() || settings.currentTerm;
  const pronouns = String(body.pronouns ?? student.pronouns ?? '').trim();

  // Persist pronouns preference for this student if changed
  if (body.pronouns !== undefined && pronouns !== (student.pronouns ?? '')) {
    await c.env.DB.prepare('UPDATE students SET pronouns = ? WHERE id = ?')
      .bind(pronouns, studentId)
      .run();
  }

  const [{ results: assessmentRows }, { results: noteRows }] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         a.title, a.category, a.assessment_date, a.term, a.max_score, a.topic_focus,
         fe.score, fe.absent, fe.mastery_level, fe.comment, fe.strengths, fe.next_steps, fe.student_reflection
       FROM feedback_entries fe
       JOIN assessments a ON a.id = fe.assessment_id
       WHERE fe.student_id = ?
       ORDER BY a.assessment_date ASC, a.id ASC`
    )
      .bind(studentId)
      .all<{
        title: string;
        category: string;
        assessment_date: string;
        term: string;
        max_score: number;
        topic_focus: string;
        score: number | null;
        absent: number;
        mastery_level: string;
        comment: string;
        strengths: string;
        next_steps: string;
        student_reflection: string;
      }>(),
    c.env.DB.prepare(
      `SELECT title, body, created_at FROM general_notes WHERE student_id = ? ORDER BY created_at ASC`
    )
      .bind(studentId)
      .all<{ title: string; body: string; created_at: string }>(),
  ]);

  const assessments = assessmentRows.map((r) => {
    const pct =
      !r.absent && r.score !== null && r.max_score > 0
        ? Math.round((r.score / r.max_score) * 1000) / 10
        : null;
    return {
      title: r.title,
      category: r.category,
      date: r.assessment_date,
      topicFocus: r.topic_focus || '',
      score: r.score,
      maxScore: r.max_score,
      percentage: pct,
      absent: r.absent === 1,
      masteryLevel: r.mastery_level || '',
      comment: r.comment || '',
      strengths: r.strengths || '',
      nextSteps: r.next_steps || '',
      studentReflection: r.student_reflection || '',
    };
  });

  const numericPcts = assessments
    .map((a) => a.percentage)
    .filter((p): p is number => p !== null);
  const averagePct =
    numericPcts.length > 0
      ? Math.round((numericPcts.reduce((acc, p) => acc + p, 0) / numericPcts.length) * 10) / 10
      : null;

  const tone =
    body.tone === 'encouraging' || body.tone === 'concise' ? body.tone : 'formal';
  const length =
    body.length === 'short' || body.length === 'detailed' ? body.length : 'standard';

  try {
    const draft = await generateStudentReportWithGemini(c.env, {
      schoolName: settings.teacherName || 'Scotch College Mathematics',
      studentName: student.name,
      className: student.class_name,
      yearLevel: student.year_level,
      term,
      pronouns,
      tone,
      length,
      effortRating: String(body.effortRating ?? '').trim(),
      homeworkRating: String(body.homeworkRating ?? '').trim(),
      participationRating: String(body.participationRating ?? '').trim(),
      teacherNotes: String(body.teacherNotes ?? '').trim(),
      averagePct,
      assessments,
      generalNotes: noteRows.map((n) => ({
        title: n.title,
        body: n.body,
        date: n.created_at.slice(0, 10),
      })),
    });

    return c.json({ ok: true, draft });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to generate report with Gemini.' },
      500
    );
  }
});

app.post('/api/teacher/ai/draft-entry-feedback', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    assessmentId: number;
    studentId: number;
    score: number | null;
    absent: boolean;
    masteryLevel: string;
    teacherHint: string;
  }>(c);

  const assessmentId = Number(body.assessmentId);
  const studentId = Number(body.studentId);
  if (!Number.isInteger(assessmentId) || !Number.isInteger(studentId)) {
    return c.json({ error: 'Invalid assessment or student ID.' }, 400);
  }

  const [settings, student, assessment, { results: prevRows }] = await Promise.all([
    getPublicSettings(c.env.DB),
    getStudentById(c.env.DB, studentId),
    c.env.DB.prepare('SELECT id, title, category, max_score, topic_focus FROM assessments WHERE id = ?')
      .bind(assessmentId)
      .first<{
        id: number;
        title: string;
        category: string;
        max_score: number;
        topic_focus: string;
      }>(),
    c.env.DB.prepare(
      `SELECT a.title, a.assessment_date, a.max_score, fe.score, fe.absent
       FROM feedback_entries fe
       JOIN assessments a ON a.id = fe.assessment_id
       WHERE fe.student_id = ? AND a.id != ? AND fe.score IS NOT NULL AND fe.absent = 0
       ORDER BY a.assessment_date DESC LIMIT 4`
    )
      .bind(studentId, assessmentId)
      .all<{
        title: string;
        assessment_date: string;
        max_score: number;
        score: number;
        absent: number;
      }>(),
  ]);

  if (!student || !assessment) {
    return c.json({ error: 'Student or assessment not found.' }, 404);
  }

  const absent = Boolean(body.absent);
  const score = !absent && body.score !== null && body.score !== undefined ? Number(body.score) : null;
  const pct =
    !absent && score !== null && Number.isFinite(score) && assessment.max_score > 0
      ? Math.round((score / assessment.max_score) * 1000) / 10
      : null;

  try {
    const draft = await draftEntryFeedbackWithGemini(c.env, {
      schoolName: settings.teacherName || 'Scotch College Mathematics',
      studentName: student.name,
      className: student.class_name,
      assessmentTitle: assessment.title,
      category: assessment.category,
      topicFocus: assessment.topic_focus || '',
      score,
      maxScore: assessment.max_score,
      percentage: pct,
      absent,
      masteryLevel: String(body.masteryLevel ?? '').trim(),
      teacherHint: String(body.teacherHint ?? '').trim(),
      previousResults: prevRows.map((r) => ({
        title: r.title,
        date: r.assessment_date,
        percentage:
          r.max_score > 0 ? Math.round((r.score / r.max_score) * 1000) / 10 : null,
      })),
    });

    return c.json({ ok: true, draft });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to draft feedback with Gemini.' },
      500
    );
  }
});

app.post('/api/teacher/reports', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    studentId: number;
    term: string;
    title: string;
    summary: string;
    strengths: string;
    growthAreas: string;
    recommendations: string;
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherInputs: string;
    tone: string;
    modelUsed: string;
    published: boolean;
  }>(c);

  const studentId = Number(body.studentId);
  const title = String(body.title ?? '').trim();
  const summary = String(body.summary ?? '').trim();
  if (!Number.isInteger(studentId)) return c.json({ error: 'Invalid student ID.' }, 400);
  if (!title || !summary) return c.json({ error: 'Report title and summary are required.' }, 400);

  const now = new Date().toISOString();
  const term = String(body.term ?? (await getSetting(c.env.DB, 'current_term', 'Term 1, 2026'))).trim();

  const res = await c.env.DB.prepare(
    `INSERT INTO student_reports (
       student_id, term, title, summary, strengths, growth_areas, recommendations,
       effort_rating, homework_rating, participation_rating, teacher_inputs,
       tone, model_used, published, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      studentId,
      term,
      title,
      summary,
      String(body.strengths ?? '').trim(),
      String(body.growthAreas ?? '').trim(),
      String(body.recommendations ?? '').trim(),
      String(body.effortRating ?? '').trim(),
      String(body.homeworkRating ?? '').trim(),
      String(body.participationRating ?? '').trim(),
      String(body.teacherInputs ?? '').trim(),
      String(body.tone ?? 'formal').trim(),
      String(body.modelUsed ?? '').trim(),
      body.published ? 1 : 0,
      now,
      now
    )
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
});

app.patch('/api/teacher/reports/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid report ID.' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM student_reports WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Report not found.' }, 404);

  const body = await readJson<{
    term: string;
    title: string;
    summary: string;
    strengths: string;
    growthAreas: string;
    recommendations: string;
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherInputs: string;
    tone: string;
    modelUsed: string;
    published: boolean;
  }>(c);

  const title = body.title !== undefined ? String(body.title).trim() : String(existing.title);
  const summary = body.summary !== undefined ? String(body.summary).trim() : String(existing.summary);
  if (!title || !summary) return c.json({ error: 'Title and summary cannot be empty.' }, 400);

  await c.env.DB.prepare(
    `UPDATE student_reports SET
       term = ?, title = ?, summary = ?, strengths = ?, growth_areas = ?, recommendations = ?,
       effort_rating = ?, homework_rating = ?, participation_rating = ?, teacher_inputs = ?,
       tone = ?, model_used = ?, published = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      body.term !== undefined ? String(body.term).trim() : String(existing.term),
      title,
      summary,
      body.strengths !== undefined ? String(body.strengths).trim() : String(existing.strengths),
      body.growthAreas !== undefined ? String(body.growthAreas).trim() : String(existing.growth_areas),
      body.recommendations !== undefined
        ? String(body.recommendations).trim()
        : String(existing.recommendations),
      body.effortRating !== undefined
        ? String(body.effortRating).trim()
        : String(existing.effort_rating),
      body.homeworkRating !== undefined
        ? String(body.homeworkRating).trim()
        : String(existing.homework_rating),
      body.participationRating !== undefined
        ? String(body.participationRating).trim()
        : String(existing.participation_rating),
      body.teacherInputs !== undefined
        ? String(body.teacherInputs).trim()
        : String(existing.teacher_inputs),
      body.tone !== undefined ? String(body.tone).trim() : String(existing.tone),
      body.modelUsed !== undefined ? String(body.modelUsed).trim() : String(existing.model_used),
      body.published !== undefined ? (body.published ? 1 : 0) : Number(existing.published),
      new Date().toISOString(),
      id
    )
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/reports/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid report ID.' }, 400);

  await c.env.DB.prepare('DELETE FROM student_reports WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ---- Settings & Backup ----

app.patch('/api/teacher/settings', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    portalName: string;
    teacherName: string;
    currentTerm: string;
    allowNamePicker: boolean;
    showGradeBands: boolean;
    allowStudentReflection: boolean;
    showDemoHint: boolean;
  }>(c);

  if (typeof body.portalName === 'string' && body.portalName.trim()) {
    await setSetting(c.env.DB, 'portal_name', body.portalName.trim());
  }
  if (typeof body.teacherName === 'string' && body.teacherName.trim()) {
    await setSetting(c.env.DB, 'teacher_name', body.teacherName.trim());
  }
  if (typeof body.currentTerm === 'string' && body.currentTerm.trim()) {
    await setSetting(c.env.DB, 'current_term', body.currentTerm.trim());
  }
  if (typeof body.allowNamePicker === 'boolean') {
    await setSetting(c.env.DB, 'allow_name_picker', body.allowNamePicker ? 'true' : 'false');
  }
  if (typeof body.showGradeBands === 'boolean') {
    await setSetting(c.env.DB, 'show_grade_bands', body.showGradeBands ? 'true' : 'false');
  }
  if (typeof body.allowStudentReflection === 'boolean') {
    await setSetting(c.env.DB, 'allow_student_reflection', body.allowStudentReflection ? 'true' : 'false');
  }
  if (typeof body.showDemoHint === 'boolean') {
    await setSetting(c.env.DB, 'show_demo_hint', body.showDemoHint ? 'true' : 'false');
  }

  return c.json({ ok: true, settings: await getPublicSettings(c.env.DB) });
});

app.post('/api/teacher/change-passcode', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ currentPasscode: string; newPasscode: string }>(c);
  const currentPasscode = String(body.currentPasscode ?? '').trim();
  const newPasscode = String(body.newPasscode ?? '').trim();

  if (newPasscode.length < 4) {
    return c.json({ error: 'New passcode must be at least 4 characters.' }, 400);
  }

  const storedHash = await getSetting(c.env.DB, 'teacher_passcode_hash');
  if (!storedHash || !(await verifySecret(currentPasscode, storedHash))) {
    return c.json({ error: 'Current passcode is incorrect.' }, 400);
  }

  const nextHash = await hashSecret(newPasscode);
  await setSetting(c.env.DB, 'teacher_passcode_hash', nextHash);
  await c.env.DB.prepare("DELETE FROM sessions WHERE role = 'teacher' AND token != ?")
    .bind(session.token)
    .run();

  return c.json({ ok: true });
});

app.get('/api/teacher/export', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const [
    settings,
    { results: classes },
    { results: students },
    { results: assessments },
    { results: entries },
    { results: notes },
    { results: reports },
    { results: templates },
  ] = await Promise.all([
    getPublicSettings(c.env.DB),
    c.env.DB.prepare('SELECT * FROM classes').all(),
    c.env.DB.prepare('SELECT id, class_id, student_code, name, pronouns, active, created_at FROM students').all(),
    c.env.DB.prepare('SELECT * FROM assessments').all(),
    c.env.DB.prepare('SELECT * FROM feedback_entries').all(),
    c.env.DB.prepare('SELECT * FROM general_notes').all(),
    c.env.DB.prepare('SELECT * FROM student_reports').all(),
    c.env.DB.prepare('SELECT * FROM comment_templates').all(),
  ]);

  return c.json({
    exportedAt: new Date().toISOString(),
    settings,
    classes,
    students,
    assessments,
    feedbackEntries: entries,
    generalNotes: notes,
    studentReports: reports,
    commentTemplates: templates,
  });
});

// Fallback to static SPA assets
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
