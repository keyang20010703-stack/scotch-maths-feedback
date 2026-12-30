import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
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
import { PublishBadge } from '../MasteryBadge';
import {
  calcPercentage,
  formatDayMonth,
  formatPercent,
  formatScore,
  formatShortDate,
  getScoreColorClass,
} from '../../utils/format';
import { openPrintableReport } from '../../utils/printReport';

interface ReportsTabProps {
  students: TeacherStudentRow[];
  settings: PublicSettings;
  ai: AiStatus;
  selectedClassId: number | 'all';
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
  onOpenSettings,
  onOpenStudents,
  onRefresh,
  notify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [profile, setProfile] = useState<StudentProfileResponse | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Active report being edited (null = new unsaved report)
  const [activeReportId, setActiveReportId] = useState<number | null>(null);

  // Generation controls
  const [term, setTerm] = useState(settings.currentTerm);
  const [pronouns, setPronouns] = useState('');
  const [tone, setTone] = useState<'formal' | 'encouraging' | 'concise'>('formal');
  const [length, setLength] = useState<'short' | 'standard' | 'detailed'>('standard');
  const [effortRating, setEffortRating] = useState('Very Good');
  const [homeworkRating, setHomeworkRating] = useState('Consistent');
  const [participationRating, setParticipationRating] = useState('Attentive');
  const [teacherNotes, setTeacherNotes] = useState('');

  // Report document fields
  const [title, setTitle] = useState(`${settings.currentTerm} Mathematics Progress Report`);
  const [summary, setSummary] = useState('');
  const [strengths, setStrengths] = useState('');
  const [growthAreas, setGrowthAreas] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [modelUsed, setModelUsed] = useState('');
  const [published, setPublished] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'summary' | 'full' | null>(null);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (s.active !== 1) return false;
      if (selectedClassId !== 'all' && s.class_id !== selectedClassId) return false;
      if (q) {
        return (
          s.name.toLowerCase().includes(q) ||
          s.student_code.toLowerCase().includes(q) ||
          s.class_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [students, selectedClassId, searchQuery]);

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
        setTone(
          rep.tone === 'encouraging' || rep.tone === 'concise' ? rep.tone : 'formal'
        );
        setModelUsed(rep.model_used || '');
        setPublished(rep.published === 1);
      } else {
        setActiveReportId(null);
        setTerm(settings.currentTerm);
        setTitle(`${settings.currentTerm} Mathematics Progress Report`);
        setSummary('');
        setStrengths('');
        setGrowthAreas('');
        setRecommendations('');
        setEffortRating('Very Good');
        setHomeworkRating('Consistent');
        setParticipationRating('Attentive');
        setTeacherNotes('');
        setModelUsed('');
        setPublished(false);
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

  const handleGenerate = async () => {
    if (!profile) return;
    if (!ai.configured) {
      notify('error', 'Add your Gemini API key in Settings first.');
      return;
    }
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
      });
      setTitle(res.draft.title || `${term} Mathematics Progress Report`);
      setSummary(res.draft.summary);
      setStrengths(res.draft.strengths);
      setGrowthAreas(res.draft.growth_areas);
      setRecommendations(res.draft.recommendations);
      setModelUsed(res.draft.model);
      notify('success', `Report drafted with ${res.draft.model}. Review and edit before saving.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gemini report generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async (nextPublished?: boolean) => {
    if (!profile) return;
    if (!title.trim() || !summary.trim()) {
      notify('error', 'Generate or write a report title and summary first.');
      return;
    }
    const pubFlag = nextPublished !== undefined ? nextPublished : published;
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
          published: pubFlag,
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
          published: pubFlag,
        });
        savedId = created.id;
      }

      setPublished(pubFlag);
      await loadStudentData(profile.student.id, savedId);
      await onRefresh();
      notify(
        'success',
        pubFlag
          ? `Report published to ${profile.student.name}'s private portal.`
          : 'Report draft saved.'
      );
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

  const handleCopy = (kind: 'summary' | 'full') => {
    const text =
      kind === 'summary'
        ? summary.trim()
        : [
            `${title.trim()} — ${profile?.student.name ?? ''} (${profile?.student.class_name ?? ''})`,
            '',
            summary.trim(),
            strengths.trim() ? `\nKey Strengths:\n${strengths.trim()}` : '',
            growthAreas.trim() ? `\nAreas for Growth:\n${growthAreas.trim()}` : '',
            recommendations.trim() ? `\nRecommendations:\n${recommendations.trim()}` : '',
          ]
            .filter(Boolean)
            .join('\n');

    navigator.clipboard?.writeText(text);
    setCopiedKey(kind);
    notify('success', kind === 'summary' ? 'Report paragraph copied!' : 'Full report copied!');
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handlePrint = () => {
    if (!profile) return;
    openPrintableReport({
      schoolName: settings.teacherName,
      portalName: settings.portalName,
      studentName: profile.student.name,
      studentCode: profile.student.student_code,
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

  const gradedAvg = useMemo(() => {
    if (!profile) return null;
    const nums = profile.results
      .filter((r) => !r.absent && r.score !== null)
      .map((r) => calcPercentage(r.score, r.max_score) ?? 0);
    if (nums.length === 0) return null;
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
  }, [profile]);

  const activeReportObj = useMemo(
    () => profile?.reports.find((r) => r.id === activeReportId) ?? null,
    [profile, activeReportId]
  );

  return (
    <div className="animate-fade-up space-y-4">
      {/* Gemini API Setup Banner if not yet configured */}
      {!ai.configured && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl bg-amber-50/90 px-5 py-4 ring-1 ring-amber-200/90 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">Connect Your Gemini API Key</p>
              <p className="mt-0.5 text-xs text-amber-900/80">
                Add your personal Gemini API key in Settings to generate tailored Australian-English student reports from each student&apos;s scores and feedback.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
            Open Gemini Settings
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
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
          <div className="max-h-[720px] divide-y divide-slate-100 overflow-y-auto">
            {filteredStudents.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">No students found.</p>
            ) : (
              filteredStudents.map((s) => {
                const active = s.id === selectedStudentId;
                const hasReport = (s.reports_count ?? 0) > 0;
                const isPub = s.latest_report_published === 1;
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
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        <span className="font-mono-num">{s.student_code}</span> · {s.class_name}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`font-mono-num block text-xs font-bold ${getScoreColorClass(
                          s.avg_percentage
                        )}`}
                      >
                        {formatPercent(s.avg_percentage)}
                      </span>
                      <span
                        className={`mt-0.5 inline-block rounded-full px-2 py-0.2 text-[10px] font-semibold ${
                          hasReport
                            ? isPub
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {hasReport ? (isPub ? 'Published' : 'Draft') : 'No report'}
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
              <p className="mt-3 text-sm font-semibold text-slate-700">No students to report on yet</p>
              <p className="mt-1 max-w-sm text-xs text-slate-400">
                Create a class and add students in the Students tab first, then return here to generate Gemini reports.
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
              {/* Student Performance Snapshot */}
              <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        {profile.student.name}
                      </h2>
                      <span className="font-mono-num rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                        {profile.student.student_code}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        {profile.student.class_name}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {profile.results.length} assessment record{profile.results.length === 1 ? '' : 's'} · Average:{' '}
                      <strong className={`font-mono-num ${getScoreColorClass(gradedAvg)}`}>
                        {formatPercent(gradedAvg)}
                      </strong>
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
                        {r.published === 1 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        )}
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

                {/* Compact Evidence Pills (what Gemini will read) */}
                {profile.results.length > 0 && (
                  <div className="mt-3.5 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5">
                    {profile.results.slice(0, 6).map((r) => {
                      const pct = r.absent ? null : calcPercentage(r.score, r.max_score);
                      return (
                        <div
                          key={r.entry_id}
                          className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
                        >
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

              {/* Gemini Generation Controls */}
              <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Sparkles className="h-4 w-4 text-[#9B1C2E]" />
                      Gemini Report Assistant
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Synthesises scores, comments, and classroom habits into an Australian-English report.
                    </p>
                  </div>
                  {ai.configured && (
                    <span className="font-mono-num rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {ai.model}
                    </span>
                  )}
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
                      <option value="short">Short (~100 words)</option>
                      <option value="standard">Standard (~160 words)</option>
                      <option value="detailed">Detailed (~220 words)</option>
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
                    Extra Classroom Observations for Gemini (optional)
                  </label>
                  <input
                    type="text"
                    value={teacherNotes}
                    onChange={(e) => setTeacherNotes(e.target.value)}
                    placeholder="e.g. Volunteers board solutions, supports classmates, occasionally rushes negative signs..."
                    className="w-full rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Uses your Gemini API quota · Requests use <code className="font-mono">store: false</code> for privacy.
                  </span>
                  <button
                    type="button"
                    disabled={generating || !ai.configured}
                    onClick={handleGenerate}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
                  >
                    {generating ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        Generating with Gemini...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Generate Report with Gemini
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Editable Report Document */}
              <div className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Student Report Draft
                    </h3>
                    {activeReportId && <PublishBadge published={published} />}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!summary.trim()}
                      onClick={() => handleCopy('summary')}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80 disabled:opacity-40"
                    >
                      {copiedKey === 'summary' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy Comment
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
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">
                      Report Narrative (ready to paste into school reporting portal)
                    </label>
                    <span className="font-mono-num text-[11px] text-slate-400">
                      {countWords(summary)} words
                    </span>
                  </div>
                  <textarea
                    rows={6}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Click 'Generate Report with Gemini' above or write the term summary here..."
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
                      placeholder="• Clear algebraic working..."
                      className="w-full rounded-xl bg-emerald-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-emerald-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                      <Target className="h-3.5 w-3.5" />
                      Areas for Growth
                    </label>
                    <textarea
                      rows={3}
                      value={growthAreas}
                      onChange={(e) => setGrowthAreas(e.target.value)}
                      placeholder="• Double-checking negative signs..."
                      className="w-full rounded-xl bg-amber-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-amber-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-amber-500 focus:outline-none"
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
                    placeholder="• Practise worded problem sets weekly..."
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>

                {activeReportObj?.student_read_at && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Read by {profile.student.name.split(' ')[0]} on{' '}
                    {formatShortDate(activeReportObj.student_read_at)}
                    {activeReportObj.updated_at && (
                      <span className="font-normal text-slate-400">
                        · Updated {formatDayMonth(activeReportObj.updated_at)}
                      </span>
                    )}
                  </p>
                )}

                {/* Bottom Actions */}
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

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving || !summary.trim()}
                      onClick={() => handleSave(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 disabled:opacity-50"
                    >
                      {published ? <EyeOff className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                      {published ? 'Save as Draft' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      disabled={saving || !summary.trim()}
                      onClick={() => handleSave(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {saving
                        ? 'Saving...'
                        : published
                        ? 'Update Published Report'
                        : 'Save & Publish to Student'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
