export interface PublicSettings {
  portalName: string;
  teacherName: string;
  currentTerm: string;
  allowNamePicker: boolean;
  showGradeBands: boolean;
  allowStudentReflection: boolean;
  showDemoHint: boolean;
}

export interface StudentSummary {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  student_code: string;
  name: string;
  active: number;
}

export interface AuthState {
  authenticated: boolean;
  role: 'teacher' | 'student' | null;
  student: StudentSummary | null;
  settings: PublicSettings;
}

export interface ClassRecord {
  id: number;
  name: string;
  year_level: string;
  term: string;
  archived?: number;
  created_at?: string;
  student_count?: number;
  assessment_count?: number;
}

export interface RosterItem {
  id: number;
  class_id: number;
  student_code: string;
  name: string;
}

export type MasteryLevel = '' | 'Exceeding' | 'On Track' | 'Developing' | 'Needs Support';

export interface StudentResultItem {
  entry_id: number;
  assessment_id: number;
  title: string;
  category: string;
  assessment_date: string;
  term: string;
  max_score: number;
  topic_focus: string;
  description?: string;
  published?: number;
  score: number | null;
  absent: number;
  mastery_level: MasteryLevel;
  comment: string;
  strengths: string;
  next_steps: string;
  student_read_at: string | null;
  student_reflection: string;
  updated_at: string;
}

export interface GeneralNoteItem {
  id: number;
  term: string;
  title: string;
  body: string;
  published?: number;
  student_read_at: string | null;
  student_reflection: string;
  created_at: string;
  updated_at: string;
}

export interface TeacherStudentRow {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  student_code: string;
  name: string;
  active: number;
  created_at: string;
  graded_count: number;
  avg_percentage: number | null;
  unread_count: number;
  notes_count: number;
}

export interface TeacherAssessmentRow {
  id: number;
  class_id: number;
  class_name: string;
  year_level: string;
  title: string;
  category: string;
  assessment_date: string;
  term: string;
  max_score: number;
  topic_focus: string;
  description: string;
  published: number;
  created_at: string;
  updated_at: string;
  total_students: number;
  graded_count: number;
  feedback_count: number;
  read_count: number;
  avg_percentage: number | null;
}

export interface MarkingEntryRow {
  student_id: number;
  student_name: string;
  student_code: string;
  student_active: number;
  entry_id: number | null;
  score: number | null;
  absent: number;
  mastery_level: MasteryLevel;
  comment: string;
  strengths: string;
  next_steps: string;
  student_read_at: string | null;
  student_reflection: string;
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
  classes: ClassRecord[];
  students: TeacherStudentRow[];
  assessments: TeacherAssessmentRow[];
  templates: CommentTemplate[];
  stats: {
    activeStudents: number;
    totalAssessments: number;
    publishedAssessments: number;
    draftAssessments: number;
    publishedEntries: number;
    readEntries: number;
  };
}
