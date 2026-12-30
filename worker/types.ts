export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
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
