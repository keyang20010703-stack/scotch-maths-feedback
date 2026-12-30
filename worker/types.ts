export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GEMINI_API_KEY?: string;
}

export interface AuthSession {
  token: string;
  role: 'teacher' | 'student';
  studentId: number | null;
}

export interface PublicSettings {
  portalName: string;
  teacherName: string;
  currentTerm: string;
  allowNamePicker: boolean;
  showGradeBands: boolean;
  allowStudentReflection: boolean;
  showDemoHint: boolean;
}

export interface AiStatus {
  configured: boolean;
  source: 'settings' | 'secret' | 'none';
  keyPreview: string | null;
  model: string;
}
