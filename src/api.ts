import type {
  AiStatus,
  AuthState,
  ClassRecord,
  GeneralNoteItem,
  MarkingEntryRow,
  PublicSettings,
  RosterItem,
  StudentReportItem,
  StudentResultItem,
  StudentSummary,
  TeacherAssessmentRow,
  TeacherOverview,
} from './types';

export interface BootstrapResponse extends AuthState {
  classes?: ClassRecord[];
  roster?: RosterItem[];
}

export interface StudentDashboardResponse {
  student: StudentSummary;
  settings: PublicSettings;
  results: StudentResultItem[];
  notes: GeneralNoteItem[];
  reports: StudentReportItem[];
}

export interface AssessmentDetailResponse {
  assessment: TeacherAssessmentRow;
  entries: MarkingEntryRow[];
}

export interface StudentProfileResponse {
  student: StudentSummary;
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
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),

  studentLogin: (payload: { studentId?: number; studentCode?: string; pin: string }) =>
    request<AuthState>('/api/auth/student-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  teacherLogin: (passcode: string) =>
    request<AuthState>('/api/auth/teacher-login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Student
  studentDashboard: () => request<StudentDashboardResponse>('/api/student/dashboard'),

  acknowledgeResult: (entryId: number, reflection?: string) =>
    request<{ ok: boolean; student_read_at: string; student_reflection: string }>(
      `/api/student/results/${entryId}/acknowledge`,
      {
        method: 'POST',
        body: JSON.stringify({ reflection }),
      }
    ),

  acknowledgeNote: (noteId: number, reflection?: string) =>
    request<{ ok: boolean; student_read_at: string; student_reflection: string }>(
      `/api/student/notes/${noteId}/acknowledge`,
      {
        method: 'POST',
        body: JSON.stringify({ reflection }),
      }
    ),

  acknowledgeReport: (reportId: number) =>
    request<{ ok: boolean; student_read_at: string }>(
      `/api/student/reports/${reportId}/acknowledge`,
      { method: 'POST' }
    ),

  studentChangePin: (currentPin: string, newPin: string) =>
    request<{ ok: boolean }>('/api/student/change-pin', {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    }),

  // Teacher
  teacherOverview: () => request<TeacherOverview>('/api/teacher/overview'),

  createAssessment: (payload: {
    classId: number;
    title: string;
    category: string;
    assessmentDate: string;
    term: string;
    maxScore: number;
    topicFocus: string;
    description: string;
    published: boolean;
  }) =>
    request<{ ok: boolean; id: number }>('/api/teacher/assessments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAssessment: (
    id: number,
    payload: Partial<{
      title: string;
      category: string;
      assessmentDate: string;
      term: string;
      maxScore: number;
      topicFocus: string;
      description: string;
      published: boolean;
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

  // Students & Classes
  getStudentProfile: (studentId: number) =>
    request<StudentProfileResponse>(`/api/teacher/students/${studentId}`),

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

  createStudent: (payload: {
    classId: number;
    name: string;
    studentCode?: string;
    pin?: string;
  }) =>
    request<{ ok: boolean; student: { id: number; name: string; student_code: string; pin: string } }>(
      '/api/teacher/students',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  bulkImportStudents: (
    classId: number,
    rows: Array<{ name: string; studentCode?: string; pin?: string }>
  ) =>
    request<{
      ok: boolean;
      created: Array<{ name: string; student_code: string; pin: string }>;
      skipped: string[];
    }>('/api/teacher/students/bulk', {
      method: 'POST',
      body: JSON.stringify({ classId, rows }),
    }),

  updateStudent: (
    id: number,
    payload: Partial<{
      name: string;
      classId: number;
      studentCode: string;
      pronouns: string;
      active: boolean;
    }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/students/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  resetStudentPin: (id: number, pin?: string) =>
    request<{ ok: boolean; pin: string }>(`/api/teacher/students/${id}/reset-pin`, {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  deleteStudent: (id: number) =>
    request<{ ok: boolean }>(`/api/teacher/students/${id}`, { method: 'DELETE' }),

  // General Notes
  createStudentNote: (
    studentId: number,
    payload: { title: string; body: string; term?: string; published?: boolean }
  ) =>
    request<{ ok: boolean; id: number }>(`/api/teacher/students/${studentId}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateNote: (
    noteId: number,
    payload: Partial<{ title: string; body: string; term: string; published: boolean }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/notes/${noteId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteNote: (noteId: number) =>
    request<{ ok: boolean }>(`/api/teacher/notes/${noteId}`, { method: 'DELETE' }),

  // Templates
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

  // Gemini AI & Reports
  saveAiConfig: (payload: { apiKey?: string; clearKey?: boolean; model?: string }) =>
    request<{ ok: boolean; ai: AiStatus }>('/api/teacher/ai/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  testAiConnection: (payload?: { apiKey?: string; model?: string }) =>
    request<{ ok: boolean; model: string; reply: string }>('/api/teacher/ai/test', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  generateStudentReport: (payload: {
    studentId: number;
    term: string;
    pronouns: string;
    tone: 'formal' | 'encouraging' | 'concise';
    length: 'short' | 'standard' | 'detailed';
    effortRating: string;
    homeworkRating: string;
    participationRating: string;
    teacherNotes: string;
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
    published: boolean;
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
      published: boolean;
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
