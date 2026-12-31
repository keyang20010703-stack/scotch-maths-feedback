export type AssessmentType = 'summative' | 'formative';
export type CohortBand = 'Top 15%' | 'Middle 70%' | 'Bottom 15%' | '';
export type AiProvider = 'cloudflare' | 'gemini';
export type MasteryLevel = '' | 'Exceeding' | 'On Track' | 'Developing' | 'Needs Support';

export interface PublicSettings {
  portalName: string;
  teacherName: string;
  currentTerm: string;
  showGradeBands: boolean;
  reportTemplate: string;
}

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

export interface AuthState {
  authenticated: boolean;
  role: 'teacher' | null;
  settings: PublicSettings;
}

export interface ClassRecord {
  id: number;
  name: string;
  year_level: string;
  term: string;
  archived?: number;
  created_at?: string;
  student_count: number;
  assessment_count: number;
  summative_count: number;
  formative_count: number;
  summative_mean: number | null;
  summative_median: number | null;
}

export interface StudentSummary {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  name: string;
  pronouns: string;
  active: number;
}

export interface StudentResultItem {
  entry_id: number;
  assessment_id: number;
  title: string;
  assessment_type: AssessmentType;
  category: string;
  assessment_date: string;
  term: string;
  max_score: number;
  topic_focus: string;
  score: number | null;
  absent: number;
  mastery_level: MasteryLevel;
  comment: string;
  strengths: string;
  next_steps: string;
  band: CohortBand;
  z_score: number | null;
  updated_at: string;
}

export interface GeneralNoteItem {
  id: number;
  term: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface StudentReportItem {
  id: number;
  student_id?: number;
  term: string;
  title: string;
  summary: string;
  strengths: string;
  growth_areas: string;
  recommendations: string;
  effort_rating: string;
  homework_rating: string;
  participation_rating: string;
  teacher_inputs?: string;
  tone?: string;
  model_used?: string;
  created_at: string;
  updated_at: string;
}

export interface TeacherReportRow extends StudentReportItem {
  student_id: number;
  student_name: string;
  class_id: number;
  class_name: string;
}

export interface TeacherStudentRow {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  name: string;
  pronouns: string;
  active: number;
  created_at: string;
  summative_count: number;
  formative_count: number;
  summative_avg: number | null;
  formative_avg: number | null;
  overall_avg: number | null;
  percentile: number | null;
  cohort_band: CohortBand;
  mean_z_score: number | null;
  notes_count: number;
  reports_count: number;
}

export interface TeacherAssessmentRow {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  title: string;
  assessment_type: AssessmentType;
  category: string;
  assessment_date: string;
  term: string;
  max_score: number;
  topic_focus: string;
  description: string;
  created_at: string;
  updated_at: string;
  total_students: number;
  graded_count: number;
  question_count: number;
  mean_pct: number | null;
  median_pct: number | null;
  q1_pct: number | null;
  q3_pct: number | null;
  sd_pct: number | null;
}

export interface AssessmentQuestion {
  id: number;
  assessment_id: number;
  label: string;
  max_marks: number;
  skill_tag: string;
  sort_order: number;
}

export interface QuestionScoreRow {
  question_id: number;
  student_id: number;
  marks: number | null;
}

export interface MarkingEntryRow {
  student_id: number;
  student_name: string;
  student_active: number;
  entry_id: number | null;
  score: number | null;
  absent: number;
  mastery_level: MasteryLevel;
  comment: string;
  strengths: string;
  next_steps: string;
  updated_at: string | null;
}

export interface CommentTemplate {
  id: number;
  label: string;
  body: string;
  target_field: 'comment' | 'strengths' | 'next_steps';
  category: string;
  sort_order: number;
}

export interface TeacherOverview {
  settings: PublicSettings;
  ai: AiStatus;
  classes: ClassRecord[];
  students: TeacherStudentRow[];
  assessments: TeacherAssessmentRow[];
  templates: CommentTemplate[];
  reports: TeacherReportRow[];
  stats: {
    totalClasses: number;
    totalStudents: number;
    summativeAssessments: number;
    formativeAssessments: number;
    totalReports: number;
  };
}
