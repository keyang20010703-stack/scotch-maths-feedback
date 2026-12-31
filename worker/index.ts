import { Hono, type Context } from 'hono';
import type { AiProvider, AuthSession, Env } from './types';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  getSession,
  hashSecret,
  randomToken,
  setSessionCookie,
  verifySecret,
} from './auth';
import { ensureSeeded, getPublicSettings, getSetting, setSetting } from './seed';
import {
  ALLOWED_GEMINI_MODELS,
  buildReportPrompts,
  draftEntryFeedback,
  generateStudentReport,
  getAiStatus,
  normalizeModel,
  normalizeProvider,
  testAiConnection,
} from './ai';
import { computeCohortStats, computeStudentStanding, type CohortBand } from './stats';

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

async function requireTeacher(c: Context<AppEnv>): Promise<AuthSession | null> {
  const session = await getSession(c);
  if (!session || session.role !== 'teacher') return null;
  return session;
}

function generateInternalStudentCode(): string {
  return `ST-${randomToken(4).toUpperCase()}`;
}

function normalizeStudentName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.includes(',')) {
    const [last, first] = trimmed.split(',').map((s) => s.trim());
    if (first && last) return `${first} ${last}`;
  }
  return trimmed;
}

async function getStudentById(db: D1Database, studentId: number) {
  return db
    .prepare(
      `SELECT s.id, s.class_id, c.name as class_name, c.year_level, s.student_code, s.name, s.pronouns, s.active, s.created_at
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
      created_at: string;
    }>();
}

async function buildStudentSkillProfile(db: D1Database, studentId: number) {
  const { results } = await db
    .prepare(
      `SELECT
         COALESCE(NULLIF(TRIM(aq.skill_tag), ''), aq.label) as skill,
         SUM(qs.marks) as earned,
         SUM(aq.max_marks) as possible
       FROM question_scores qs
       JOIN assessment_questions aq ON aq.id = qs.question_id
       WHERE qs.student_id = ? AND qs.marks IS NOT NULL AND aq.max_marks > 0
       GROUP BY COALESCE(NULLIF(TRIM(aq.skill_tag), ''), aq.label)`
    )
    .bind(studentId)
    .all<{ skill: string; earned: number; possible: number }>();

  const strongSkills: Array<{ skill: string; pct: number }> = [];
  const zpdSkills: Array<{ skill: string; pct: number }> = [];
  const gapSkills: Array<{ skill: string; pct: number }> = [];

  for (const row of results) {
    const pct = Math.round((row.earned / row.possible) * 1000) / 10;
    if (pct >= 80) strongSkills.push({ skill: row.skill, pct });
    else if (pct >= 50) zpdSkills.push({ skill: row.skill, pct });
    else gapSkills.push({ skill: row.skill, pct });
  }

  strongSkills.sort((a, b) => b.pct - a.pct);
  zpdSkills.sort((a, b) => b.pct - a.pct);
  gapSkills.sort((a, b) => a.pct - b.pct);

  return { strongSkills, zpdSkills, gapSkills };
}

async function buildStudentReportContext(
  db: D1Database,
  studentId: number,
  opts: {
    term?: string;
    pronouns?: string;
    tone?: 'formal' | 'encouraging' | 'concise';
    length?: 'short' | 'standard' | 'detailed';
    effortRating?: string;
    homeworkRating?: string;
    participationRating?: string;
    teacherNotes?: string;
    reportTemplate?: string;
  }
) {
  const student = await getStudentById(db, studentId);
  if (!student) return null;

  const [settings, { results: classAssessments }, { results: classEntries }, { results: noteRows }, skillProfile] =
    await Promise.all([
      getPublicSettings(db),
      db
        .prepare(
          `SELECT id, title, assessment_type, category, assessment_date, term, max_score, topic_focus
           FROM assessments
           WHERE class_id = ?
           ORDER BY assessment_date ASC, id ASC`
        )
        .bind(student.class_id)
        .all<{
          id: number;
          title: string;
          assessment_type: 'summative' | 'formative';
          category: string;
          assessment_date: string;
          term: string;
          max_score: number;
          topic_focus: string;
        }>(),
      db
        .prepare(
          `SELECT fe.assessment_id, fe.student_id, fe.score, fe.absent, fe.mastery_level,
                  fe.comment, fe.strengths, fe.next_steps
           FROM feedback_entries fe
           JOIN assessments a ON a.id = fe.assessment_id
           WHERE a.class_id = ?`
        )
        .bind(student.class_id)
        .all<{
          assessment_id: number;
          student_id: number;
          score: number | null;
          absent: number;
          mastery_level: string;
          comment: string;
          strengths: string;
          next_steps: string;
        }>(),
      db
        .prepare(
          `SELECT title, body, created_at FROM general_notes WHERE student_id = ? ORDER BY created_at ASC`
        )
        .bind(studentId)
        .all<{ title: string; body: string; created_at: string }>(),
      buildStudentSkillProfile(db, studentId),
    ]);

  // Group all entries by assessment to compute real cohort standing & Z-scores
  const entriesByAssessment = new Map<number, typeof classEntries>();
  for (const e of classEntries) {
    const arr = entriesByAssessment.get(e.assessment_id) ?? [];
    arr.push(e);
    entriesByAssessment.set(e.assessment_id, arr);
  }

  const assessments = [];
  const summativePcts: number[] = [];
  const formativePcts: number[] = [];
  const zScores: number[] = [];

  for (const a of classAssessments) {
    const cohortRows = entriesByAssessment.get(a.id) ?? [];
    const mine = cohortRows.find((r) => r.student_id === studentId);
    if (!mine) continue;
    if (
      mine.score === null &&
      mine.absent === 0 &&
      !mine.comment.trim() &&
      !mine.strengths.trim() &&
      !mine.next_steps.trim()
    ) {
      continue;
    }

    const cohortPcts = cohortRows
      .filter((r) => r.absent === 0 && r.score !== null && a.max_score > 0)
      .map((r) => Math.round(((r.score as number) / a.max_score) * 1000) / 10);

    const myPct =
      mine.absent === 0 && mine.score !== null && a.max_score > 0
        ? Math.round((mine.score / a.max_score) * 1000) / 10
        : null;

    const standing = computeStudentStanding(myPct, cohortPcts);
    const aType = a.assessment_type === 'formative' ? 'formative' : 'summative';

    if (myPct !== null) {
      if (aType === 'summative') summativePcts.push(myPct);
      else formativePcts.push(myPct);
    }
    if (standing.zScore !== null && aType === 'summative') {
      zScores.push(standing.zScore);
    }

    assessments.push({
      title: a.title,
      assessmentType: aType as 'summative' | 'formative',
      category: a.category,
      date: a.assessment_date,
      topicFocus: a.topic_focus || '',
      score: mine.score,
      maxScore: a.max_score,
      percentage: myPct,
      absent: mine.absent === 1,
      band: standing.band,
      zScore: standing.zScore,
      masteryLevel: mine.mastery_level || '',
      comment: mine.comment || '',
      strengths: mine.strengths || '',
      nextSteps: mine.next_steps || '',
    });
  }

  const summativeAvgPct =
    summativePcts.length > 0
      ? Math.round((summativePcts.reduce((s, v) => s + v, 0) / summativePcts.length) * 10) / 10
      : null;
  const formativeAvgPct =
    formativePcts.length > 0
      ? Math.round((formativePcts.reduce((s, v) => s + v, 0) / formativePcts.length) * 10) / 10
      : null;
  const meanZScore =
    zScores.length > 0
      ? Math.round((zScores.reduce((s, v) => s + v, 0) / zScores.length) * 100) / 100
      : null;

  // Overall summative cohort standing in class
  const sumByStudent = new Map<number, number[]>();
  for (const a of classAssessments) {
    if (a.assessment_type === 'formative') continue;
    for (const r of entriesByAssessment.get(a.id) ?? []) {
      if (r.absent === 0 && r.score !== null && a.max_score > 0) {
        const list = sumByStudent.get(r.student_id) ?? [];
        list.push((r.score / a.max_score) * 100);
        sumByStudent.set(r.student_id, list);
      }
    }
  }
  const classSummativeAvgs = Array.from(sumByStudent.values()).map(
    (vals) => vals.reduce((s, v) => s + v, 0) / vals.length
  );
  const overallStanding = computeStudentStanding(summativeAvgPct, classSummativeAvgs);

  const term = String(opts.term ?? settings.currentTerm).trim() || settings.currentTerm;
  const pronouns = String(opts.pronouns ?? student.pronouns ?? '').trim();

  return {
    student,
    context: {
      schoolName: settings.teacherName || 'Scotch College Mathematics',
      studentName: student.name,
      className: student.class_name,
      yearLevel: student.year_level,
      term,
      pronouns,
      tone: (opts.tone === 'encouraging' || opts.tone === 'concise'
        ? opts.tone
        : 'formal') as 'formal' | 'encouraging' | 'concise',
      length: (opts.length === 'short' || opts.length === 'detailed'
        ? opts.length
        : 'standard') as 'short' | 'standard' | 'detailed',
      effortRating: String(opts.effortRating ?? '').trim(),
      homeworkRating: String(opts.homeworkRating ?? '').trim(),
      participationRating: String(opts.participationRating ?? '').trim(),
      teacherNotes: String(opts.teacherNotes ?? '').trim(),
      reportTemplate:
        opts.reportTemplate !== undefined ? opts.reportTemplate : settings.reportTemplate,
      summativeAvgPct,
      formativeAvgPct,
      meanZScore,
      cohortStanding: overallStanding.band,
      assessments,
      skillProfile,
      generalNotes: noteRows.map((n) => ({
        title: n.title,
        body: n.body,
        date: n.created_at.slice(0, 10),
      })),
    },
  };
}

// Seed defaults on first API request
app.use('/api/*', async (c, next) => {
  await ensureSeeded(c.env.DB);
  await next();
});

// ================= AUTH (TEACHER ONLY) =================

app.get('/api/bootstrap', async (c) => {
  const settings = await getPublicSettings(c.env.DB);
  const session = await getSession(c);

  if (session?.role === 'teacher') {
    return c.json({
      authenticated: true,
      role: 'teacher',
      settings,
    });
  }

  return c.json({
    authenticated: false,
    role: null,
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

// ================= TEACHER OVERVIEW & ANALYTICS =================

app.get('/api/teacher/overview', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const [
    settings,
    ai,
    { results: classRows },
    { results: studentRows },
    { results: assessmentRows },
    { results: entryRows },
    { results: questionCounts },
    { results: templates },
    { results: reports },
  ] = await Promise.all([
    getPublicSettings(c.env.DB),
    getAiStatus(c.env),
    c.env.DB.prepare(
      'SELECT id, name, year_level, term, archived, created_at FROM classes WHERE archived = 0 ORDER BY year_level, name'
    ).all<{
      id: number;
      name: string;
      year_level: string;
      term: string;
      archived: number;
      created_at: string;
    }>(),
    c.env.DB.prepare(
      `SELECT s.id, s.class_id, c.name as class_name, c.year_level, s.name, s.pronouns, s.active, s.created_at,
              (SELECT COUNT(*) FROM student_reports sr WHERE sr.student_id = s.id) as reports_count,
              (SELECT COUNT(*) FROM general_notes gn WHERE gn.student_id = s.id) as notes_count
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE c.archived = 0 AND s.active = 1
       ORDER BY c.year_level, c.name, s.name`
    ).all<{
      id: number;
      class_id: number;
      class_name: string;
      year_level: string;
      name: string;
      pronouns: string;
      active: number;
      created_at: string;
      reports_count: number;
      notes_count: number;
    }>(),
    c.env.DB.prepare(
      `SELECT a.id, a.class_id, c.name as class_name, c.year_level,
              a.title, a.assessment_type, a.category, a.assessment_date, a.term, a.max_score,
              a.topic_focus, a.description, a.created_at, a.updated_at
       FROM assessments a
       JOIN classes c ON c.id = a.class_id
       WHERE c.archived = 0
       ORDER BY a.assessment_date DESC, a.id DESC`
    ).all<{
      id: number;
      class_id: number;
      class_name: string;
      year_level: string;
      title: string;
      assessment_type: 'summative' | 'formative';
      category: string;
      assessment_date: string;
      term: string;
      max_score: number;
      topic_focus: string;
      description: string;
      created_at: string;
      updated_at: string;
    }>(),
    c.env.DB.prepare(
      `SELECT fe.assessment_id, fe.student_id, fe.score, fe.absent
       FROM feedback_entries fe
       JOIN assessments a ON a.id = fe.assessment_id
       JOIN classes c ON c.id = a.class_id
       WHERE c.archived = 0`
    ).all<{ assessment_id: number; student_id: number; score: number | null; absent: number }>(),
    c.env.DB.prepare(
      'SELECT assessment_id, COUNT(*) as c FROM assessment_questions GROUP BY assessment_id'
    ).all<{ assessment_id: number; c: number }>(),
    c.env.DB.prepare(
      'SELECT id, label, body, target_field, category, sort_order FROM comment_templates ORDER BY sort_order ASC, id ASC'
    ).all(),
    c.env.DB.prepare(
      `SELECT sr.*, s.name as student_name, s.class_id, c.name as class_name
       FROM student_reports sr
       JOIN students s ON s.id = sr.student_id
       JOIN classes c ON c.id = s.class_id
       WHERE c.archived = 0
       ORDER BY sr.updated_at DESC, sr.id DESC`
    ).all(),
  ]);

  const qCountMap = new Map(questionCounts.map((q) => [q.assessment_id, q.c]));
  const studentsByClass = new Map<number, typeof studentRows>();
  for (const s of studentRows) {
    const arr = studentsByClass.get(s.class_id) ?? [];
    arr.push(s);
    studentsByClass.set(s.class_id, arr);
  }

  const entriesByAssessment = new Map<number, typeof entryRows>();
  for (const e of entryRows) {
    const arr = entriesByAssessment.get(e.assessment_id) ?? [];
    arr.push(e);
    entriesByAssessment.set(e.assessment_id, arr);
  }

  // Compute per-assessment stats + collect student-level stats
  const studentSumPcts = new Map<number, number[]>();
  const studentFormPcts = new Map<number, number[]>();
  const studentSumZ = new Map<number, number[]>();

  const assessments = assessmentRows.map((a) => {
    const aType = a.assessment_type === 'formative' ? 'formative' : 'summative';
    const classStudentCount = (studentsByClass.get(a.class_id) ?? []).length;
    const rows = entriesByAssessment.get(a.id) ?? [];
    const gradedCount = rows.filter((r) => r.score !== null || r.absent === 1).length;
    const pctValues = rows
      .filter((r) => r.absent === 0 && r.score !== null && a.max_score > 0)
      .map((r) => Math.round(((r.score as number) / a.max_score) * 1000) / 10);

    const cohort = computeCohortStats(pctValues);

    for (const r of rows) {
      if (r.absent === 0 && r.score !== null && a.max_score > 0) {
        const pct = Math.round((r.score / a.max_score) * 1000) / 10;
        const standing = computeStudentStanding(pct, pctValues);
        if (aType === 'summative') {
          const list = studentSumPcts.get(r.student_id) ?? [];
          list.push(pct);
          studentSumPcts.set(r.student_id, list);
          if (standing.zScore !== null) {
            const zList = studentSumZ.get(r.student_id) ?? [];
            zList.push(standing.zScore);
            studentSumZ.set(r.student_id, zList);
          }
        } else {
          const list = studentFormPcts.get(r.student_id) ?? [];
          list.push(pct);
          studentFormPcts.set(r.student_id, list);
        }
      }
    }

    return {
      ...a,
      assessment_type: aType,
      total_students: classStudentCount,
      graded_count: gradedCount,
      question_count: qCountMap.get(a.id) ?? 0,
      mean_pct: cohort.mean,
      median_pct: cohort.median,
      q1_pct: cohort.q1,
      q3_pct: cohort.q3,
      sd_pct: cohort.sd,
    };
  });

  // Compute class-level summative cohort averages so each student gets Top 15% / Middle 70% / Bottom 15%
  const classSummativeAvgsMap = new Map<number, number[]>();
  const studentAvgMap = new Map<number, { sumAvg: number | null; formAvg: number | null; allAvg: number | null }>();

  for (const s of studentRows) {
    const sums = studentSumPcts.get(s.id) ?? [];
    const forms = studentFormPcts.get(s.id) ?? [];
    const all = [...sums, ...forms];
    const sumAvg =
      sums.length > 0 ? Math.round((sums.reduce((a, b) => a + b, 0) / sums.length) * 10) / 10 : null;
    const formAvg =
      forms.length > 0 ? Math.round((forms.reduce((a, b) => a + b, 0) / forms.length) * 10) / 10 : null;
    const allAvg =
      all.length > 0 ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10 : null;
    studentAvgMap.set(s.id, { sumAvg, formAvg, allAvg });

    if (sumAvg !== null) {
      const arr = classSummativeAvgsMap.get(s.class_id) ?? [];
      arr.push(sumAvg);
      classSummativeAvgsMap.set(s.class_id, arr);
    }
  }

  const students = studentRows.map((s) => {
    const avgs = studentAvgMap.get(s.id)!;
    const cohortAvgs = classSummativeAvgsMap.get(s.class_id) ?? [];
    const standing = computeStudentStanding(avgs.sumAvg, cohortAvgs);
    const zs = studentSumZ.get(s.id) ?? [];
    const meanZ =
      zs.length > 0 ? Math.round((zs.reduce((a, b) => a + b, 0) / zs.length) * 100) / 100 : null;

    return {
      ...s,
      summative_count: (studentSumPcts.get(s.id) ?? []).length,
      formative_count: (studentFormPcts.get(s.id) ?? []).length,
      summative_avg: avgs.sumAvg,
      formative_avg: avgs.formAvg,
      overall_avg: avgs.allAvg,
      percentile: standing.percentile,
      cohort_band: standing.band,
      mean_z_score: meanZ,
    };
  });

  const classes = classRows.map((cls) => {
    const clsStudents = studentsByClass.get(cls.id) ?? [];
    const clsAssessments = assessments.filter((a) => a.class_id === cls.id);
    const sumCount = clsAssessments.filter((a) => a.assessment_type === 'summative').length;
    const formCount = clsAssessments.filter((a) => a.assessment_type === 'formative').length;
    const cohortAvgs = classSummativeAvgsMap.get(cls.id) ?? [];
    const clsStats = computeCohortStats(cohortAvgs);

    return {
      ...cls,
      student_count: clsStudents.length,
      assessment_count: clsAssessments.length,
      summative_count: sumCount,
      formative_count: formCount,
      summative_mean: clsStats.mean,
      summative_median: clsStats.median,
    };
  });

  return c.json({
    settings,
    ai,
    classes,
    students,
    assessments,
    templates,
    reports,
    stats: {
      totalClasses: classes.length,
      totalStudents: students.length,
      summativeAssessments: assessments.filter((a) => a.assessment_type === 'summative').length,
      formativeAssessments: assessments.filter((a) => a.assessment_type === 'formative').length,
      totalReports: reports.length,
    },
  });
});

// ---- Dedicated Class Detail Hub (Rankings + All Assessments) ----

app.get('/api/teacher/classes/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const classId = Number(c.req.param('id'));
  if (!Number.isInteger(classId)) return c.json({ error: 'Invalid class ID.' }, 400);

  const classInfo = await c.env.DB.prepare(
    'SELECT id, name, year_level, term, archived, created_at FROM classes WHERE id = ?'
  )
    .bind(classId)
    .first<{
      id: number;
      name: string;
      year_level: string;
      term: string;
      archived: number;
      created_at: string;
    }>();
  if (!classInfo) return c.json({ error: 'Class not found.' }, 404);

  const [{ results: studentRows }, { results: assessmentRows }, { results: entryRows }, { results: qCounts }] =
    await Promise.all([
      c.env.DB.prepare(
        'SELECT id, name, pronouns, active, created_at FROM students WHERE class_id = ? AND active = 1 ORDER BY name ASC'
      )
        .bind(classId)
        .all<{ id: number; name: string; pronouns: string; active: number; created_at: string }>(),
      c.env.DB.prepare(
        `SELECT id, class_id, title, assessment_type, category, assessment_date, term, max_score, topic_focus, description
         FROM assessments
         WHERE class_id = ?
         ORDER BY assessment_date ASC, id ASC`
      )
        .bind(classId)
        .all<{
          id: number;
          class_id: number;
          title: string;
          assessment_type: 'summative' | 'formative';
          category: string;
          assessment_date: string;
          term: string;
          max_score: number;
          topic_focus: string;
          description: string;
        }>(),
      c.env.DB.prepare(
        `SELECT fe.assessment_id, fe.student_id, fe.score, fe.absent
         FROM feedback_entries fe
         JOIN assessments a ON a.id = fe.assessment_id
         WHERE a.class_id = ?`
      )
        .bind(classId)
        .all<{ assessment_id: number; student_id: number; score: number | null; absent: number }>(),
      c.env.DB.prepare(
        `SELECT aq.assessment_id, COUNT(*) as c
         FROM assessment_questions aq
         JOIN assessments a ON a.id = aq.assessment_id
         WHERE a.class_id = ?
         GROUP BY aq.assessment_id`
      )
        .bind(classId)
        .all<{ assessment_id: number; c: number }>(),
    ]);

  const qMap = new Map(qCounts.map((q) => [q.assessment_id, q.c]));
  const entriesByAssessment = new Map<number, typeof entryRows>();
  for (const e of entryRows) {
    const arr = entriesByAssessment.get(e.assessment_id) ?? [];
    arr.push(e);
    entriesByAssessment.set(e.assessment_id, arr);
  }

  const cohortPctsByAssessment = new Map<number, number[]>();
  const assessments = assessmentRows.map((a) => {
    const aType = a.assessment_type === 'formative' ? 'formative' : 'summative';
    const rows = entriesByAssessment.get(a.id) ?? [];
    const pcts = rows
      .filter((r) => r.absent === 0 && r.score !== null && a.max_score > 0)
      .map((r) => Math.round(((r.score as number) / a.max_score) * 1000) / 10);
    cohortPctsByAssessment.set(a.id, pcts);
    const stats = computeCohortStats(pcts);

    return {
      ...a,
      assessment_type: aType,
      total_students: studentRows.length,
      graded_count: rows.filter((r) => r.score !== null || r.absent === 1).length,
      question_count: qMap.get(a.id) ?? 0,
      mean_pct: stats.mean,
      median_pct: stats.median,
      q1_pct: stats.q1,
      q3_pct: stats.q3,
      sd_pct: stats.sd,
    };
  });

  const entryLookup = new Map<string, { score: number | null; absent: number }>();
  for (const e of entryRows) {
    entryLookup.set(`${e.assessment_id}:${e.student_id}`, { score: e.score, absent: e.absent });
  }

  const rawStudents = studentRows.map((s) => {
    const scores: Record<
      number,
      { score: number | null; pct: number | null; absent: boolean; zScore: number | null; band: CohortBand }
    > = {};
    const sumPcts: number[] = [];
    const formPcts: number[] = [];
    const allPcts: number[] = [];
    const sumZs: number[] = [];
    const formZs: number[] = [];
    const allZs: number[] = [];

    for (const a of assessments) {
      const entry = entryLookup.get(`${a.id}:${s.id}`);
      const absent = entry?.absent === 1;
      const score = !absent && entry?.score !== null && entry?.score !== undefined ? entry.score : null;
      const pct =
        score !== null && a.max_score > 0 ? Math.round((score / a.max_score) * 1000) / 10 : null;
      const standing = computeStudentStanding(pct, cohortPctsByAssessment.get(a.id) ?? []);
      scores[a.id] = { score, pct, absent, zScore: standing.zScore, band: standing.band };

      if (pct !== null) {
        allPcts.push(pct);
        if (a.assessment_type === 'summative') sumPcts.push(pct);
        else formPcts.push(pct);
      }
      if (standing.zScore !== null) {
        allZs.push(standing.zScore);
        if (a.assessment_type === 'summative') sumZs.push(standing.zScore);
        else formZs.push(standing.zScore);
      }
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((x, y) => x + y, 0) / arr.length) * 10) / 10 : null;
    const avgZ = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((x, y) => x + y, 0) / arr.length) * 100) / 100 : null;

    return {
      ...s,
      scores,
      summative_avg: avg(sumPcts),
      formative_avg: avg(formPcts),
      all_avg: avg(allPcts),
      summative_z: avgZ(sumZs),
      formative_z: avgZ(formZs),
      all_z: avgZ(allZs),
    };
  });

  const sumAvgs = rawStudents.map((s) => s.summative_avg).filter((v): v is number => v !== null);
  const formAvgs = rawStudents.map((s) => s.formative_avg).filter((v): v is number => v !== null);
  const allAvgs = rawStudents.map((s) => s.all_avg).filter((v): v is number => v !== null);

  const students = rawStudents.map((s) => ({
    ...s,
    summative_standing: computeStudentStanding(s.summative_avg, sumAvgs),
    formative_standing: computeStudentStanding(s.formative_avg, formAvgs),
    all_standing: computeStudentStanding(s.all_avg, allAvgs),
  }));

  return c.json({
    classInfo,
    assessments,
    students,
    summaryStats: {
      summative: computeCohortStats(sumAvgs),
      formative: computeCohortStats(formAvgs),
      all: computeCohortStats(allAvgs),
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
    assessmentType: 'summative' | 'formative';
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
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
  const assessmentType = body.assessmentType === 'formative' ? 'formative' : 'summative';
  const assessmentDate = (body.assessmentDate || now.slice(0, 10)).slice(0, 10);
  const category = String(body.category || 'Topic Test').trim() || 'Topic Test';
  const term = String(body.term || cls.term || 'Term 1, 2026').trim();
  const topicFocus = String(body.topicFocus || '').trim();
  const description = String(body.description || '').trim();

  const res = await c.env.DB.prepare(
    `INSERT INTO assessments (
       class_id, title, assessment_type, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  )
    .bind(
      classId,
      title,
      assessmentType,
      category,
      assessmentDate,
      term,
      maxScore,
      topicFocus,
      description,
      now,
      now
    )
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
    assessmentType: 'summative' | 'formative';
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
  }>(c);

  const title = body.title !== undefined ? String(body.title).trim() : String(existing.title);
  if (!title) return c.json({ error: 'Title cannot be empty.' }, 400);

  const maxScore = body.maxScore !== undefined ? Number(body.maxScore) : Number(existing.max_score);
  if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) {
    return c.json({ error: 'Max score must be between 1 and 1000.' }, 400);
  }

  const assessmentType =
    body.assessmentType !== undefined
      ? body.assessmentType === 'formative'
        ? 'formative'
        : 'summative'
      : String(existing.assessment_type || 'summative');
  const category = body.category !== undefined ? String(body.category).trim() : String(existing.category);
  const assessmentDate =
    body.assessmentDate !== undefined
      ? String(body.assessmentDate).slice(0, 10)
      : String(existing.assessment_date);
  const term = body.term !== undefined ? String(body.term).trim() : String(existing.term);
  const topicFocus =
    body.topicFocus !== undefined ? String(body.topicFocus).trim() : String(existing.topic_focus);
  const description =
    body.description !== undefined ? String(body.description).trim() : String(existing.description);

  await c.env.DB.prepare(
    `UPDATE assessments
     SET title = ?, assessment_type = ?, category = ?, assessment_date = ?, term = ?, max_score = ?, topic_focus = ?, description = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      title,
      assessmentType,
      category,
      assessmentDate,
      term,
      maxScore,
      topicFocus,
      description,
      new Date().toISOString(),
      id
    )
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/assessments/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'DELETE FROM question_scores WHERE question_id IN (SELECT id FROM assessment_questions WHERE assessment_id = ?)'
    ).bind(id),
    c.env.DB.prepare('DELETE FROM assessment_questions WHERE assessment_id = ?').bind(id),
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
      assessment_type: 'summative' | 'formative';
      category: string;
      assessment_date: string;
      term: string;
      max_score: number;
      topic_focus: string;
      description: string;
      created_at: string;
      updated_at: string;
    }>();

  if (!assessment) return c.json({ error: 'Assessment not found.' }, 404);

  const [{ results: entries }, { results: questions }, { results: questionScores }] =
    await Promise.all([
      c.env.DB.prepare(
        `SELECT
           s.id as student_id,
           s.name as student_name,
           s.active as student_active,
           fe.id as entry_id,
           fe.score,
           COALESCE(fe.absent, 0) as absent,
           COALESCE(fe.mastery_level, '') as mastery_level,
           COALESCE(fe.comment, '') as comment,
           COALESCE(fe.strengths, '') as strengths,
           COALESCE(fe.next_steps, '') as next_steps,
           fe.updated_at
         FROM students s
         LEFT JOIN feedback_entries fe
           ON fe.student_id = s.id AND fe.assessment_id = ?
         WHERE s.class_id = ? AND (s.active = 1 OR fe.id IS NOT NULL)
         ORDER BY s.name ASC`
      )
        .bind(id, assessment.class_id)
        .all(),
      c.env.DB.prepare(
        `SELECT id, assessment_id, label, max_marks, skill_tag, sort_order
         FROM assessment_questions
         WHERE assessment_id = ?
         ORDER BY sort_order ASC, id ASC`
      )
        .bind(id)
        .all(),
      c.env.DB.prepare(
        `SELECT qs.question_id, qs.student_id, qs.marks
         FROM question_scores qs
         JOIN assessment_questions aq ON aq.id = qs.question_id
         WHERE aq.assessment_id = ?`
      )
        .bind(id)
        .all(),
    ]);

  return c.json({
    assessment: {
      ...assessment,
      assessment_type: assessment.assessment_type === 'formative' ? 'formative' : 'summative',
    },
    entries,
    questions,
    questionScores,
  });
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
    .bind(
      assessmentId,
      studentId,
      score,
      absent,
      masteryLevel,
      String(body.comment ?? '').trim(),
      String(body.strengths ?? '').trim(),
      String(body.nextSteps ?? '').trim(),
      now
    )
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
    updates: Array<{ studentId: number; score: number | null; absent: boolean; masteryLevel?: string }>;
  }>(c);

  const updates = Array.isArray(body.updates) ? body.updates : [];
  if (updates.length === 0) return c.json({ ok: true, count: 0 });

  const now = new Date().toISOString();
  const allowedMastery = new Set(['', 'Exceeding', 'On Track', 'Developing', 'Needs Support']);
  const stmts: D1PreparedStatement[] = [];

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
      stmts.push(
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
      stmts.push(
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

  if (stmts.length > 0) await c.env.DB.batch(stmts);
  return c.json({ ok: true, count: stmts.length });
});

// ---- Optional Question & Skill Breakdown ----

app.put('/api/teacher/assessments/:id/questions', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const assessmentId = Number(c.req.param('id'));
  if (!Number.isInteger(assessmentId)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  const existingAssessment = await c.env.DB.prepare('SELECT id FROM assessments WHERE id = ?')
    .bind(assessmentId)
    .first();
  if (!existingAssessment) return c.json({ error: 'Assessment not found.' }, 404);

  const body = await readJson<{
    questions: Array<{ id?: number; label: string; maxMarks: number; skillTag: string }>;
    syncMaxScore: boolean;
  }>(c);

  const incoming = Array.isArray(body.questions) ? body.questions : [];
  for (const q of incoming) {
    if (!String(q.label ?? '').trim()) {
      return c.json({ error: 'Every question needs a label (e.g. Q1).' }, 400);
    }
    const m = Number(q.maxMarks);
    if (!Number.isFinite(m) || m <= 0 || m > 500) {
      return c.json({ error: `Invalid max marks for ${q.label}.` }, 400);
    }
  }

  const { results: currentRows } = await c.env.DB.prepare(
    'SELECT id FROM assessment_questions WHERE assessment_id = ?'
  )
    .bind(assessmentId)
    .all<{ id: number }>();
  const existingIds = new Set(currentRows.map((r) => r.id));
  const keepIds = new Set<number>();

  for (let i = 0; i < incoming.length; i++) {
    const q = incoming[i];
    const label = String(q.label).trim();
    const maxMarks = Math.round(Number(q.maxMarks) * 100) / 100;
    const skillTag = String(q.skillTag ?? '').trim();

    if (q.id && existingIds.has(q.id)) {
      keepIds.add(q.id);
      await c.env.DB.prepare(
        'UPDATE assessment_questions SET label = ?, max_marks = ?, skill_tag = ?, sort_order = ? WHERE id = ? AND assessment_id = ?'
      )
        .bind(label, maxMarks, skillTag, i + 1, q.id, assessmentId)
        .run();
    } else {
      const inserted = await c.env.DB.prepare(
        'INSERT INTO assessment_questions (assessment_id, label, max_marks, skill_tag, sort_order) VALUES (?, ?, ?, ?, ?)'
      )
        .bind(assessmentId, label, maxMarks, skillTag, i + 1)
        .run();
      keepIds.add(Number(inserted.meta.last_row_id));
    }
  }

  // Delete removed questions & their scores
  const toDelete = Array.from(existingIds).filter((oldId) => !keepIds.has(oldId));
  if (toDelete.length > 0) {
    const delStmts: D1PreparedStatement[] = [];
    for (const delId of toDelete) {
      delStmts.push(c.env.DB.prepare('DELETE FROM question_scores WHERE question_id = ?').bind(delId));
      delStmts.push(c.env.DB.prepare('DELETE FROM assessment_questions WHERE id = ?').bind(delId));
    }
    await c.env.DB.batch(delStmts);
  }

  // Optionally sync assessment max_score to total question marks
  if (body.syncMaxScore && incoming.length > 0) {
    const totalMax =
      Math.round(incoming.reduce((sum, q) => sum + Number(q.maxMarks), 0) * 100) / 100;
    if (totalMax > 0) {
      await c.env.DB.prepare('UPDATE assessments SET max_score = ?, updated_at = ? WHERE id = ?')
        .bind(totalMax, new Date().toISOString(), assessmentId)
        .run();
    }
  }

  const { results: updatedQuestions } = await c.env.DB.prepare(
    'SELECT id, assessment_id, label, max_marks, skill_tag, sort_order FROM assessment_questions WHERE assessment_id = ? ORDER BY sort_order ASC, id ASC'
  )
    .bind(assessmentId)
    .all();

  return c.json({ ok: true, questions: updatedQuestions });
});

app.put('/api/teacher/assessments/:id/question-scores', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const assessmentId = Number(c.req.param('id'));
  if (!Number.isInteger(assessmentId)) return c.json({ error: 'Invalid assessment ID.' }, 400);

  const { results: questionRows } = await c.env.DB.prepare(
    'SELECT id, max_marks FROM assessment_questions WHERE assessment_id = ?'
  )
    .bind(assessmentId)
    .all<{ id: number; max_marks: number }>();

  const questionMap = new Map(questionRows.map((q) => [q.id, q.max_marks]));
  if (questionMap.size === 0) {
    return c.json({ error: 'Add questions before saving question scores.' }, 400);
  }

  const body = await readJson<{
    scores: Array<{ questionId: number; studentId: number; marks: number | null }>;
    autoSumTotals: boolean;
  }>(c);

  const scores = Array.isArray(body.scores) ? body.scores : [];
  const autoSumTotals = body.autoSumTotals !== false;
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const touchedStudents = new Set<number>();

  for (const item of scores) {
    if (!Number.isInteger(item.questionId) || !Number.isInteger(item.studentId)) continue;
    const maxMarks = questionMap.get(item.questionId);
    if (maxMarks === undefined) continue;

    touchedStudents.add(item.studentId);
    if (item.marks === null || item.marks === undefined) {
      stmts.push(
        c.env.DB.prepare('DELETE FROM question_scores WHERE question_id = ? AND student_id = ?').bind(
          item.questionId,
          item.studentId
        )
      );
    } else {
      const parsed = Number(item.marks);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxMarks * 1.5) {
        return c.json({ error: `Invalid question mark (${item.marks}).` }, 400);
      }
      const rounded = Math.round(parsed * 100) / 100;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO question_scores (question_id, student_id, marks, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(question_id, student_id) DO UPDATE SET
             marks = excluded.marks,
             updated_at = excluded.updated_at`
        ).bind(item.questionId, item.studentId, rounded, now)
      );
    }
  }

  if (stmts.length > 0) {
    await c.env.DB.batch(stmts);
  }

  // Auto-sum logged question marks into each touched student's total score (still manually overridable later!)
  if (autoSumTotals && touchedStudents.size > 0) {
    const { results: sums } = await c.env.DB.prepare(
      `SELECT qs.student_id, SUM(qs.marks) as total_marks, COUNT(qs.marks) as answered_count
       FROM question_scores qs
       JOIN assessment_questions aq ON aq.id = qs.question_id
       WHERE aq.assessment_id = ? AND qs.marks IS NOT NULL
       GROUP BY qs.student_id`
    )
      .bind(assessmentId)
      .all<{ student_id: number; total_marks: number; answered_count: number }>();

    const sumMap = new Map(sums.map((r) => [r.student_id, Math.round(r.total_marks * 100) / 100]));
    const totalStmts: D1PreparedStatement[] = [];

    for (const studentId of touchedStudents) {
      if (sumMap.has(studentId)) {
        const total = sumMap.get(studentId)!;
        totalStmts.push(
          c.env.DB.prepare(
            `INSERT INTO feedback_entries (assessment_id, student_id, score, absent, updated_at)
             VALUES (?, ?, ?, 0, ?)
             ON CONFLICT(assessment_id, student_id) DO UPDATE SET
               score = excluded.score,
               absent = 0,
               updated_at = excluded.updated_at`
          ).bind(assessmentId, studentId, total, now)
        );
      }
    }
    if (totalStmts.length > 0) {
      await c.env.DB.batch(totalStmts);
    }
  }

  return c.json({ ok: true });
});

// ---- Classes & Students (Name-only, no Student IDs or PINs needed) ----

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

app.delete('/api/teacher/classes/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid class ID.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'DELETE FROM question_scores WHERE question_id IN (SELECT aq.id FROM assessment_questions aq JOIN assessments a ON a.id = aq.assessment_id WHERE a.class_id = ?)'
    ).bind(id),
    c.env.DB.prepare(
      'DELETE FROM assessment_questions WHERE assessment_id IN (SELECT id FROM assessments WHERE class_id = ?)'
    ).bind(id),
    c.env.DB.prepare(
      'DELETE FROM feedback_entries WHERE assessment_id IN (SELECT id FROM assessments WHERE class_id = ?)'
    ).bind(id),
    c.env.DB.prepare('DELETE FROM assessments WHERE class_id = ?').bind(id),
    c.env.DB.prepare(
      'DELETE FROM student_reports WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)'
    ).bind(id),
    c.env.DB.prepare(
      'DELETE FROM general_notes WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)'
    ).bind(id),
    c.env.DB.prepare('DELETE FROM students WHERE class_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM classes WHERE id = ?').bind(id),
  ]);

  return c.json({ ok: true });
});

app.get('/api/teacher/students/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  const built = await buildStudentReportContext(c.env.DB, id, {});
  if (!built) return c.json({ error: 'Student not found.' }, 404);

  const [{ results: resultsRows }, { results: notesRows }, { results: reportRows }] =
    await Promise.all([
      c.env.DB.prepare(
        `SELECT
           fe.id as entry_id,
           a.id as assessment_id,
           a.title,
           a.assessment_type,
           a.category,
           a.assessment_date,
           a.term,
           a.max_score,
           a.topic_focus,
           fe.score,
           fe.absent,
           fe.mastery_level,
           fe.comment,
           fe.strengths,
           fe.next_steps,
           fe.updated_at
         FROM feedback_entries fe
         JOIN assessments a ON a.id = fe.assessment_id
         WHERE fe.student_id = ?
         ORDER BY a.assessment_date DESC, a.id DESC`
      )
        .bind(id)
        .all<{
          entry_id: number;
          assessment_id: number;
          title: string;
          assessment_type: 'summative' | 'formative';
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
          updated_at: string;
        }>(),
      c.env.DB.prepare(
        'SELECT id, term, title, body, created_at, updated_at FROM general_notes WHERE student_id = ? ORDER BY created_at DESC, id DESC'
      )
        .bind(id)
        .all(),
      c.env.DB.prepare('SELECT * FROM student_reports WHERE student_id = ? ORDER BY updated_at DESC, id DESC')
        .bind(id)
        .all(),
    ]);

  const standingMap = new Map(
    built.context.assessments.map((a) => [a.title + a.date, { band: a.band, zScore: a.zScore }])
  );

  const enrichedResults = resultsRows.map((r) => {
    const extra = standingMap.get(r.title + r.assessment_date);
    return {
      ...r,
      assessment_type: r.assessment_type === 'formative' ? 'formative' : 'summative',
      band: extra?.band ?? '',
      z_score: extra?.zScore ?? null,
    };
  });

  return c.json({
    student: built.student,
    summary: {
      summativeAvgPct: built.context.summativeAvgPct,
      formativeAvgPct: built.context.formativeAvgPct,
      meanZScore: built.context.meanZScore,
      cohortStanding: built.context.cohortStanding,
    },
    skillProfile: built.context.skillProfile,
    results: enrichedResults,
    notes: notesRows,
    reports: reportRows,
  });
});

app.post('/api/teacher/students', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ classId: number; name: string; pronouns: string }>(c);
  const classId = Number(body.classId);
  const name = normalizeStudentName(String(body.name ?? ''));
  const pronouns = String(body.pronouns ?? '').trim();

  if (!Number.isInteger(classId)) return c.json({ error: 'Select a valid class.' }, 400);
  if (!name) return c.json({ error: 'Student name is required.' }, 400);

  const cls = await c.env.DB.prepare('SELECT id FROM classes WHERE id = ?').bind(classId).first();
  if (!cls) return c.json({ error: 'Class not found.' }, 404);

  const internalCode = generateInternalStudentCode();
  const res = await c.env.DB.prepare(
    'INSERT INTO students (class_id, student_code, name, pronouns, pin_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
  )
    .bind(classId, internalCode, name, pronouns, 'disabled', new Date().toISOString())
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id), name }, 201);
});

app.post('/api/teacher/students/bulk', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ classId: number; names: string[] }>(c);
  const classId = Number(body.classId);
  if (!Number.isInteger(classId)) return c.json({ error: 'Select a valid class.' }, 400);

  const cls = await c.env.DB.prepare('SELECT id FROM classes WHERE id = ?').bind(classId).first();
  if (!cls) return c.json({ error: 'Class not found.' }, 404);

  const names = (Array.isArray(body.names) ? body.names : [])
    .map((n) => normalizeStudentName(String(n ?? '')))
    .filter(Boolean)
    .slice(0, 80);

  if (names.length === 0) return c.json({ error: 'Paste at least one student name.' }, 400);

  const now = new Date().toISOString();
  const stmts = names.map((name) =>
    c.env.DB.prepare(
      'INSERT INTO students (class_id, student_code, name, pronouns, pin_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
    ).bind(classId, generateInternalStudentCode(), name, '', 'disabled', now)
  );
  await c.env.DB.batch(stmts);

  return c.json({ ok: true, count: names.length }, 201);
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

  const body = await readJson<{ name: string; classId: number; pronouns: string; active: boolean }>(c);
  const name = body.name !== undefined ? normalizeStudentName(String(body.name)) : String(existing.name);
  if (!name) return c.json({ error: 'Student name cannot be empty.' }, 400);

  const classId = body.classId !== undefined ? Number(body.classId) : Number(existing.class_id);
  const pronouns = body.pronouns !== undefined ? String(body.pronouns).trim() : String(existing.pronouns ?? '');
  const active = body.active !== undefined ? (body.active ? 1 : 0) : Number(existing.active);

  await c.env.DB.prepare('UPDATE students SET name = ?, class_id = ?, pronouns = ?, active = ? WHERE id = ?')
    .bind(name, classId, pronouns, active, id)
    .run();

  return c.json({ ok: true });
});

app.delete('/api/teacher/students/:id', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid student ID.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM question_scores WHERE student_id = ?').bind(id),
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

  const body = await readJson<{ title: string; body: string; term: string }>(c);
  const title = String(body.title ?? '').trim();
  const noteBody = String(body.body ?? '').trim();
  if (!title || !noteBody) return c.json({ error: 'Title and note text are required.' }, 400);

  const term = String(body.term ?? (await getSetting(c.env.DB, 'current_term', 'Term 1, 2026'))).trim();
  const now = new Date().toISOString();

  const res = await c.env.DB.prepare(
    'INSERT INTO general_notes (student_id, term, title, body, published, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
  )
    .bind(studentId, term, title, noteBody, now, now)
    .run();

  return c.json({ ok: true, id: Number(res.meta.last_row_id) }, 201);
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

// ---- 3-Engine AI & Reports ----

app.post('/api/teacher/ai/config', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ provider: AiProvider; apiKey: string; clearKey: boolean; model: string }>(c);

  if (body.provider === 'cloudflare' || body.provider === 'gemini') {
    await setSetting(c.env.DB, 'ai_provider', normalizeProvider(body.provider));
  }
  if (body.clearKey) {
    await c.env.DB.prepare("DELETE FROM settings WHERE key = 'gemini_api_key'").run();
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    await setSetting(c.env.DB, 'gemini_api_key', body.apiKey.trim());
  }
  if (typeof body.model === 'string' && body.model.trim()) {
    if (!(ALLOWED_GEMINI_MODELS as readonly string[]).includes(body.model.trim())) {
      return c.json({ error: 'Unsupported Gemini model selected.' }, 400);
    }
    await setSetting(c.env.DB, 'gemini_model', normalizeModel(body.model.trim()));
  }

  return c.json({ ok: true, ai: await getAiStatus(c.env) });
});

app.post('/api/teacher/ai/test', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{ provider: AiProvider; apiKey: string; model: string }>(c);
  try {
    const result = await testAiConnection(c.env, {
      provider: body.provider,
      apiKey: body.apiKey,
      model: body.model,
    });
    return c.json({ ok: true, ...result });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'AI connection test failed.' },
      400
    );
  }
});

function maskReport(context: Parameters<typeof buildReportPrompts>[0]) {
  const names = [context.studentName, ...context.studentName.split(/\s+/)]
    .filter(name => name.length > 1);
  const masked = {
    ...context,
    studentName: '[Student]',
    className: '[Class]',
    schoolName: '[School]',
  };
  return JSON.parse(JSON.stringify(masked, (key, value) => {
    if (typeof value !== 'string' || ['studentName','className','schoolName','tone','length','assessmentType'].includes(key)) return value;
    let text = value;
    for (const name of names) text = text.replaceAll(name, '[Student]');
    if (context.className) text = text.replaceAll(context.className, '[Class]');
    if (context.schoolName) text = text.replaceAll(context.schoolName, '[School]');
    return text;
  })) as typeof masked;
}

app.post('/api/teacher/ai/build-report-prompt', async (c) => {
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
    reportTemplate: string;
  }>(c);

  const studentId = Number(body.studentId);
  if (!Number.isInteger(studentId)) return c.json({ error: 'Select a student first.' }, 400);

  const built = await buildStudentReportContext(c.env.DB, studentId, body);
  if (!built) return c.json({ error: 'Student not found.' }, 404);

  // Preview must not edit the teacher's stored student profile.
  const { webPrompt } = buildReportPrompts(maskReport(built.context));
  return c.json({ ok: true, prompt: webPrompt });
});

app.post('/api/teacher/ai/generate-report', async (c) => {
  const session = await requireTeacher(c);
  if (!session) return c.json({ error: 'Teacher authentication required.' }, 401);

  const body = await readJson<{
    studentId: number;
    provider: AiProvider;
    term: string;
    pronouns: string;
    tone: 'formal' | 'encouraging' | 'concise';
    length: 'short' | 'standard' | 'detailed';
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherNotes: string;
    reportTemplate: string;
  }>(c);

  const studentId = Number(body.studentId);
  if (!Number.isInteger(studentId)) return c.json({ error: 'Select a student first.' }, 400);

  const built = await buildStudentReportContext(c.env.DB, studentId, body);
  if (!built) return c.json({ error: 'Student not found.' }, 404);

  if (body.pronouns !== undefined && built.context.pronouns !== (built.student.pronouns ?? '')) {
    await c.env.DB.prepare('UPDATE students SET pronouns = ? WHERE id = ?')
      .bind(built.context.pronouns, studentId)
      .run();
  }

  try {
    const draft = await generateStudentReport(c.env, maskReport(built.context), body.provider);
    return c.json({ ok: true, draft });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Report generation failed.' },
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

  const [settings, student, assessment, { results: qRows }] = await Promise.all([
    getPublicSettings(c.env.DB),
    getStudentById(c.env.DB, studentId),
    c.env.DB.prepare(
      'SELECT id, title, assessment_type, category, max_score, topic_focus FROM assessments WHERE id = ?'
    )
      .bind(assessmentId)
      .first<{
        id: number;
        title: string;
        assessment_type: string;
        category: string;
        max_score: number;
        topic_focus: string;
      }>(),
    c.env.DB.prepare(
      `SELECT aq.label, aq.skill_tag, aq.max_marks, qs.marks
       FROM assessment_questions aq
       JOIN question_scores qs ON qs.question_id = aq.id
       WHERE aq.assessment_id = ? AND qs.student_id = ? AND qs.marks IS NOT NULL`
    )
      .bind(assessmentId, studentId)
      .all<{ label: string; skill_tag: string; max_marks: number; marks: number }>(),
  ]);

  if (!student || !assessment) {
    return c.json({ error: 'Student or assessment not found.' }, 404);
  }

  const weakQuestions: string[] = [];
  const strongQuestions: string[] = [];
  for (const q of qRows) {
    const pct = q.max_marks > 0 ? (q.marks / q.max_marks) * 100 : 0;
    const tag = q.skill_tag ? `${q.label} (${q.skill_tag}): ${q.marks}/${q.max_marks}` : `${q.label}: ${q.marks}/${q.max_marks}`;
    if (pct < 50) weakQuestions.push(tag);
    else if (pct >= 90) strongQuestions.push(tag);
  }

  const absent = Boolean(body.absent);
  const score = !absent && body.score !== null && body.score !== undefined ? Number(body.score) : null;
  const pct =
    !absent && score !== null && Number.isFinite(score) && assessment.max_score > 0
      ? Math.round((score / assessment.max_score) * 1000) / 10
      : null;

  try {
    const draft = await draftEntryFeedback(c.env, {
      schoolName: settings.teacherName || 'Scotch College Mathematics',
      studentName: student.name,
      className: student.class_name,
      assessmentTitle: assessment.title,
      assessmentType: assessment.assessment_type === 'formative' ? 'Formative' : 'Summative',
      category: assessment.category,
      topicFocus: assessment.topic_focus || '',
      score,
      maxScore: assessment.max_score,
      percentage: pct,
      absent,
      masteryLevel: String(body.masteryLevel ?? '').trim(),
      teacherHint: String(body.teacherHint ?? '').trim(),
      weakQuestions,
      strongQuestions,
    });
    return c.json({ ok: true, draft });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to draft feedback.' },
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
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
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
  }>(c);

  const title = body.title !== undefined ? String(body.title).trim() : String(existing.title);
  const summary = body.summary !== undefined ? String(body.summary).trim() : String(existing.summary);
  if (!title || !summary) return c.json({ error: 'Title and summary cannot be empty.' }, 400);

  await c.env.DB.prepare(
    `UPDATE student_reports SET
       term = ?, title = ?, summary = ?, strengths = ?, growth_areas = ?, recommendations = ?,
       effort_rating = ?, homework_rating = ?, participation_rating = ?, teacher_inputs = ?,
       tone = ?, model_used = ?, updated_at = ?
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
    showGradeBands: boolean;
    reportTemplate: string;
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
  if (typeof body.showGradeBands === 'boolean') {
    await setSetting(c.env.DB, 'show_grade_bands', body.showGradeBands ? 'true' : 'false');
  }
  if (typeof body.reportTemplate === 'string') {
    await setSetting(c.env.DB, 'report_template', body.reportTemplate.trim());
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
    { results: questions },
    { results: questionScores },
    { results: entries },
    { results: notes },
    { results: reports },
    { results: templates },
  ] = await Promise.all([
    getPublicSettings(c.env.DB),
    c.env.DB.prepare('SELECT * FROM classes').all(),
    c.env.DB.prepare('SELECT id, class_id, name, pronouns, active, created_at FROM students').all(),
    c.env.DB.prepare('SELECT * FROM assessments').all(),
    c.env.DB.prepare('SELECT * FROM assessment_questions').all(),
    c.env.DB.prepare('SELECT * FROM question_scores').all(),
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
    assessmentQuestions: questions,
    questionScores,
    feedbackEntries: entries,
    generalNotes: notes,
    studentReports: reports,
    commentTemplates: templates,
  });
});

// Fallback to static SPA assets
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
