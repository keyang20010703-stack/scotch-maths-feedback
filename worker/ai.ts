import { GoogleGenAI } from '@google/genai';
import type { AiProvider, AiStatus, Env } from './types';
import { getSetting } from './seed';

export const ALLOWED_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
] as const;

export type GeminiModelId = (typeof ALLOWED_GEMINI_MODELS)[number];
export const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-helium';

export const CLOUDFLARE_PRIMARY_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const CLOUDFLARE_FALLBACK_MODEL = '@cf/meta/llama-3.1-8b-instruct';

export const LEGACY_DEFAULT_REPORT_TEMPLATE = `Structure the report cleanly in Australian English (third person for formal reports):
1. Opening statement summarizing overall progress and achievement across summative assessments.
2. Specific mathematical strengths referencing concrete topics/skills demonstrated well.
3. Constructive focus areas (Zone of Proximal Development) and practical next steps for upcoming topics.
4. Brief note on classroom effort, homework consistency, and participation.`;

export const DEFAULT_REPORT_TEMPLATE = `SCOTCH COLLEGE SEMESTER REPORTING STYLE GUIDE:
1. Format & SIS Limit:
   - Formal document addressed to parents, written in spell-checked Australian English.
   - Subject report comment MUST be ONE single continuous paragraph with NO paragraph breaks.
   - Leave strictly ONE space after all full stops and commas.
   - Keep the subject comment strictly within the 600-character SIS limit (aim for ~480–580 characters when Standard/SIS length is selected).
   - Refer to the boy by his preferred first name only (no nicknames).
2. Body — Diagnostic & Prescriptive:
   - Comment on the quality of the boy's work (presentation, preparation, relevance, depth of treatment) and individual application rather than repeating rubric or syllabus wording.
   - Where evidenced by teacher input, address learning strategies, learning behaviours, and habits of thinking: Initiative, Self-discipline, Receptiveness to Suggestions, Use of Drafting, Ability to Think Flexibly, Transference of Knowledge, Striving for Accuracy, Active Listening, Oral Communication, Teamwork, Managing Equipment, and Punctuality and Time Management.
   - Provide specific, practical recommendations for how the boy can improve.
3. Tone, Precision & Protocols:
   - Write in complete, formal sentences with appropriate punctuation. NEVER use casual exclamations such as "Well done, Gary!" or "Great work, Wayne!".
   - Be definite: avoid hedging words such as "appears" or "seems"; use "indicates" instead.
   - Where a boy has not made sufficient effort, state this clearly in terms of observable behaviours/actions — NEVER comment on his character (e.g., never write "He is lazy").
   - Frame areas for growth constructively and positively (e.g., replace "does not listen in class" with "[Student]'s level of achievement would improve with greater attentiveness in the classroom.").
   - NEVER imply that academic performance suffered as a direct consequence of involvement in school activities (sport, drama, music, etc.).
4. Use of Capitals:
   - Capitalise: Year 7 / Year 8 / Year 9, Middle School, Semester Two, Term 3 / Term Three (lowercase: the second semester, the third trimester), Mathematics, English, specific named assessments/sections (e.g., Common Test, Section A of the recent Examination), and specific Mathematics topic sections (e.g., Probability, Equations, Linear Relations).
   - Keep generic references lowercase (e.g., his examination grade, his examination result, general sport names unless naming a specific team).
5. Grades Protocol (if absence or non-submission is noted):
   - Do not assign or speculate on NA or UG grades in the comment; NA applies only to legitimate absence across an entire unit/assessment form after Head of House / Director of Year 7 and 8 consultation, and UG is theoretically not used in Years 7–8 (requires Director of Academic Care consultation and prior parent awareness).`;

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function normalizeModel(model: string | null | undefined): GeminiModelId {
  if (model && (ALLOWED_GEMINI_MODELS as readonly string[]).includes(model)) {
    return model as GeminiModelId;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function normalizeProvider(provider: string | null | undefined): AiProvider {
  return provider === 'gemini' ? 'gemini' : 'cloudflare';
}

export async function resolveAiConfig(env: Env): Promise<{
  provider: AiProvider;
  cloudflareAvailable: boolean;
  geminiKey: string | null;
  geminiSource: 'settings' | 'secret' | 'none';
  geminiModel: GeminiModelId;
}> {
  const [savedProvider, savedKey, savedModel] = await Promise.all([
    getSetting(env.DB, 'ai_provider', 'cloudflare'),
    getSetting(env.DB, 'gemini_api_key', ''),
    getSetting(env.DB, 'gemini_model', DEFAULT_GEMINI_MODEL),
  ]);

  const geminiModel = normalizeModel(savedModel);
  let geminiKey: string | null = null;
  let geminiSource: 'settings' | 'secret' | 'none' = 'none';
  if (savedKey.trim()) {
    geminiKey = savedKey.trim();
    geminiSource = 'settings';
  } else if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim()) {
    geminiKey = env.GEMINI_API_KEY.trim();
    geminiSource = 'secret';
  }

  const provider = normalizeProvider(savedProvider);
  const cloudflareAvailable = Boolean(env.AI);

  return {
    provider,
    cloudflareAvailable,
    geminiKey,
    geminiSource,
    geminiModel,
  };
}

export async function getAiStatus(env: Env): Promise<AiStatus> {
  const cfg = await resolveAiConfig(env);
  const activeReady =
    cfg.provider === 'gemini' ? Boolean(cfg.geminiKey) : cfg.cloudflareAvailable;
  const activeLabel =
    cfg.provider === 'gemini'
      ? `Gemini (${cfg.geminiModel})`
      : 'Built-in Free AI (Llama 3.3 70B)';

  return {
    provider: cfg.provider,
    cloudflareAvailable: cfg.cloudflareAvailable,
    cloudflareModel: CLOUDFLARE_PRIMARY_MODEL,
    geminiConfigured: Boolean(cfg.geminiKey),
    geminiSource: cfg.geminiSource,
    geminiKeyPreview: cfg.geminiKey ? maskApiKey(cfg.geminiKey) : null,
    geminiModel: cfg.geminiModel,
    activeReady,
    activeLabel,
  };
}

function formatAiError(err: unknown, provider: AiProvider): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (provider === 'gemini') {
    if (/API_KEY_INVALID|API key not valid|401|UNAUTHENTICATED/i.test(raw)) {
      return 'Gemini API key appears invalid. Please verify your key in Settings.';
    }
    if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
      return 'Gemini API quota reached. You can switch to Built-in Free AI in Settings or copy the prompt to Gemini Web.';
    }
    if (/403|PERMISSION_DENIED/i.test(raw)) {
      return 'Your Gemini API key does not have access to this model. Try switching to Gemini Helium or Built-in Free AI.';
    }
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}...` : raw;
}

function extractJsonObject<T>(text: string | null | undefined): T {
  const cleaned = (text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('AI returned an empty response. Please try again.');
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured JSON from AI response. Please try again.');
  }
}

async function runCloudflareText(
  ai: Ai,
  systemInstruction: string,
  prompt: string,
  maxTokens = 1100
): Promise<{ text: string; model: string }> {
  const messages = [
    { role: 'system', content: systemInstruction },
    { role: 'user', content: prompt },
  ];

  const extractText = (res: unknown): string => {
    if (typeof res === 'string') return res;
    if (res && typeof res === 'object') {
      const r = res as Record<string, unknown>;
      if (typeof r.response === 'string') return r.response;
      if (r.response && typeof r.response === 'object') return JSON.stringify(r.response);
      if (Array.isArray(r.choices)) {
        const first = r.choices[0] as { message?: { content?: string } } | undefined;
        if (first?.message?.content) return first.message.content;
      }
    }
    return '';
  };

  try {
    const res = await (ai.run as (model: string, input: Record<string, unknown>) => Promise<unknown>)(
      CLOUDFLARE_PRIMARY_MODEL,
      { messages, max_tokens: maxTokens }
    );
    const text = extractText(res);
    if (text.trim()) return { text, model: 'Llama 3.3 70B (Cloudflare Free AI)' };
  } catch {
    // Fallback to faster 8B model if primary is busy
  }

  const fallbackRes = await (
    ai.run as (model: string, input: Record<string, unknown>) => Promise<unknown>
  )(CLOUDFLARE_FALLBACK_MODEL, { messages, max_tokens: maxTokens });
  return {
    text: extractText(fallbackRes),
    model: 'Llama 3.1 8B (Cloudflare Free AI)',
  };
}

export async function testAiConnection(
  env: Env,
  opts?: { provider?: AiProvider; apiKey?: string; model?: string }
): Promise<{ provider: AiProvider; model: string; reply: string }> {
  const cfg = await resolveAiConfig(env);
  const provider = opts?.provider ? normalizeProvider(opts.provider) : cfg.provider;

  if (provider === 'cloudflare') {
    if (!env.AI) {
      throw new Error('Cloudflare Workers AI binding is not available in this environment.');
    }
    try {
      const res = await runCloudflareText(
        env.AI,
        'You are a concise test assistant.',
        'Reply with exactly one word: Ready',
        24
      );
      return {
        provider: 'cloudflare',
        model: res.model,
        reply: res.text.trim() || 'Ready',
      };
    } catch (err) {
      throw new Error(formatAiError(err, 'cloudflare'));
    }
  }

  const apiKey = opts?.apiKey?.trim() || cfg.geminiKey;
  const model = normalizeModel(opts?.model || cfg.geminiModel);
  if (!apiKey) {
    throw new Error('No Gemini API key configured yet.');
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model,
      input: 'Reply with exactly: Ready',
      store: false,
      generation_config: { max_output_tokens: 32 },
    });
    return {
      provider: 'gemini',
      model,
      reply: (interaction.output_text || 'Ready').trim(),
    };
  } catch (err) {
    throw new Error(formatAiError(err, 'gemini'));
  }
}

export interface StudentReportContext {
  schoolName: string;
  studentName: string;
  className: string;
  yearLevel: string;
  term: string;
  pronouns: string;
  tone: 'formal' | 'encouraging' | 'concise';
  length: 'short' | 'standard' | 'detailed';
  effortRating: string;
  homeworkRating: string;
  participationRating: string;
  teacherNotes: string;
  reportTemplate: string;
  summativeAvgPct: number | null;
  formativeAvgPct: number | null;
  meanZScore: number | null;
  cohortStanding: string;
  assessments: Array<{
    title: string;
    assessmentType: 'summative' | 'formative';
    category: string;
    date: string;
    topicFocus: string;
    score: number | null;
    maxScore: number;
    percentage: number | null;
    absent: boolean;
    band: string;
    zScore: number | null;
    masteryLevel: string;
    comment: string;
    strengths: string;
    nextSteps: string;
  }>;
  skillProfile: {
    strongSkills: Array<{ skill: string; pct: number }>;
    zpdSkills: Array<{ skill: string; pct: number }>;
    gapSkills: Array<{ skill: string; pct: number }>;
  };
  generalNotes: Array<{
    title: string;
    body: string;
    date: string;
  }>;
}

export interface GeneratedReportResult {
  title: string;
  summary: string;
  strengths: string;
  growth_areas: string;
  recommendations: string;
  model: string;
}

export function sanitizeSubjectComment(raw: string): string {
  return String(raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/([.,;:])([^\s"')\d])/g, '$1 $2')
    .trim();
}

export function buildReportPrompts(ctx: StudentReportContext): {
  systemInstruction: string;
  userPrompt: string;
  webPrompt: string;
} {
  const lengthGuide =
    ctx.length === 'short'
      ? 'Concise single-paragraph SIS subject comment: strictly 350–460 characters (never exceed 500 characters).'
      : ctx.length === 'detailed'
      ? 'Extended single-paragraph comment (for detailed/tutor reference): 650–900 characters (~110–150 words).'
      : 'Standard Scotch College SIS subject comment: ONE single continuous paragraph, strictly 460–585 characters (MUST NOT exceed the 600-character SIS limit, including spaces and punctuation).';

  const toneGuide =
    ctx.tone === 'encouraging'
      ? 'Warm, constructive, and encouraging while remaining formal, parent-addressed, and compliant with Scotch College reporting protocols (no casual exclamations like "Well done!").'
      : ctx.tone === 'concise'
      ? 'Crisp, definite, and matter-of-fact formal school reporting prose with zero filler.'
      : 'Formal Scotch College secondary school report addressed to parents (diagnostic, prescriptive, definite, balanced, and evidence-based).';

  const pronounInstruction =
    ctx.pronouns === 'he/him'
      ? 'Use he/him/his pronouns alongside the boy\'s preferred first name.'
      : ctx.pronouns === 'she/her'
      ? 'Use she/her/hers pronouns alongside the student\'s preferred first name.'
      : ctx.pronouns === 'they/them'
      ? 'Use they/them/their pronouns alongside the student\'s preferred first name.'
      : 'Use the student\'s preferred first name (represented by [Student] in masked input) without assuming pronouns; if gendered pronouns are not specified, keep phrasing natural using [Student].';

  const customTrimmed = ctx.reportTemplate.trim();
  const formatGuide =
    !customTrimmed || customTrimmed === LEGACY_DEFAULT_REPORT_TEMPLATE.trim()
      ? DEFAULT_REPORT_TEMPLATE
      : customTrimmed;

  const systemInstruction = [
    `You are an experienced secondary Mathematics teacher at ${ctx.schoolName} writing an official formal subject report addressed to parents.`,
    'Always write in spell-checked Australian English (e.g., practise [verb], behaviour, organisation, factorise, recognise, analyse, programme).',
    pronounInstruction,
    `Tone: ${toneGuide}`,
    `Length & Character Limit: ${lengthGuide}`,
    'Mandatory Scotch College Style Protocols:',
    '- Output the Report Narrative ("summary") as ONE single continuous paragraph with NO line breaks or paragraph breaks.',
    '- Leave strictly ONE space after every full stop and comma.',
    '- Write in complete, formal sentences. NEVER use casual exclamations such as "Well done, [Student]!" or "Great work, [Student]!".',
    '- Be definite: NEVER use hedging words like "appears" or "seems"; use "indicates" or definite verbs instead.',
    '- Replace negative comments with positive, constructive suggestions (e.g., instead of "[Student] does not listen in class", write "[Student]\'s level of achievement would improve with greater attentiveness in the classroom.").',
    '- Comment on observable behaviours/actions and effort when needed, NEVER on character (e.g., never "lazy").',
    '- NEVER imply performance suffered due to involvement in sport, drama, music, or other school activities.',
    '- Follow Scotch capitalisation rules: capitalise Year 7/8/9, Middle School, Semester Two, Term 3/Term Three, Mathematics, specific named tests/sections (e.g., Common Test, Section A of the recent Examination), and specific Mathematics topic sections (e.g., Probability, Equations, Linear Relations); keep generic terms (his examination grade, his examination result, the second semester) lowercase.',
    '- Do NOT repeat information already shown on rubrics or syllabus sheets; focus on the individual boy\'s application, quality of work, learning strategies/habits of thinking, and specific recommendations.',
    '- Ground every observation strictly in the provided data. Never invent exams, topics, or scores not present in the input.',
    '- Do NOT mention raw statistical labels like "Z-score", "Top 15%", or "Bottom 15%" verbatim in parent-facing prose; translate standing naturally into professional academic phrasing.',
    '- Avoid generic AI clichés (never use "delve", "testament", "tapestry", "commendable journey", or "holistic").',
    '',
    'Report Format & School Style Guide:',
    formatGuide,
  ].join('\n');

  const summativeList = ctx.assessments.filter((a) => a.assessmentType === 'summative');
  const formativeList = ctx.assessments.filter((a) => a.assessmentType === 'formative');

  const formatAssessmentBlock = (list: typeof ctx.assessments) =>
    list.length === 0
      ? 'None recorded yet.'
      : list
          .map((a, idx) => {
            const scoreText = a.absent
              ? 'Absent'
              : a.score !== null
              ? `${a.score}/${a.maxScore} (${a.percentage}%)`
              : 'Not scored';
            const statsBits = [
              a.band ? `Cohort standing: ${a.band}` : '',
              a.zScore !== null ? `Z-score: ${a.zScore >= 0 ? `+${a.zScore}` : a.zScore}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            return [
              `${idx + 1}. ${a.title} [${a.category}, ${a.date}] — ${scoreText}${statsBits ? ` (${statsBits})` : ''}`,
              a.topicFocus ? `   Topic: ${a.topicFocus}` : '',
              a.masteryLevel ? `   Progress: ${a.masteryLevel}` : '',
              a.comment ? `   Teacher note: ${a.comment}` : '',
              a.strengths ? `   Strengths: ${a.strengths}` : '',
              a.nextSteps ? `   Next steps: ${a.nextSteps}` : '',
            ]
              .filter(Boolean)
              .join('\n');
          })
          .join('\n');

  const skillLines: string[] = [];
  if (ctx.skillProfile.strongSkills.length > 0) {
    skillLines.push(
      `- Strong / Mastered skills (≥80%): ${ctx.skillProfile.strongSkills
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(', ')}`
    );
  }
  if (ctx.skillProfile.zpdSkills.length > 0) {
    skillLines.push(
      `- Zone of Proximal Development / Developing skills (50–79%): ${ctx.skillProfile.zpdSkills
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(', ')}`
    );
  }
  if (ctx.skillProfile.gapSkills.length > 0) {
    skillLines.push(
      `- Skills needing consolidation (<50%): ${ctx.skillProfile.gapSkills
        .map((s) => `${s.skill} (${s.pct}%)`)
        .join(', ')}`
    );
  }

  const notesLines =
    ctx.generalNotes.length === 0
      ? 'None'
      : ctx.generalNotes.map((n) => `- ${n.title} (${n.date}): ${n.body}`).join('\n');

  const dataBlock = [
    `Student: ${ctx.studentName}`,
    `Class: ${ctx.className} (${ctx.yearLevel})`,
    `Reporting Period: ${ctx.term}`,
    `Summative Average (counts toward grade): ${ctx.summativeAvgPct !== null ? `${ctx.summativeAvgPct}%` : 'No summative scores yet'}`,
    `Formative Average (practice / diagnostic): ${ctx.formativeAvgPct !== null ? `${ctx.formativeAvgPct}%` : 'No formative scores yet'}`,
    `Cohort Context (internal reference only): ${ctx.cohortStanding || 'N/A'}${ctx.meanZScore !== null ? `, Mean Z-score: ${ctx.meanZScore >= 0 ? `+${ctx.meanZScore}` : ctx.meanZScore}` : ''}`,
    '',
    'Classroom Habits:',
    `- Effort: ${ctx.effortRating || 'Not specified'}`,
    `- Homework: ${ctx.homeworkRating || 'Not specified'}`,
    `- Participation: ${ctx.participationRating || 'Not specified'}`,
    ctx.teacherNotes ? `- Extra teacher observations: ${ctx.teacherNotes}` : '',
    '',
    'Summative Assessments:',
    formatAssessmentBlock(summativeList),
    '',
    'Formative Assessments:',
    formatAssessmentBlock(formativeList),
    skillLines.length > 0 ? '\nSkill-Level Breakdown (from Question Logging):\n' + skillLines.join('\n') : '',
    ctx.generalNotes.length > 0 ? '\nGeneral Teacher Notes:\n' + notesLines : '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const userPrompt = [
    dataBlock,
    '',
    'Return ONLY a valid JSON object (no markdown fences) with these exact string keys:',
    '- "title": clean report heading (e.g. "Semester One, 2026 Mathematics Progress Report")',
    '- "summary": ONE single continuous paragraph (NO line breaks!) strictly obeying the Scotch College Style Guide, capitalisation rules, one space after punctuation, and character limit target',
    '- "strengths": 2–3 concise teacher-reference bullet lines (separated by newlines, each starting with "• ")',
    '- "growth_areas": 1–2 concise teacher-reference bullet lines (each starting with "• ") focusing on ZPD / consolidation areas',
    '- "recommendations": 1–2 specific, prescriptive next-step bullets (each starting with "• ")',
  ].join('\n');

  const webPrompt = [
    systemInstruction,
    '',
    '--- STUDENT DATA (MASKED FOR PRIVACY — KEEP [Student] FOR PREFERRED FIRST NAME) ---',
    dataBlock,
    '',
    '--- OUTPUT FORMAT ---',
    'Please write:',
    '1) SIS Subject Report Comment — ONE single continuous paragraph (NO paragraph breaks, strictly ≤ 600 characters when Standard/SIS length is requested, one space after full stops and commas, definite Australian English, ready to paste into SIS once [Student] is replaced with the boy\'s preferred first name)',
    '2) Key Strengths (2–3 concise teacher-reference bullets)',
    '3) Areas for Growth / ZPD (1–2 concise bullets)',
    '4) Specific Recommendations (1–2 actionable bullets)',
    '',
    'Before finishing, double-check: no "appears"/"seems", no "Well done!"/"Great work!", no character judgements, no negative phrasing where a positive suggestion fits, correct Scotch capitals, single paragraph, and character count.',
  ].join('\n');

  return { systemInstruction, userPrompt, webPrompt };
}

export async function generateStudentReport(
  env: Env,
  ctx: StudentReportContext,
  overrideProvider?: AiProvider
): Promise<GeneratedReportResult> {
  const cfg = await resolveAiConfig(env);
  const provider = overrideProvider ? normalizeProvider(overrideProvider) : cfg.provider;
  const { systemInstruction, userPrompt } = buildReportPrompts(ctx);

  if (provider === 'cloudflare') {
    if (!env.AI) {
      throw new Error(
        'Built-in Cloudflare AI is unavailable in this environment. Switch to Gemini API in Settings or use Copy Prompt for Gemini Web.'
      );
    }
    try {
      const res = await runCloudflareText(
        env.AI,
        `${systemInstruction}\nAlways output valid raw JSON only.`,
        userPrompt,
        1200
      );
      const parsed = extractJsonObject<{
        title?: string;
        summary?: string;
        strengths?: string;
        growth_areas?: string;
        recommendations?: string;
      }>(res.text);

      return {
        title: (parsed.title || `${ctx.term} Mathematics Progress Report`).trim(),
        summary: sanitizeSubjectComment(parsed.summary || ''),
        strengths: (parsed.strengths || '').trim(),
        growth_areas: (parsed.growth_areas || '').trim(),
        recommendations: (parsed.recommendations || '').trim(),
        model: res.model,
      };
    } catch (err) {
      throw new Error(formatAiError(err, 'cloudflare'));
    }
  }

  if (!cfg.geminiKey) {
    throw new Error(
      'Gemini API key is not configured. Add your key in Settings or switch to Built-in Free AI.'
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey: cfg.geminiKey });
    const interaction = await ai.interactions.create({
      model: cfg.geminiModel,
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            strengths: { type: 'string' },
            growth_areas: { type: 'string' },
            recommendations: { type: 'string' },
          },
          required: ['title', 'summary', 'strengths', 'growth_areas', 'recommendations'],
        },
      },
    });

    const parsed = extractJsonObject<{
      title?: string;
      summary?: string;
      strengths?: string;
      growth_areas?: string;
      recommendations?: string;
    }>(interaction.output_text);

    return {
      title: (parsed.title || `${ctx.term} Mathematics Progress Report`).trim(),
      summary: sanitizeSubjectComment(parsed.summary || ''),
      strengths: (parsed.strengths || '').trim(),
      growth_areas: (parsed.growth_areas || '').trim(),
      recommendations: (parsed.recommendations || '').trim(),
      model: cfg.geminiModel,
    };
  } catch (err) {
    throw new Error(formatAiError(err, 'gemini'));
  }
}

export interface EntryFeedbackContext {
  schoolName: string;
  studentName: string;
  className: string;
  assessmentTitle: string;
  assessmentType: string;
  category: string;
  topicFocus: string;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  absent: boolean;
  masteryLevel: string;
  teacherHint: string;
  weakQuestions: string[];
  strongQuestions: string[];
}

export async function draftEntryFeedback(
  env: Env,
  ctx: EntryFeedbackContext
): Promise<{ comment: string; strengths: string; next_steps: string; model: string }> {
  const cfg = await resolveAiConfig(env);

  const systemInstruction = [
    `You are a secondary Mathematics teacher at ${ctx.schoolName} writing concise, constructive assessment feedback notes for ${ctx.studentName}.`,
    'Use Australian English spelling (practise, factorise, behaviour, organisation, maths).',
    'Keep each field crisp, natural, and grounded strictly in the provided score, skills, and teacher cues.',
    'Return ONLY valid JSON with keys: comment, strengths, next_steps.',
  ].join('\n');

  const prompt = [
    `Student: ${ctx.studentName} (${ctx.className})`,
    `Assessment: ${ctx.assessmentTitle} (${ctx.assessmentType} · ${ctx.category})`,
    ctx.topicFocus ? `Topic Focus: ${ctx.topicFocus}` : '',
    `Result: ${
      ctx.absent
        ? 'Absent'
        : ctx.score !== null
        ? `${ctx.score}/${ctx.maxScore} (${ctx.percentage}%)`
        : 'Not scored yet'
    }`,
    ctx.masteryLevel ? `Progress Indicator: ${ctx.masteryLevel}` : '',
    ctx.strongQuestions.length > 0 ? `Strong questions/skills: ${ctx.strongQuestions.join(', ')}` : '',
    ctx.weakQuestions.length > 0 ? `Questions/skills below 50%: ${ctx.weakQuestions.join(', ')}` : '',
    ctx.teacherHint ? `Teacher's quick cue: ${ctx.teacherHint}` : '',
    '',
    'Return JSON with:',
    '- comment: 1–2 concise sentences',
    '- strengths: 1 concise sentence on what went well',
    '- next_steps: 1 specific practical focus for next time',
  ]
    .filter(Boolean)
    .join('\n');

  if (cfg.provider === 'cloudflare') {
    if (!env.AI) {
      throw new Error('Built-in Cloudflare AI is unavailable. Switch to Gemini API in Settings.');
    }
    try {
      const res = await runCloudflareText(env.AI, systemInstruction, prompt, 450);
      const parsed = extractJsonObject<{
        comment?: string;
        strengths?: string;
        next_steps?: string;
      }>(res.text);
      return {
        comment: (parsed.comment || '').trim(),
        strengths: (parsed.strengths || '').trim(),
        next_steps: (parsed.next_steps || '').trim(),
        model: res.model,
      };
    } catch (err) {
      throw new Error(formatAiError(err, 'cloudflare'));
    }
  }

  if (!cfg.geminiKey) {
    throw new Error('Gemini API key is not configured. Add your key in Settings or use Built-in Free AI.');
  }

  try {
    const ai = new GoogleGenAI({ apiKey: cfg.geminiKey });
    const interaction = await ai.interactions.create({
      model: cfg.geminiModel,
      system_instruction: systemInstruction,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            comment: { type: 'string' },
            strengths: { type: 'string' },
            next_steps: { type: 'string' },
          },
          required: ['comment', 'strengths', 'next_steps'],
        },
      },
    });

    const parsed = extractJsonObject<{
      comment?: string;
      strengths?: string;
      next_steps?: string;
    }>(interaction.output_text);

    return {
      comment: (parsed.comment || '').trim(),
      strengths: (parsed.strengths || '').trim(),
      next_steps: (parsed.next_steps || '').trim(),
      model: cfg.geminiModel,
    };
  } catch (err) {
    throw new Error(formatAiError(err, 'gemini'));
  }
}
