import { hashSecret } from './auth';
import { DEFAULT_REPORT_TEMPLATE, LEGACY_DEFAULT_REPORT_TEMPLATE } from './ai';
import type { PublicSettings } from './types';

export async function getSetting(db: D1Database, key: string, fallback = ''): Promise<string> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row ? row.value : fallback;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind(key, value)
    .run();
}

export async function getPublicSettings(db: D1Database): Promise<PublicSettings> {
  const { results } = await db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN (
        'portal_name', 'teacher_name', 'current_term', 'show_grade_bands', 'report_template'
      )`
    )
    .all<{ key: string; value: string }>();

  const map = new Map(results.map((r) => [r.key, r.value]));
  const rawTemplate = map.get('report_template') ?? '';
  const reportTemplate =
    !rawTemplate.trim() || rawTemplate.trim() === LEGACY_DEFAULT_REPORT_TEMPLATE.trim()
      ? DEFAULT_REPORT_TEMPLATE
      : rawTemplate;
  return {
    portalName: map.get('portal_name') || 'Scotch Maths Feedback',
    teacherName: map.get('teacher_name') || 'Scotch College Mathematics',
    currentTerm: map.get('current_term') || 'Term 1, 2026',
    showGradeBands: (map.get('show_grade_bands') ?? 'true') === 'true',
    reportTemplate,
  };
}

let seededInIsolate = false;

export async function ensureSeeded(db: D1Database): Promise<void> {
  if (seededInIsolate) return;

  const existingPass = await getSetting(db, 'teacher_passcode_hash');
  if (!existingPass) {
    const passHash = await hashSecret('scotch2026');
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('portal_name', 'Scotch Maths Feedback'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('teacher_name', 'Scotch College Mathematics'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('current_term', 'Term 1, 2026'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('show_grade_bands', 'true'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('ai_provider', 'cloudflare'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('report_template', DEFAULT_REPORT_TEMPLATE),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('teacher_passcode_hash', passHash),
    ]);
  }

  const templatesSeeded = await getSetting(db, 'templates_seeded');
  if (!templatesSeeded) {
    const existingTemplates = await db
      .prepare('SELECT COUNT(*) as c FROM comment_templates')
      .first<{ c: number }>();

    if ((existingTemplates?.c ?? 0) === 0) {
      const templates = [
        {
          label: 'Clear working out',
          body: 'Very clear, step-by-step mathematical working made reasoning easy to follow.',
          target: 'strengths',
          category: 'Working & Communication',
          sort: 1,
        },
        {
          label: 'Strong problem solving',
          body: 'Confident approach to multi-step worded problems and unfamiliar contexts.',
          target: 'strengths',
          category: 'Problem Solving',
          sort: 2,
        },
        {
          label: 'Accurate algebra skills',
          body: 'Strong accuracy with algebraic manipulation, substitution, and balancing equations.',
          target: 'strengths',
          category: 'Algebra',
          sort: 3,
        },
        {
          label: 'Great improvement',
          body: 'Noticeable improvement compared to the previous assessment — consistent revision is paying off.',
          target: 'comment',
          category: 'Growth & Effort',
          sort: 4,
        },
        {
          label: 'Solid foundational mastery',
          body: 'Demonstrated a reliable grasp of core mathematical skills across the paper.',
          target: 'comment',
          category: 'General',
          sort: 5,
        },
        {
          label: 'Check negative signs',
          body: 'Double-check negative signs when expanding brackets or moving terms across the equals sign.',
          target: 'next_steps',
          category: 'Algebra',
          sort: 6,
        },
        {
          label: 'Show intermediate steps',
          body: 'Write down each intermediate line of working to earn method marks even if an arithmetic slip occurs.',
          target: 'next_steps',
          category: 'Working & Communication',
          sort: 7,
        },
        {
          label: 'Include units & rounding',
          body: 'Remember to include correct units and check required decimal places or significant figures.',
          target: 'next_steps',
          category: 'Measurement & Accuracy',
          sort: 8,
        },
        {
          label: 'Practise worded problems',
          body: 'Underline key information in worded questions and define a variable before writing an equation.',
          target: 'next_steps',
          category: 'Problem Solving',
          sort: 9,
        },
        {
          label: 'Review fractions & ratios',
          body: 'Revisit simplifying fractions and common denominators before the next topic test.',
          target: 'next_steps',
          category: 'Number',
          sort: 10,
        },
      ];

      await db.batch(
        templates.map((t) =>
          db
            .prepare(
              'INSERT INTO comment_templates (label, body, target_field, category, sort_order) VALUES (?, ?, ?, ?, ?)'
            )
            .bind(t.label, t.body, t.target, t.category, t.sort)
        )
      );
    }

    await setSetting(db, 'templates_seeded', 'true');
  }

  seededInIsolate = true;
}
