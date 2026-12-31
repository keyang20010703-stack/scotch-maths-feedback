export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AI?: Ai;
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
  showGradeBands: boolean;
  reportTemplate: string;
}

export type AiProvider = 'cloudflare' | 'gemini';

export interface AiStatus {
  provider: AiProvider;
  cloudflareAvailable: boolean;
  cloudflareModel: string;
  geminiConfigured: boolean;
  geminiSource: 'settings' | 'secret' | 'none';
  geminiKeyPreview: string | null;
  geminiModel: string;
  activeReady: boolean;
  activeLabel: string;
}
