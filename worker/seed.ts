import { hashSecret } from './auth';
import type { PublicSettings } from './types';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400 * 1000).toISOString();
}

function daysAgoDate(days: number): string {
  return new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
}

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
        'portal_name', 'teacher_name', 'current_term',
        'allow_name_picker', 'show_grade_bands', 'allow_student_reflection', 'show_demo_hint'
      )`
    )
    .all<{ key: string; value: string }>();

  const map = new Map(results.map((r) => [r.key, r.value]));
  return {
    portalName: map.get('portal_name') || 'Scotch Maths Feedback',
    teacherName: map.get('teacher_name') || 'Scotch College Mathematics',
    currentTerm: map.get('current_term') || 'Term 1, 2026',
    allowNamePicker: (map.get('allow_name_picker') ?? 'false') === 'true',
    showGradeBands: (map.get('show_grade_bands') ?? 'true') === 'true',
    allowStudentReflection: (map.get('allow_student_reflection') ?? 'true') === 'true',
    showDemoHint: (map.get('show_demo_hint') ?? 'true') === 'true',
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
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('allow_name_picker', 'false'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('show_grade_bands', 'true'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('allow_student_reflection', 'true'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('show_demo_hint', 'true'),
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind('teacher_passcode_hash', passHash),
    ]);
  }

  const classCount = await db
    .prepare('SELECT COUNT(*) as c FROM classes')
    .first<{ c: number }>();

  if ((classCount?.c ?? 0) > 0) {
    seededInIsolate = true;
    return;
  }

  // 1. Seed Comment Templates (Reusable Maths Feedback Snippets)
  const templates = [
    {
      label: 'Clear working out',
      body: 'Very clear, step-by-step mathematical working made your reasoning easy to follow.',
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
      body: 'Noticeable improvement compared to the previous assessment — your consistent revision is paying off.',
      target: 'comment',
      category: 'Growth & Effort',
      sort: 4,
    },
    {
      label: 'Solid foundational mastery',
      body: 'You demonstrated a reliable grasp of the core skills across Section A and Section B.',
      target: 'comment',
      category: 'General',
      sort: 5,
    },
    {
      label: 'Encouraging effort',
      body: 'Good persistence on the extended questions. Keep building confidence by checking each step.',
      target: 'comment',
      category: 'Growth & Effort',
      sort: 6,
    },
    {
      label: 'Check negative signs',
      body: 'Double-check negative signs when expanding brackets or moving terms across the equals sign.',
      target: 'next_steps',
      category: 'Algebra',
      sort: 7,
    },
    {
      label: 'Show intermediate steps',
      body: 'Write down each intermediate line of working so you can earn method marks even if an arithmetic slip occurs.',
      target: 'next_steps',
      category: 'Working & Communication',
      sort: 8,
    },
    {
      label: 'Include units & rounding',
      body: 'Remember to include correct units and check the required decimal places or significant figures.',
      target: 'next_steps',
      category: 'Measurement & Accuracy',
      sort: 9,
    },
    {
      label: 'Practise worded problems',
      body: 'Underline key information in worded questions and define a variable before writing an equation.',
      target: 'next_steps',
      category: 'Problem Solving',
      sort: 10,
    },
    {
      label: 'Review fractions & ratios',
      body: 'Revisit simplifying fractions and common denominators before the next topic test.',
      target: 'next_steps',
      category: 'Number',
      sort: 11,
    },
    {
      label: 'Pace & time check',
      body: 'Allow 5 minutes at the end to verify answers by substituting back into the original equation.',
      target: 'next_steps',
      category: 'Exam Technique',
      sort: 12,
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

  // 2. Seed Classes (matching Scotch College Year 7-9 Maths)
  const c7 = Number(
    (
      await db
        .prepare('INSERT INTO classes (name, year_level, term, created_at) VALUES (?, ?, ?, ?)')
        .bind('Year 7 Maths (7M1)', 'Year 7', 'Term 1, 2026', daysAgoIso(45))
        .run()
    ).meta.last_row_id
  );
  const c8 = Number(
    (
      await db
        .prepare('INSERT INTO classes (name, year_level, term, created_at) VALUES (?, ?, ?, ?)')
        .bind('Year 8 Maths (8M2)', 'Year 8', 'Term 1, 2026', daysAgoIso(45))
        .run()
    ).meta.last_row_id
  );
  const c9 = Number(
    (
      await db
        .prepare('INSERT INTO classes (name, year_level, term, created_at) VALUES (?, ?, ?, ?)')
        .bind('Year 9 Maths (9M3)', 'Year 9', 'Term 1, 2026', daysAgoIso(45))
        .run()
    ).meta.last_row_id
  );

  // 3. Seed Students (same codes as Scotch Maths Store; demo PIN = 1234)
  const defaultPinHash = await hashSecret('1234');
  const studentSeeds = [
    { classId: c7, code: 'SC701', name: 'Liam Harrison' },
    { classId: c7, code: 'SC702', name: 'Oliver Chen' },
    { classId: c7, code: 'SC703', name: 'Noah Patel' },
    { classId: c7, code: 'SC704', name: 'Ethan Brooks' },
    { classId: c7, code: 'SC705', name: 'Lucas Wright' },
    { classId: c7, code: 'SC706', name: 'Jack Thompson' },
    { classId: c8, code: 'SC801', name: 'William Park' },
    { classId: c8, code: 'SC802', name: 'Henry Nguyen' },
    { classId: c8, code: 'SC803', name: 'James Cooper' },
    { classId: c8, code: 'SC804', name: 'Alexander Reid' },
    { classId: c8, code: 'SC805', name: 'Daniel Kim' },
    { classId: c9, code: 'SC901', name: 'Lachlan Ross' },
    { classId: c9, code: 'SC902', name: 'Thomas Evans' },
    { classId: c9, code: 'SC903', name: 'Samuel Wu' },
    { classId: c9, code: 'SC904', name: 'Benjamin Clark' },
  ];

  const studentRes = await db.batch(
    studentSeeds.map((s) =>
      db
        .prepare(
          'INSERT INTO students (class_id, student_code, name, pin_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
        )
        .bind(s.classId, s.code, s.name, defaultPinHash, daysAgoIso(44))
    )
  );
  const sid: Record<string, number> = {};
  studentSeeds.forEach((s, idx) => {
    sid[s.code] = Number(studentRes[idx].meta.last_row_id);
  });

  // 4. Seed Assessments
  const a7_1 = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c7,
          'Topic Test 1: Integers & Order of Operations',
          'Topic Test',
          daysAgoDate(32),
          'Term 1, 2026',
          40,
          'Directed numbers, index notation & BIDMAS',
          'Non-calculator assessment covering Chapter 1 fundamentals and short application problems.',
          1,
          daysAgoIso(32),
          daysAgoIso(30)
        )
        .run()
    ).meta.last_row_id
  );

  const a7_2 = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c7,
          'Quiz 2: Fractions, Decimals & Percentages',
          'Quiz',
          daysAgoDate(16),
          'Term 1, 2026',
          25,
          'Equivalence, percentage change & ratio reasoning',
          '25-minute formative check midway through Term 1.',
          1,
          daysAgoIso(16),
          daysAgoIso(14)
        )
        .run()
    ).meta.last_row_id
  );

  const a7_3 = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c7,
          'Topic Test 2: Algebraic Expressions & Equations',
          'Topic Test',
          daysAgoDate(4),
          'Term 1, 2026',
          50,
          'Substitution, like terms, expanding brackets & solving 2-step equations',
          'End-of-unit test including a 10-mark extended problem-solving section.',
          1,
          daysAgoIso(4),
          daysAgoIso(2)
        )
        .run()
    ).meta.last_row_id
  );

  const a7_draft = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c7,
          'Term 1 Problem-Solving Investigation',
          'Investigation',
          daysAgoDate(1),
          'Term 1, 2026',
          30,
          'Linear patterns & modelling real-world costs',
          'Currently being marked — hidden from students until published.',
          0,
          daysAgoIso(1),
          daysAgoIso(1)
        )
        .run()
    ).meta.last_row_id
  );

  const a8_1 = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c8,
          'Topic Test 1: Pythagoras & Measurement',
          'Topic Test',
          daysAgoDate(10),
          'Term 1, 2026',
          45,
          'Right-angled triangles, perimeter, composite area & volume',
          'CAS calculator permitted for Section B.',
          1,
          daysAgoIso(10),
          daysAgoIso(8)
        )
        .run()
    ).meta.last_row_id
  );

  const a9_1 = Number(
    (
      await db
        .prepare(
          `INSERT INTO assessments (class_id, title, category, assessment_date, term, max_score, topic_focus, description, published, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          c9,
          'Mid-Term Exam: Linear Relations & Quadratics',
          'Mid-Term Exam',
          daysAgoDate(6),
          'Term 1, 2026',
          60,
          'Gradient-intercept form, parallel lines & factorising monic quadratics',
          '60-minute summative exam covering Chapters 1–3.',
          1,
          daysAgoIso(6),
          daysAgoIso(4)
        )
        .run()
    ).meta.last_row_id
  );

  // 5. Seed Feedback Entries
  const entrySql = `
    INSERT INTO feedback_entries (
      assessment_id, student_id, score, absent, mastery_level,
      comment, strengths, next_steps, student_read_at, student_reflection, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const entries: Array<
    [number, number, number | null, number, string, string, string, string, string | null, string, string]
  > = [
    // Year 7 — Topic Test 1 (out of 40)
    [
      a7_1, sid.SC701, 33, 0, 'On Track',
      'A confident start to Year 7 Maths, Liam. You handled directed numbers accurately and laid out your steps neatly.',
      'Accurate mental arithmetic with negative integers and clear vertical working.',
      'Watch brackets with exponents such as (-3)^2 versus -3^2.',
      daysAgoIso(28), 'Thanks! I wrote a reminder about brackets with squares in my summary book.', daysAgoIso(30),
    ],
    [
      a7_1, sid.SC702, 37.5, 0, 'Exceeding',
      'Excellent work, Oliver. Nearly full marks across both routine and extension questions.',
      'Flawless order of operations and strong reasoning on the number puzzle in Q12.',
      'Double-check the final rounding instruction on Q14 to secure full marks.',
      daysAgoIso(29), 'Will do — I missed the nearest whole number note.', daysAgoIso(30),
    ],
    [
      a7_1, sid.SC703, 29, 0, 'On Track',
      'Solid effort, Noah. Your understanding of positive and negative operations is developing steadily.',
      'Good accuracy on Sections A and B.',
      'Show each line of BIDMAS working rather than combining two steps at once.',
      daysAgoIso(27), '', daysAgoIso(30),
    ],
    [
      a7_1, sid.SC704, 24, 0, 'Developing',
      'Good persistence throughout the test, Ethan. Let us consolidate subtracting negative integers together in tutorial.',
      'Strong start on number line ordering and index notation.',
      'Practise 10 minutes of directed number drills from Ex 1D before the next quiz.',
      null, '', daysAgoIso(30),
    ],
    [
      a7_1, sid.SC705, 35, 0, 'Exceeding',
      'Very well done, Lucas. Thoughtful working and strong accuracy throughout.',
      'Very clear, step-by-step mathematical working made your reasoning easy to follow.',
      'Attempt the extension challenge in Section C earlier so you have time to verify.',
      daysAgoIso(28), '', daysAgoIso(30),
    ],
    [
      a7_1, sid.SC706, null, 1, '',
      'Absent on test day — catch-up sitting scheduled for next Wednesday lunchtime.',
      '',
      'Review Chapter 1 summary sheet before the catch-up session.',
      null, '', daysAgoIso(30),
    ],

    // Year 7 — Quiz 2 (out of 25)
    [
      a7_2, sid.SC701, 21.5, 0, 'Exceeding',
      'Great step up from Test 1, Liam! Your percentage increase/decrease solutions were spot on.',
      'Clean conversions between fractions, decimals, and percentages.',
      'Remember to simplify final ratios completely (e.g., 12:18 → 2:3).',
      daysAgoIso(12), 'I will check for common factors on ratio questions.', daysAgoIso(14),
    ],
    [
      a7_2, sid.SC702, 23, 0, 'Exceeding',
      'Consistently high accuracy, Oliver. Excellent clarity on the discount worded question.',
      'Strong problem solving and clear justification of every step.',
      'Keep challenging yourself with the enrichment extension tasks.',
      daysAgoIso(13), '', daysAgoIso(14),
    ],
    [
      a7_2, sid.SC703, 19, 0, 'On Track',
      'Good progress, Noah — much cleaner layout than last time.',
      'Accurate fraction multiplication and decimal placement.',
      'Revisit finding common denominators when adding mixed numerals.',
      null, '', daysAgoIso(14),
    ],
    [
      a7_2, sid.SC704, 17, 0, 'On Track',
      'Noticeable improvement compared to Topic Test 1 — your revision really showed here, Ethan.',
      'Great work on percentage of a quantity questions.',
      'Read worded discount questions twice to check whether the question asks for the discount or the final price.',
      daysAgoIso(11), '', daysAgoIso(14),
    ],
    [
      a7_2, sid.SC705, 22, 0, 'Exceeding',
      'Strong quiz performance, Lucas.',
      'Confident ratio and percentage reasoning.',
      'Check rounding on recurring decimals.',
      daysAgoIso(12), '', daysAgoIso(14),
    ],
    [
      a7_2, sid.SC706, 18.5, 0, 'On Track',
      'Well done, Jack — a really steady performance on fractions and percentages.',
      'Neat step-by-step working on Section A.',
      'Practise multi-step percentage change problems from Ex 2F.',
      null, '', daysAgoIso(14),
    ],

    // Year 7 — Topic Test 2 (out of 50) — recent, unread for SC701 so demo shows "1 unread" badge!
    [
      a7_3, sid.SC701, 45, 0, 'Exceeding',
      'Outstanding improvement across Term 1, Liam! Your algebraic working on the two-step equations and worded perimeter problem was exemplary.',
      'Clear algebraic communication, accurate substitution, and confident problem solving in Section C.',
      'Double-check negative signs when expanding expressions like -2(x - 5).',
      null, '', daysAgoIso(2),
    ],
    [
      a7_3, sid.SC702, 47.5, 0, 'Exceeding',
      'Superb result, Oliver. You approached the extension problem creatively and verified your final answer.',
      'Strong accuracy with algebraic manipulation, substitution, and balancing equations.',
      'Include a brief concluding sentence with units for worded modelling questions.',
      daysAgoIso(1), '', daysAgoIso(2),
    ],
    [
      a7_3, sid.SC703, 39, 0, 'On Track',
      'Steady and reliable work, Noah. You solved all standard linear equations accurately.',
      'Good collection of like terms and neat vertical equals signs.',
      'Practise expanding brackets with a negative coefficient in front.',
      null, '', daysAgoIso(2),
    ],
    [
      a7_3, sid.SC704, 34.5, 0, 'On Track',
      'Another upward step, Ethan — really proud of how your algebra confidence has grown this month.',
      'Clean substitution and strong attempt at every question.',
      'When solving equations with fractions, multiply both sides by the denominator first.',
      null, '', daysAgoIso(2),
    ],
    [
      a7_3, sid.SC705, 43, 0, 'Exceeding',
      'Very strong result, Lucas. Clean algebra and accurate verification.',
      'Strong accuracy on expanding and simplifying multi-term expressions.',
      'Check arithmetic on Q11b — your method was completely right.',
      daysAgoIso(1), '', daysAgoIso(2),
    ],
    [
      a7_3, sid.SC706, 36, 0, 'On Track',
      'Good work, Jack. Solid grasp of substitution and one-step/two-step equations.',
      'Consistent effort and tidy mathematical presentation.',
      'Define your pronumeral clearly before writing an equation for worded problems.',
      null, '', daysAgoIso(2),
    ],

    // Year 7 — Draft assessment (partially marked, hidden from students)
    [
      a7_draft, sid.SC701, 27, 0, 'Exceeding',
      'Thoughtful table of values and accurate linear rule.',
      'Clear graph labelling.',
      '',
      null, '', daysAgoIso(1),
    ],
    [
      a7_draft, sid.SC702, 28.5, 0, 'Exceeding',
      'Insightful comparison of the two pricing plans.',
      'Strong justification.',
      '',
      null, '', daysAgoIso(1),
    ],

    // Year 8 — Topic Test 1 (out of 45)
    [
      a8_1, sid.SC801, 41, 0, 'Exceeding',
      'Excellent mastery of Pythagoras and composite shapes, William.',
      'Clear diagrams with labelled hypotenuse and exact surd forms before rounding.',
      'Check unit conversions between cm² and m² on Q9.',
      daysAgoIso(6), '', daysAgoIso(8),
    ],
    [
      a8_1, sid.SC802, 36, 0, 'On Track',
      'Very capable performance, Henry. Great setting out on the 3D right-triangle problem.',
      'Consistent formula statements before substituting values.',
      'Remember to subtract when solving for a shorter side rather than the hypotenuse.',
      daysAgoIso(5), '', daysAgoIso(8),
    ],
    [
      a8_1, sid.SC803, 31.5, 0, 'On Track',
      'Good effort, James. You applied the theorem well on standard triangles.',
      'Accurate calculator use and clear rounding to 2 decimal places.',
      'Break composite shapes into labelled rectangles and triangles before calculating area.',
      null, '', daysAgoIso(8),
    ],
    [
      a8_1, sid.SC804, 38.5, 0, 'Exceeding',
      'Strong accuracy throughout, Alexander.',
      'Great reasoning on the converse of Pythagoras question.',
      'Include units on every final area and volume answer.',
      daysAgoIso(7), '', daysAgoIso(8),
    ],
    [
      a8_1, sid.SC805, 27, 0, 'Developing',
      'Good effort on Section A, Daniel. Let us review composite area strategies together in class.',
      'Accurate identification of the hypotenuse on right-angled triangles.',
      'Write out a² + b² = c² first so it is clear which side is unknown.',
      null, '', daysAgoIso(8),
    ],

    // Year 9 — Mid-Term Exam (out of 60)
    [
      a9_1, sid.SC901, 55, 0, 'Exceeding',
      'Exceptional mid-term paper, Lachlan. Fluent transitions between algebraic and graphical representations.',
      'Flawless gradient-intercept sketches and factorising monic quadratics.',
      'Check domain restrictions on the final modelling question.',
      daysAgoIso(3), 'Thanks! I will double-check practical domains on future modelling tasks.', daysAgoIso(4),
    ],
    [
      a9_1, sid.SC902, 46, 0, 'On Track',
      'Solid mid-term exam, Thomas. Your linear graphing section was especially strong.',
      'Clear x- and y-intercept calculations and accurate parallel line equations.',
      'Practise factorising quadratics when the constant term is negative.',
      null, '', daysAgoIso(4),
    ],
    [
      a9_1, sid.SC903, 52, 0, 'Exceeding',
      'Very impressive work, Samuel. Strong precision across both non-CAS and CAS questions.',
      'Well-structured algebraic working and confident solving via Null Factor Law.',
      'Always state both solutions clearly when solving quadratic equations.',
      daysAgoIso(2), '', daysAgoIso(4),
    ],
    [
      a9_1, sid.SC904, 41, 0, 'On Track',
      'Good steady exam performance, Benjamin. Keep building speed on factorising.',
      'Accurate midpoint, distance, and gradient calculations.',
      'Check your factor pairs by expanding back mentally before moving on.',
      null, '', daysAgoIso(4),
    ],
  ];

  await db.batch(
    entries.map((e) =>
      db
        .prepare(entrySql)
        .bind(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9], e[10])
    )
  );

  // 6. Seed a sample General Progress Note for SC701
  await db
    .prepare(
      `INSERT INTO general_notes (student_id, term, title, body, published, student_read_at, student_reflection, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`
    )
    .bind(
      sid.SC701,
      'Term 1, 2026',
      'Mid-Term Progress Check-in',
      'Liam, your focus in lessons and willingness to explain your working at the whiteboard have stood out this term. Keep using your summary book before topic tests — you are tracking really well heading into Term 2.',
      daysAgoIso(10),
      'Thank you! Having examples in my summary book helped a lot for Algebra.',
      daysAgoIso(11),
      daysAgoIso(11)
    )
    .run();

  seededInIsolate = true;
}
