import type {
  AiProvider,
  AiStatus,
  AssessmentQuestion,
  AssessmentType,
  AuthState,
  CohortBand,
  GeneralNoteItem,
  MarkingEntryRow,
  PublicSettings,
  QuestionScoreRow,
  StudentReportItem,
  StudentResultItem,
  StudentSummary,
  TeacherAssessmentRow,
  TeacherOverview,
} from './types';
import type { CohortStats, StudentCohortStanding } from './utils/stats';

export interface AssessmentDetailResponse {
  assessment: TeacherAssessmentRow;
  entries: MarkingEntryRow[];
  questions: AssessmentQuestion[];
  questionScores: QuestionScoreRow[];
}

export interface ClassDetailResponse {
  classInfo: {
    id: number;
    name: string;
    year_level: string;
    term: string;
    archived: number;
    created_at: string;
  };
  assessments: TeacherAssessmentRow[];
  students: Array<{
    id: number;
    name: string;
    pronouns: string;
    scores: Record<
      number,
      { score: number | null; pct: number | null; absent: boolean; zScore: number | null; band: CohortBand }
    >;
    summative_avg: number | null;
    formative_avg: number | null;
    all_avg: number | null;
    summative_z: number | null;
    formative_z: number | null;
    all_z: number | null;
    summative_standing: StudentCohortStanding;
    formative_standing: StudentCohortStanding;
    all_standing: StudentCohortStanding;
  }>;
  summaryStats: {
    summative: CohortStats;
    formative: CohortStats;
    all: CohortStats;
  };
}

export interface StudentProfileResponse {
  student: StudentSummary;
  summary: {
    summativeAvgPct: number | null;
    formativeAvgPct: number | null;
    meanZScore: number | null;
    cohortStanding: CohortBand;
  };
  skillProfile: {
    strongSkills: Array<{ skill: string; pct: number }>;
    zpdSkills: Array<{ skill: string; pct: number }>;
    gapSkills: Array<{ skill: string; pct: number }>;
  };
  results: StudentResultItem[];
  notes: GeneralNoteItem[];
  reports: StudentReportItem[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as unknown as T;
}

export const api = {
  bootstrap: () => request<AuthState>('/api/bootstrap'),

  teacherLogin: (passcode: string) =>
    request<AuthState>('/api/auth/teacher-login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  teacherOverview: () => request<TeacherOverview>('/api/teacher/overview'),

  getClassDetail: (classId: number) =>
    request<ClassDetailResponse>(`/api/teacher/classes/${classId}`),

  // Assessments
  createAssessment: (payload: {
    classId: number;
    title: string;
    assessmentType: AssessmentType;
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
  }) =>
    request<{ ok: boolean; id: number }>('/api/teacher/assessments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAssessment: (
    id: number,
    payload: Partial<{
      title: string;
      assessmentType: AssessmentType;
      category: string;
      assessmentDate: string;
      term: string;
      maxScore: number;
      topicFocus: string;
      description: string;
    }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/assessments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAssessment: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/assessments/${id}`, { method: 'DELETE' }),

  getAssessmentDetail: (id: number) =>
    request<AssessmentDetailResponse>(`/api/teacher/assessments/${id}`),

  saveEntry: (
    assessmentId: number,
    studentId: number,
    payload: {
      score: number | null;
      absent: boolean;
      masteryLevel: string;
      comment: string;
      strengths: string;
      nextSteps: string;
    }
  ) =>
    request<{ ok: boolean; updated_at: string }>(
      `/api/teacher/assessments/${assessmentId}/entries/${studentId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  bulkSaveScores: (
    assessmentId: number,
    updates: Array<{ studentId: number; score: number | null; absent: boolean; masteryLevel?: string }>
  ) =>
    request<{ ok: boolean; count: number }>(`/api/teacher/assessments/${assessmentId}/bulk-scores`, {
      method: 'PUT',
      body: JSON.stringify({ updates }),
    }),

  // Question & Skill Breakdown
  saveAssessmentQuestions: (
    assessmentId: number,
    questions: Array<{ id?: number; label: string; maxMarks: number; skillTag: string }>,
    syncMaxScore = true
  ) =>
    request<{ ok: boolean; questions: AssessmentQuestion[] }>(
      `/api/teacher/assessments/${assessmentId}/questions`,
      {
        method: 'PUT',
        body: JSON.stringify({ questions, syncMaxScore }),
      }
    ),

  saveQuestionScores: (
    assessmentId: number,
    scores: Array<{ questionId: number; studentId: number; marks: number | null }>,
    autoSumTotals = true
  ) =>
    request<{ ok: boolean }>(`/api/teacher/assessments/${assessmentId}/question-scores`, {
      method: 'PUT',
      body: JSON.stringify({ scores, autoSumTotals }),
    }),

  // Classes & Students
  createClass: (payload: { name: string; yearLevel: string; term: string }) =>
    request<{ ok: boolean; id: number }>('/api/teacher/classes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateClass: (
    id: number,
    payload: Partial<{ name: string; yearLevel: string; term: string; archived: boolean }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/classes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteClass: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/classes/${id}`, { method: 'DELETE' }),

  getStudentProfile: (studentId: number) =>
    request<StudentProfileResponse>(`/api/teacher/students/${studentId}`),

  createStudent: (payload: { classId: number; name: string; pronouns?: string }) =>
    request<{ ok: boolean; id: number; name: string }>('/api/teacher/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bulkImportStudents: (classId: number, names: string[]) =>
    request<{ ok: boolean; count: number }>('/api/teacher/students/bulk', {
      method: 'POST',
      body: JSON.stringify({ classId, names }),
    }),

  updateStudent: (
    id: number,
    payload: Partial<{ name: string; classId: number; pronouns: string; active: boolean }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/students/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteStudent: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/students/${id}`, { method: 'DELETE' }),

  // General Notes
  createStudentNote: (studentId: number, payload: { title: string; body: string; term?: string }) =>
    request<{ ok: boolean; id: number }>(`/api/teacher/students/${studentId}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteNote: (noteId: number) =>
    request<{ ok: boolean }>(`/api/teacher/notes/${noteId}`, { method: 'DELETE' }),

  // Comment Bank
  createTemplate: (payload: {
    label: string;
    body: string;
    targetField: 'comment' | 'strengths' | 'next_steps';
    category: string;
  }) =>
    request<{ ok: boolean; id: number }>('/api/teacher/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTemplate: (
    id: number,
    payload: Partial<{
      label: string;
      body: string;
      targetField: 'comment' | 'strengths' | 'next_steps';
      category: string;
    }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/templates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTemplate: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/templates/${id}`, { method: 'DELETE' }),

  // AI & Reports
  saveAiConfig: (payload: {
    provider?: AiProvider;
    apiKey?: string;
    clearKey?: boolean;
    model?: string;
  }) =>
    request<{ ok: boolean; ai: AiStatus }>('/api/teacher/ai/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  testAiConnection: (payload?: { provider?: AiProvider; apiKey?: string; model?: string }) =>
    request<{ ok: boolean; provider: AiProvider; model: string; reply: string }>(
      '/api/teacher/ai/test',
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    ),

  buildReportPrompt: (payload: {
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
  }) =>
    request<{ ok: boolean; prompt: string }>('/api/teacher/ai/build-report-prompt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateStudentReport: (payload: {
    studentId: number;
    provider?: AiProvider;
    term: string;
    pronouns: string;
    tone: 'formal' | 'encouraging' | 'concise';
    length: 'short' | 'standard' | 'detailed';
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherNotes: string;
    reportTemplate: string;
  }) =>
    request<{
      ok: boolean;
      draft: {
        title: string;
        summary: string;
        strengths: string;
        growth_areas: string;
        recommendations: string;
        model: string;
      };
    }>('/api/teacher/ai/generate-report', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  draftEntryFeedback: (payload: {
    assessmentId: number;
    studentId: number;
    score: number | null;
    absent: boolean;
    masteryLevel: string;
    teacherHint: string;
  }) =>
    request<{
      ok: boolean;
      draft: {
        comment: string;
        strengths: string;
        next_steps: string;
        model: string;
      };
    }>('/api/teacher/ai/draft-entry-feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createReport: (payload: {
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
  }) =>
    request<{ ok: boolean; id: number }>('/api/teacher/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReport: (
    id: number,
    payload: Partial<{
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
    }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteReport: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/reports/${id}`, { method: 'DELETE' }),

  // Settings
  updateSettings: (payload: Partial<PublicSettings>) =>
    request<{ ok: boolean; settings: PublicSettings }>('/api/teacher/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  teacherChangePasscode: (currentPasscode: string, newPasscode: string) =>
    request<{ ok: boolean }>('/api/teacher/change-passcode', {
      method: 'POST',
      body: JSON.stringify({ currentPasscode, newPasscode }),
    }),

  exportBackup: () => request<Record<string, unknown>>('/api/teacher/export'),
};
