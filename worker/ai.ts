import { GoogleGenAI } from '@google/genai';
import type { AiStatus, Env } from './types';
import { getSetting } from './seed';

export const ALLOWED_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
] as const;

export type GeminiModelId = (typeof ALLOWED_GEMINI_MODELS)[number];
export const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-helium';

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

export async function resolveGeminiConfig(
  env: Env
): Promise<{ apiKey: string | null; source: 'settings' | 'secret' | 'none'; model: GeminiModelId }> {
  const [savedKey, savedModel] = await Promise.all([
    getSetting(env.DB, 'gemini_api_key', ''),
    getSetting(env.DB, 'gemini_model', DEFAULT_GEMINI_MODEL),
  ]);

  const model = normalizeModel(savedModel);
  if (savedKey.trim()) {
    return { apiKey: savedKey.trim(), source: 'settings', model };
  }
  if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim()) {
    return { apiKey: env.GEMINI_API_KEY.trim(), source: 'secret', model };
  }
  return { apiKey: null, source: 'none', model };
}

export async function getAiStatus(env: Env): Promise<AiStatus> {
  const cfg = await resolveGeminiConfig(env);
  return {
    configured: Boolean(cfg.apiKey),
    source: cfg.source,
    keyPreview: cfg.apiKey ? maskApiKey(cfg.apiKey) : null,
    model: cfg.model,
  };
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|401|UNAUTHENTICATED/i.test(raw)) {
    return 'Gemini API key appears invalid. Please verify your key in Settings.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return 'Gemini API quota limit reached. Please check your Google AI Studio quota or try a lighter model (e.g. Gemini 3.5 Flash-Lite).';
  }
  if (/403|PERMISSION_DENIED/i.test(raw)) {
    return 'Your Gemini API key does not have permission for this model. Try switching to Gemini Helium in Settings.';
  }
  if (/404|NOT_FOUND/i.test(raw)) {
    return 'Selected Gemini model was not found for your account. Try switching to Gemini Helium in Settings.';
  }
  return raw.length > 220 ? `${raw.slice(0, 220)}...` : raw;
}

function extractJsonObject<T>(text: string | null | undefined): T {
  const cleaned = (text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured response from Gemini.');
  }
}

export async function testGeminiConnection(
  env: Env,
  overrideApiKey?: string,
  overrideModel?: string
): Promise<{ model: GeminiModelId; reply: string }> {
  const cfg = await resolveGeminiConfig(env);
  const apiKey = overrideApiKey?.trim() || cfg.apiKey;
  const model = normalizeModel(overrideModel || cfg.model);

  if (!apiKey) {
    throw new Error('No Gemini API key configured yet.');
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model,
      input: 'Reply with exactly: Ready',
      store: false,
      generation_config: {
        max_output_tokens: 32,
      },
    });
    return {
      model,
      reply: (interaction.output_text || 'Ready').trim(),
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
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
  averagePct: number | null;
  assessments: Array<{
    title: string;
    category: string;
    date: string;
    topicFocus: string;
    score: number | null;
    maxScore: number;
    percentage: number | null;
    absent: boolean;
    masteryLevel: string;
    comment: string;
    strengths: string;
    nextSteps: string;
    studentReflection: string;
  }>;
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
  model: GeminiModelId;
}

export async function generateStudentReportWithGemini(
  env: Env,
  ctx: StudentReportContext
): Promise<GeneratedReportResult> {
  const cfg = await resolveGeminiConfig(env);
  if (!cfg.apiKey) {
    throw new Error('Gemini API key is not configured. Open Settings to add your Gemini API key.');
  }

  const wordGuide =
    ctx.length === 'short'
      ? '90–120 words'
      : ctx.length === 'detailed'
      ? '200–250 words'
      : '140–180 words';

  const toneGuide =
    ctx.tone === 'encouraging'
      ? 'Warm, supportive, and motivating while remaining clear and honest. Suitable for sharing directly with the student and their family.'
      : ctx.tone === 'concise'
      ? 'Crisp, direct, and matter-of-fact with zero fluff. Focus strictly on key mathematical evidence and actionable priorities.'
      : 'Formal Australian secondary school report style (third person, balanced, professional, constructive — ready for a Scotch College term/semester report).';

  const pronounInstruction =
    ctx.pronouns === 'he/him'
      ? 'Use he/him/his pronouns when referring to the student.'
      : ctx.pronouns === 'she/her'
      ? 'Use she/her/hers pronouns when referring to the student.'
      : ctx.pronouns === 'they/them'
      ? 'Use they/them/their pronouns when referring to the student.'
      : 'Refer to the student using their first name rather than assuming gendered pronouns.';

  const systemInstruction = [
    `You are an experienced secondary Mathematics teacher at ${ctx.schoolName} writing an authentic student progress report.`,
    'Always write in natural Australian English spelling (e.g., practise [verb], behaviour, organisation, factorise, recognise, analyse, maths).',
    pronounInstruction,
    `Tone: ${toneGuide}`,
    `Summary length target: ${wordGuide}.`,
    'Ground every observation strictly in the student data provided. Never invent exams, topics, or scores not present in the input.',
    'Write like a real, thoughtful teacher — clear, specific, and human. Avoid generic AI clichés (never use words like "delve", "testament", "tapestry", "commendable journey", or "holistic").',
    'Return valid JSON matching the requested schema.',
  ].join('\n');

  const assessmentLines =
    ctx.assessments.length === 0
      ? 'No formal assessments recorded yet for this period.'
      : ctx.assessments
          .map((a, idx) => {
            const scoreText = a.absent
              ? 'Absent'
              : a.score !== null
              ? `${a.score}/${a.maxScore} (${a.percentage}%)`
              : 'Not scored';
            const parts = [
              `${idx + 1}. ${a.title} [${a.category}, ${a.date}] — Score: ${scoreText}`,
              a.topicFocus ? `   Topic: ${a.topicFocus}` : '',
              a.masteryLevel ? `   Mastery: ${a.masteryLevel}` : '',
              a.comment ? `   Teacher comment: ${a.comment}` : '',
              a.strengths ? `   Strengths noted: ${a.strengths}` : '',
              a.nextSteps ? `   Next steps noted: ${a.nextSteps}` : '',
              a.studentReflection ? `   Student reflection: ${a.studentReflection}` : '',
            ].filter(Boolean);
            return parts.join('\n');
          })
          .join('\n\n');

  const notesLines =
    ctx.generalNotes.length === 0
      ? 'None'
      : ctx.generalNotes.map((n) => `- ${n.title} (${n.date}): ${n.body}`).join('\n');

  const prompt = [
    `Student: ${ctx.studentName}`,
    `Class: ${ctx.className} (${ctx.yearLevel})`,
    `Reporting Period: ${ctx.term}`,
    `Overall Graded Average: ${ctx.averagePct !== null ? `${ctx.averagePct}%` : 'No numeric scores yet'}`,
    '',
    'Classroom Habits & Ratings:',
    `- Effort: ${ctx.effortRating || 'Not specified'}`,
    `- Homework: ${ctx.homeworkRating || 'Not specified'}`,
    `- Class Participation: ${ctx.participationRating || 'Not specified'}`,
    ctx.teacherNotes ? `- Additional teacher observations: ${ctx.teacherNotes}` : '',
    '',
    'Assessment Record (chronological or recent):',
    assessmentLines,
    '',
    'General Progress Notes:',
    notesLines,
    '',
    'Generate a structured student mathematics report with:',
    '1. title: clean report heading (e.g. "Term 1, 2026 Mathematics Progress Report")',
    '2. summary: one or two cohesive paragraphs of polished report prose suitable for an Australian school report card',
    '3. strengths: 2–3 concise bullet lines (separated by newlines, each starting with "• ") highlighting specific mathematical strengths',
    '4. growth_areas: 1–2 concise bullet lines (each starting with "• ") identifying specific skills or habits to strengthen',
    '5. recommendations: 1–2 actionable next steps (each starting with "• ") for study habits or focus areas next term',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
    const interaction = await ai.interactions.create({
      model: cfg.model,
      system_instruction: systemInstruction,
      input: prompt,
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
      summary: (parsed.summary || '').trim(),
      strengths: (parsed.strengths || '').trim(),
      growth_areas: (parsed.growth_areas || '').trim(),
      recommendations: (parsed.recommendations || '').trim(),
      model: cfg.model,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface EntryFeedbackContext {
  schoolName: string;
  studentName: string;
  className: string;
  assessmentTitle: string;
  category: string;
  topicFocus: string;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  absent: boolean;
  masteryLevel: string;
  teacherHint: string;
  previousResults: Array<{
    title: string;
    percentage: number | null;
    date: string;
  }>;
}

export async function draftEntryFeedbackWithGemini(
  env: Env,
  ctx: EntryFeedbackContext
): Promise<{ comment: string; strengths: string; next_steps: string; model: GeminiModelId }> {
  const cfg = await resolveGeminiConfig(env);
  if (!cfg.apiKey) {
    throw new Error('Gemini API key is not configured. Open Settings to add your Gemini API key.');
  }

  const systemInstruction = [
    `You are a secondary Mathematics teacher at ${ctx.schoolName} writing concise, encouraging, direct-to-student feedback (second person: "you", addressing the student by first name).`,
    'Use Australian English spelling (practise, factorise, behaviour, organisation, maths).',
    'Keep each field crisp, natural, and specific to the maths topic and teacher notes. Never invent mistakes not hinted at.',
    'Return valid JSON matching the requested schema.',
  ].join('\n');

  const prevText =
    ctx.previousResults.length === 0
      ? 'No prior assessments on record.'
      : ctx.previousResults
          .map((r) => `${r.title} (${r.date}): ${r.percentage !== null ? `${r.percentage}%` : 'N/A'}`)
          .join('; ');

  const prompt = [
    `Student: ${ctx.studentName} (${ctx.className})`,
    `Assessment: ${ctx.assessmentTitle} (${ctx.category})`,
    ctx.topicFocus ? `Topic Focus: ${ctx.topicFocus}` : '',
    `Result: ${
      ctx.absent
        ? 'Absent'
        : ctx.score !== null
        ? `${ctx.score}/${ctx.maxScore} (${ctx.percentage}%)`
        : 'Not scored yet'
    }`,
    ctx.masteryLevel ? `Progress Indicator: ${ctx.masteryLevel}` : '',
    `Previous Results: ${prevText}`,
    ctx.teacherHint ? `Teacher's quick notes: ${ctx.teacherHint}` : '',
    '',
    'Draft concise feedback with:',
    '- comment: 1–2 friendly, personal sentences directly to the student',
    '- strengths: 1 concise sentence on what went well',
    '- next_steps: 1 specific, practical sentence on what to focus on next',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
    const interaction = await ai.interactions.create({
      model: cfg.model,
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
      model: cfg.model,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}
