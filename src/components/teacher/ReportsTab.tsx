import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { api, type StudentProfileResponse } from '../../api';
import type {
  AiStatus,
  PublicSettings,
  StudentReportItem,
  TeacherStudentRow,
} from '../../types';
import { CohortBandBadge } from '../MasteryBadge';
import {
  calcPercentage,
  formatPercent,
  formatScore,
  getScoreColorClass,
} from '../../utils/format';
import { formatZScore, getLastNameSortKey } from '../../utils/stats';
import { openPrintableReport } from '../../utils/printReport';

interface ReportsTabProps {
  students: TeacherStudentRow[];
  settings: PublicSettings;
  ai: AiStatus;
  selectedClassId: number | 'all';
  initialStudentId: number | null;
  onClearInitialStudent: () => void;
  onOpenSettings: () => void;
  onOpenStudents: () => void;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const PRONOUN_OPTIONS = [
  { value: 'he/him', label: 'He / Him' },
  { value: 'she/her', label: 'She / Her' },
  { value: 'they/them', label: 'They / Them' },
  { value: '', label: 'Name only' },
];

const EFFORT_OPTIONS = ['', 'Excellent', 'Very Good', 'Satisfactory', 'Needs Improvement'];
const HOMEWORK_OPTIONS = ['', 'Consistent', 'Usually Completed', 'Inconsistent', 'Needs Follow-up'];
const PARTICIPATION_OPTIONS = [
  '',
  'Active Contributor',
  'Attentive',
  'Quiet & Focused',
  'Needs Prompting',
];

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  students,
  settings,
  ai,
  selectedClassId,
  initialStudentId,
  onClearInitialStudent,
  onOpenSettings,
  onOpenStudents,
  onRefresh,
  notify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [profile, setProfile] = useState<StudentProfileResponse | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [activeReportId, setActiveReportId] = useState<number | null>(null);

  // Generation controls
  const [term, setTerm] = useState(settings.currentTerm);
  const [preview,setPreview]=useState('');
  const [pronouns, setPronouns] = useState('');
  const [tone, setTone] = useState<'formal' | 'encouraging' | 'concise'>('formal');
  const [length, setLength] = useState<'short' | 'standard' | 'detailed'>('standard');
  const [effortRating, setEffortRating] = useState('');
  const [homeworkRating, setHomeworkRating] = useState('');
  const [participationRating, setParticipationRating] = useState('');
  const [teacherNotes, setTeacherNotes] = useState('');

  // Custom report format / template
  const [showFormatBox, setShowFormatBox] = useState(false);
  const [reportTemplate, setReportTemplate] = useState(settings.reportTemplate);
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Report document fields
  const [title, setTitle] = useState(`${settings.currentTerm} Mathematics Progress Report`);
  const [summary, setSummary] = useState('');
  const [strengths, setStrengths] = useState('');
  const [growthAreas, setGrowthAreas] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [modelUsed, setModelUsed] = useState('');

  const [generating, setGenerating] = useState(false);
  const [copyingPrompt, setCopyingPrompt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'summary' | 'prompt' | null>(null);

  useEffect(() => {
    setReportTemplate(settings.reportTemplate);
  }, [settings.reportTemplate]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .filter((s) => {
        if (s.active !== 1) return false;
        if (selectedClassId !== 'all' && s.class_id !== selectedClassId) return false;
        if (q) {
          return s.name.toLowerCase().includes(q) || s.class_name.toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name)));
  }, [students, selectedClassId, searchQuery]);

  useEffect(() => {
    if (initialStudentId !== null) {
      setSelectedStudentId(initialStudentId);
      onClearInitialStudent();
    }
  }, [initialStudentId, onClearInitialStudent]);

  useEffect(() => {
    if (filteredStudents.length === 0) {
      setSelectedStudentId(null);
      return;
    }
    if (!selectedStudentId || !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [filteredStudents, selectedStudentId]);

  const applyReportToForm = useCallback(
    (rep: StudentReportItem | null, studentPronouns: string) => {
      setPreview('');
      if (rep) {
        setActiveReportId(rep.id);
        setTerm(rep.term || settings.currentTerm);
        setTitle(rep.title);
        setSummary(rep.summary);
        setStrengths(rep.strengths);
        setGrowthAreas(rep.growth_areas);
        setRecommendations(rep.recommendations);
        setEffortRating(rep.effort_rating || '');
        setHomeworkRating(rep.homework_rating || '');
        setParticipationRating(rep.participation_rating || '');
        setTeacherNotes(rep.teacher_inputs || '');
        setTone(rep.tone === 'encouraging' || rep.tone === 'concise' ? rep.tone : 'formal');
        setModelUsed(rep.model_used || '');
      } else {
        setActiveReportId(null);
        setTerm(settings.currentTerm);
        setTitle(`${settings.currentTerm} Mathematics Progress Report`);
        setSummary('');
        setStrengths('');
        setGrowthAreas('');
        setRecommendations('');
        setEffortRating('');
        setHomeworkRating('');
        setParticipationRating('');
        setTeacherNotes('');
        setModelUsed('');
      }
      setPronouns(studentPronouns || '');
    },
    [settings.currentTerm]
  );

  const loadStudentData = useCallback(
    async (studentId: number, keepReportId?: number | null) => {
      setLoadingProfile(true);
      try {
        const res = await api.getStudentProfile(studentId);
        setProfile(res);
        const target =
          keepReportId !== undefined
            ? res.reports.find((r) => r.id === keepReportId) ?? null
            : res.reports[0] ?? null;
        applyReportToForm(target, res.student.pronouns || '');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load student data.');
      } finally {
        setLoadingProfile(false);
      }
    },
    [applyReportToForm, notify]
  );

  useEffect(() => {
    if (selectedStudentId !== null) {
      loadStudentData(selectedStudentId);
    } else {
      setProfile(null);
    }
  }, [selectedStudentId, loadStudentData]);

  const handleSaveDefaultTemplate = async () => {
    setSavingTemplate(true);
    try {
      await api.updateSettings({ reportTemplate });
      await onRefresh();
      notify('success', 'Saved as default report format.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  useEffect(()=>setPreview(''),[selectedStudentId,pronouns,term,tone,length,effortRating,homeworkRating,participationRating,teacherNotes,reportTemplate]);
  const handleGenerate = async () => {
    if (!profile) return;
    if (!ai.activeReady) {
      notify('error', 'Configure an AI engine in Settings or copy a reviewed prompt.');
      return;
    }
    if(!preview || !window.confirm('Send the reviewed report information to the selected provider?'))return;
    setGenerating(true);
    try {
      const res = await api.generateStudentReport({
        studentId: profile.student.id,
        term,
        pronouns,
        tone,
        length,
        effortRating,
        homeworkRating,
        participationRating,
        teacherNotes,
        reportTemplate,
      });
      const firstName = profile.student.name.trim().split(/\s+/)[0] || profile.student.name;
      const restore=(text:string)=>text.replaceAll('[Student]',()=>firstName);
      setTitle(res.draft.title.replaceAll('[Student]', () => profile.student.name) || `${term} Mathematics Progress Report`);
      setSummary(restore(res.draft.summary));
      setStrengths(restore(res.draft.strengths));
      setGrowthAreas(restore(res.draft.growth_areas));
      setRecommendations(restore(res.draft.recommendations));
      setModelUsed(res.draft.model);
      notify('success', `Report generated with ${res.draft.model}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  // Preview the masked text before the teacher chooses whether to share it.
  const handlePreviewPrompt = async () => {
    if (!profile) return;
    setCopyingPrompt(true);
    try {
      const res = await api.buildReportPrompt({
        studentId: profile.student.id,
        term,
        pronouns,
        tone,
        length,
        effortRating,
        homeworkRating,
        participationRating,
        teacherNotes,
        reportTemplate,
      });
      setPreview(res.prompt);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to build prompt.');
    } finally {
      setCopyingPrompt(false);
    }
  };

  const handleSave = async () => {
    if (!profile) return;
    if (!title.trim() || !summary.trim()) {
      notify('error', 'Generate or write a report title and summary first.');
      return;
    }
    setSaving(true);
    try {
      let savedId = activeReportId;
      if (activeReportId) {
        await api.updateReport(activeReportId, {
          term,
          title: title.trim(),
          summary: summary.trim(),
          strengths: strengths.trim(),
          growthAreas: growthAreas.trim(),
          recommendations: recommendations.trim(),
          effortRating,
          homeworkRating,
          participationRating,
          teacherInputs: teacherNotes.trim(),
          tone,
          modelUsed,
        });
      } else {
        const created = await api.createReport({
          studentId: profile.student.id,
          term,
          title: title.trim(),
          summary: summary.trim(),
          strengths: strengths.trim(),
          growthAreas: growthAreas.trim(),
          recommendations: recommendations.trim(),
          effortRating,
          homeworkRating,
          participationRating,
          teacherInputs: teacherNotes.trim(),
          tone,
          modelUsed,
        });
        savedId = created.id;
      }

      await loadStudentData(profile.student.id, savedId);
      await onRefresh();
      notify('success', `Saved report for ${profile.student.name}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save report.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!profile || !activeReportId) return;
    if (!window.confirm('Delete this saved report?')) return;
    try {
      await api.deleteReport(activeReportId);
      await loadStudentData(profile.student.id);
      await onRefresh();
      notify('success', 'Report deleted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleCopySummary = () => {
    navigator.clipboard?.writeText(summary.trim());
    setCopiedKey('summary');
    notify('success', 'Report narrative copied to clipboard!');
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handlePrint = () => {
    if (!profile) return;
    openPrintableReport({
      schoolName: settings.teacherName,
      portalName: settings.portalName,
      studentName: profile.student.name,
      className: profile.student.class_name,
      term,
      title: title.trim() || `${term} Mathematics Progress Report`,
      summary: summary.trim(),
      strengths: strengths.trim(),
      growthAreas: growthAreas.trim(),
      recommendations: recommendations.trim(),
      effortRating,
      homeworkRating,
      participationRating,
      showGradeBands: settings.showGradeBands,
      results: profile.results,
    });
  };

  return (
    <div className="animate-fade-up grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Column: Student List */}
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06] lg:col-span-4">
        <div className="border-b border-slate-100 p-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student..."
              className="w-full rounded-xl bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
        </div>
        <div className="max-h-[760px] divide-y divide-slate-100 overflow-y-auto">
          {filteredStudents.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">No students found.</p>
          ) : (
            filteredStudents.map((s) => {
              const active = s.id === selectedStudentId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedStudentId(s.id)}
                  className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition ${
                    active ? 'bg-[#9B1C2E]/[0.06]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm font-semibold ${
                        active ? 'text-[#9B1C2E]' : 'text-slate-900'
                      }`}
                    >
                      {s.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{s.class_name}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`font-mono-num block text-xs font-bold ${getScoreColorClass(
                        s.summative_avg
                      )}`}
                    >
                      {formatPercent(s.summative_avg)}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-medium text-slate-400">
                      {s.reports_count > 0 ? `${s.reports_count} saved` : 'No report'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: AI Report Studio */}
      <div className="space-y-4 lg:col-span-8">
        {filteredStudents.length === 0 ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl bg-white px-6 py-12 text-center ring-1 ring-slate-900/[0.06]">
            <FileText className="h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-bold text-slate-800">No students to report on yet</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Create a class and add student names first, then generate tailored term reports here.
            </p>
            <button
              type="button"
              onClick={onOpenStudents}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
            >
              <Plus className="h-3.5 w-3.5" />
              Go to Students
            </button>
          </div>
        ) : loadingProfile || !profile ? (
          <div className="flex min-h-[360px] items-center justify-center rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
            <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
          </div>
        ) : (
          <>
            {/* Student Evidence Snapshot */}
            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {profile.student.name}
                    </h2>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {profile.student.class_name}
                    </span>
                    <CohortBandBadge band={profile.summary.cohortStanding} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Summative Avg:{' '}
                    <strong className={`font-mono-num ${getScoreColorClass(profile.summary.summativeAvgPct)}`}>
                      {formatPercent(profile.summary.summativeAvgPct)}
                    </strong>
                    {' · '}Formative Avg:{' '}
                    <strong className="font-mono-num text-slate-700">
                      {formatPercent(profile.summary.formativeAvgPct)}
                    </strong>
                    {profile.summary.meanZScore !== null && (
                      <>
                        {' · '}Mean Z:{' '}
                        <strong className="font-mono-num text-slate-800">
                          {formatZScore(profile.summary.meanZScore)}
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                {/* Saved Reports Switcher */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {profile.reports.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => applyReportToForm(r, profile.student.pronouns || '')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        activeReportId === r.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                      }`}
                    >
                      <FileText className="h-3 w-3" />
                      {r.term}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => applyReportToForm(null, profile.student.pronouns || '')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      activeReportId === null
                        ? 'bg-[#9B1C2E] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                    }`}
                  >
                    <Plus className="h-3 w-3" />
                    New
                  </button>
                </div>
              </div>

              {profile.results.length > 0 && (
                <div className="mt-3.5 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5">
                  {profile.results.slice(0, 6).map((r) => {
                    const pct = r.absent ? null : calcPercentage(r.score, r.max_score);
                    return (
                      <div
                        key={r.entry_id}
                        className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
                      >
                        <span className="text-[10px] font-bold uppercase text-slate-400">
                          {r.assessment_type === 'formative' ? 'Form · ' : 'Sum · '}
                        </span>
                        <span className="font-medium text-slate-700">{r.title}</span>
                        <span className={`font-mono-num ml-2 font-bold ${getScoreColorClass(pct)}`}>
                          {r.absent
                            ? 'Absent'
                            : `${formatScore(r.score)}/${formatScore(r.max_score)} (${formatPercent(pct)})`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3-Mode AI Controls */}
            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Sparkles className="h-4 w-4 text-[#9B1C2E]" />
                    AI Report Generator
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Automatically pulls Summative/Formative scores, cohort standing, Z-scores &amp; ZPD skills.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200"
                  title="Switch between Built-in Free AI and Gemini API"
                >
                  <Settings className="h-3 w-3" />
                  {ai.activeLabel}
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Pronouns
                  </label>
                  <select
                    value={pronouns}
                    onChange={(e) => setPronouns(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    {PRONOUN_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Report Tone
                  </label>
                  <select
                    value={tone}
                    onChange={(e) =>
                      setTone(e.target.value as 'formal' | 'encouraging' | 'concise')
                    }
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    <option value="formal">Formal School Report</option>
                    <option value="encouraging">Warm &amp; Encouraging</option>
                    <option value="concise">Concise &amp; Direct</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Summary Length
                  </label>
                  <select
                    value={length}
                    onChange={(e) =>
                      setLength(e.target.value as 'short' | 'standard' | 'detailed')
                    }
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    <option value="short">Concise SIS (~400 chars)</option>
                    <option value="standard">Scotch SIS Subject Comment (≤ 600 chars)</option>
                    <option value="detailed">Extended / Tutor Reference (~750 chars)</option>
                  </select>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Effort
                  </label>
                  <select
                    value={effortRating}
                    onChange={(e) => setEffortRating(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    {EFFORT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt || '— Not specified —'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Homework
                  </label>
                  <select
                    value={homeworkRating}
                    onChange={(e) => setHomeworkRating(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    {HOMEWORK_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt || '— Not specified —'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    Participation
                  </label>
                  <select
                    value={participationRating}
                    onChange={(e) => setParticipationRating(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    {PARTICIPATION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt || '— Not specified —'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Extra Classroom Observations (optional)
                </label>
                <input
                  type="text"
                  value={teacherNotes}
                  onChange={(e) => setTeacherNotes(e.target.value)}
                  placeholder="e.g. Volunteers board solutions, attends Tuesday maths help, occasionally rushes algebra checks..."
                  className="w-full rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>

              {/* Collapsible Report Format / School Style Template */}
              <div className="mt-3 rounded-xl bg-slate-50/80 ring-1 ring-slate-200/70">
                <button
                  type="button"
                  onClick={() => setShowFormatBox((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-700"
                >
                  <span>Scotch College Reporting Style Guide &amp; Custom Guidelines</span>
                  {showFormatBox ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
                {showFormatBox && (
                  <div className="space-y-2 border-t border-slate-200/70 p-3">
                    <textarea
                      rows={4}
                      value={reportTemplate}
                      onChange={(e) => setReportTemplate(e.target.value)}
                      placeholder="Paste your exact Scotch College report format, word limits, or sample report style..."
                      className="w-full rounded-lg bg-white p-2.5 text-xs leading-relaxed text-slate-800 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setReportTemplate(settings.reportTemplate)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                      >
                        Reset to Scotch Style Guide
                      </button>
                      <button
                        type="button"
                        disabled={savingTemplate}
                        onClick={handleSaveDefaultTemplate}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                      >
                        {savingTemplate ? 'Saving...' : 'Save as Default Format'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">Include only observations you have verified. Names and class labels are masked automatically. Check free text for identifying details before sharing.</div>
              {preview && <div className="mt-3"><label className="text-xs font-bold" htmlFor="prompt-preview">Review the masked prompt</label>
                <textarea id="prompt-preview" className="mt-2 block w-full rounded-xl border border-slate-200 bg-white p-3 text-xs" rows={12} readOnly value={preview}/>
                <button className="mt-2 text-xs font-bold text-[#9b1c2e]" onClick={async()=>{try{await navigator.clipboard.writeText(preview);notify('success','Reviewed prompt copied.')}catch{notify('error','Select the prompt to copy it manually.')}}}>Copy reviewed prompt</button></div>}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={copyingPrompt}
                  onClick={handlePreviewPrompt}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 disabled:opacity-50"
                >
                  {copiedKey === 'prompt' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                  {copyingPrompt ? 'Building Prompt...' : 'Preview masked prompt'}
                </button>

                <button
                  type="button"
                  disabled={generating || !ai.activeReady || !preview}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
                >
                  {generating ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      Generating Report...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate with {ai.provider === 'gemini' ? 'Gemini API' : 'Built-in Free AI'}
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Editable Report Output */}
            <div className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Student Report
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!summary.trim()}
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80 disabled:opacity-40"
                  >
                    {copiedKey === 'summary' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy Narrative
                  </button>
                  <button
                    type="button"
                    disabled={!summary.trim()}
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80 disabled:opacity-40"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print / PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Report Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Term</label>
                  <input
                    type="text"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600">
                    Subject Report Comment (Single Paragraph · SIS Limit 600 chars)
                  </label>
                  <span
                    className={`font-mono-num text-[11px] font-semibold ${
                      summary.length > 600
                        ? 'text-rose-600'
                        : summary.length >= 540
                        ? 'text-amber-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {summary.length} / 600 chars · {countWords(summary)} words
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Write or paste your reviewed report here to save and print…"
                  className="w-full rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <Sparkles className="h-3.5 w-3.5" />
                    Key Strengths
                  </label>
                  <textarea
                    rows={3}
                    value={strengths}
                    onChange={(e) => setStrengths(e.target.value)}
                    className="w-full rounded-xl bg-emerald-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-emerald-200/80 focus:bg-white focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <Target className="h-3.5 w-3.5" />
                    Areas for Growth (ZPD)
                  </label>
                  <textarea
                    rows={3}
                    value={growthAreas}
                    onChange={(e) => setGrowthAreas(e.target.value)}
                    className="w-full rounded-xl bg-amber-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-amber-200/80 focus:bg-white focus:ring-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Recommendations for Next Term
                </label>
                <textarea
                  rows={2}
                  value={recommendations}
                  onChange={(e) => setRecommendations(e.target.value)}
                  className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <div>
                  {activeReportId && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={saving || !summary.trim()}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : activeReportId ? 'Update Saved Report' : 'Save Report'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
