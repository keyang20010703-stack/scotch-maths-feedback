import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ListChecks,
  MessageSquareText,
  Save,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type {
  AiStatus,
  CommentTemplate,
  MarkingEntryRow,
  MasteryLevel,
  PublicSettings,
  TeacherAssessmentRow,
} from '../../types';
import { MasteryBadge, PublishBadge } from '../MasteryBadge';
import {
  calcPercentage,
  downloadCsv,
  formatDayMonth,
  formatPercent,
  formatScore,
  formatShortDate,
  getGradeBand,
  getScoreColorClass,
} from '../../utils/format';

interface AssessmentMarkingViewProps {
  assessmentId: number;
  templates: CommentTemplate[];
  settings: PublicSettings;
  ai: AiStatus;
  onOpenSettings: () => void;
  onBack: () => void;
  onEditAssessment: (assessment: TeacherAssessmentRow) => void;
  onDeleted: () => void;
  onChanged: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

const MASTERY_OPTIONS: MasteryLevel[] = ['', 'Exceeding', 'On Track', 'Developing', 'Needs Support'];

export const AssessmentMarkingView: React.FC<AssessmentMarkingViewProps> = ({
  assessmentId,
  templates,
  settings,
  ai,
  onOpenSettings,
  onBack,
  onEditAssessment,
  onDeleted,
  onChanged,
  notify,
}) => {
  const [assessment, setAssessment] = useState<TeacherAssessmentRow | null>(null);
  const [entries, setEntries] = useState<MarkingEntryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [quickScoreMode, setQuickScoreMode] = useState(false);

  // Quick score local drafts: studentId -> { scoreStr, absent }
  const [quickDrafts, setQuickDrafts] = useState<
    Record<number, { scoreStr: string; absent: boolean }>
  >({});
  const [savingBulk, setSavingBulk] = useState(false);

  // Individual editor state
  const [scoreStr, setScoreStr] = useState('');
  const [absent, setAbsent] = useState(false);
  const [masteryLevel, setMasteryLevel] = useState<MasteryLevel>('');
  const [comment, setComment] = useState('');
  const [strengths, setStrengths] = useState('');
  const [nextSteps, setNextSteps] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);
  const [togglingPublish, setTogglingPublish] = useState(false);
  const [templateFilter, setTemplateFilter] = useState<'all' | 'comment' | 'strengths' | 'next_steps'>('all');
  const [aiHint, setAiHint] = useState('');
  const [draftingAi, setDraftingAi] = useState(false);

  const loadDetail = useCallback(
    async (preserveSelection = true) => {
      try {
        const res = await api.getAssessmentDetail(assessmentId);
        setAssessment(res.assessment);
        setEntries(res.entries);

        const nextDrafts: Record<number, { scoreStr: string; absent: boolean }> = {};
        for (const row of res.entries) {
          nextDrafts[row.student_id] = {
            scoreStr: row.score !== null ? String(row.score) : '',
            absent: row.absent === 1,
          };
        }
        setQuickDrafts(nextDrafts);

        setSelectedStudentId((prev) => {
          if (preserveSelection && prev && res.entries.some((e) => e.student_id === prev)) {
            return prev;
          }
          return res.entries[0]?.student_id ?? null;
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load assessment.');
      } finally {
        setLoading(false);
      }
    },
    [assessmentId, notify]
  );

  useEffect(() => {
    loadDetail(false);
  }, [loadDetail]);

  const selectedEntry = useMemo(
    () => entries.find((e) => e.student_id === selectedStudentId) ?? null,
    [entries, selectedStudentId]
  );

  const selectedIndex = useMemo(
    () => entries.findIndex((e) => e.student_id === selectedStudentId),
    [entries, selectedStudentId]
  );

  // Sync editor form when switching selected student
  useEffect(() => {
    if (!selectedEntry) return;
    setScoreStr(selectedEntry.score !== null ? String(selectedEntry.score) : '');
    setAbsent(selectedEntry.absent === 1);
    setMasteryLevel((selectedEntry.mastery_level as MasteryLevel) || '');
    setComment(selectedEntry.comment || '');
    setStrengths(selectedEntry.strengths || '');
    setNextSteps(selectedEntry.next_steps || '');
    setAiHint('');
  }, [selectedEntry]);

  const handleDraftWithGemini = async () => {
    if (!assessment || !selectedEntry) return;
    if (!ai.configured) {
      notify('error', 'Add your Gemini API key in Settings first.');
      onOpenSettings();
      return;
    }
    const parsedScore = !absent && scoreStr.trim() !== '' ? Number(scoreStr.trim()) : null;
    setDraftingAi(true);
    try {
      const res = await api.draftEntryFeedback({
        assessmentId: assessment.id,
        studentId: selectedEntry.student_id,
        score: parsedScore !== null && Number.isFinite(parsedScore) ? parsedScore : null,
        absent,
        masteryLevel,
        teacherHint: aiHint.trim(),
      });
      setComment(res.draft.comment);
      setStrengths(res.draft.strengths);
      setNextSteps(res.draft.next_steps);
      notify('success', `Feedback drafted with ${res.draft.model}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gemini drafting failed.');
    } finally {
      setDraftingAi(false);
    }
  };

  const stats = useMemo(() => {
    if (!assessment) {
      return { graded: 0, total: 0, avgPct: null as number | null, highPct: null as number | null, withFeedback: 0, readCount: 0 };
    }
    const graded = entries.filter((e) => e.score !== null || e.absent === 1).length;
    const numericPcts = entries
      .filter((e) => e.absent === 0 && e.score !== null)
      .map((e) => calcPercentage(e.score, assessment.max_score) ?? 0);
    const avgPct =
      numericPcts.length > 0
        ? Math.round((numericPcts.reduce((a, b) => a + b, 0) / numericPcts.length) * 10) / 10
        : null;
    const highPct = numericPcts.length > 0 ? Math.max(...numericPcts) : null;
    const withFeedback = entries.filter(
      (e) => e.comment.trim() || e.strengths.trim() || e.next_steps.trim()
    ).length;
    const readCount = entries.filter((e) => Boolean(e.student_read_at)).length;
    return { graded, total: entries.length, avgPct, highPct, withFeedback, readCount };
  }, [assessment, entries]);

  const filteredTemplates = useMemo(() => {
    if (templateFilter === 'all') return templates;
    return templates.filter((t) => t.target_field === templateFilter);
  }, [templates, templateFilter]);

  const handleSaveCurrent = useCallback(
    async (advanceNext: boolean) => {
      if (!assessment || !selectedEntry) return;
      const parsedScore =
        !absent && scoreStr.trim() !== '' ? Number(scoreStr.trim()) : null;
      if (parsedScore !== null && (!Number.isFinite(parsedScore) || parsedScore < 0)) {
        notify('error', 'Enter a valid non-negative score.');
        return;
      }

      setSavingEntry(true);
      try {
        await api.saveEntry(assessment.id, selectedEntry.student_id, {
          score: parsedScore,
          absent,
          masteryLevel,
          comment,
          strengths,
          nextSteps,
        });

        // Optimistically update local entries list
        setEntries((prev) =>
          prev.map((row) =>
            row.student_id === selectedEntry.student_id
              ? {
                  ...row,
                  score: absent ? null : parsedScore,
                  absent: absent ? 1 : 0,
                  mastery_level: masteryLevel,
                  comment: comment.trim(),
                  strengths: strengths.trim(),
                  next_steps: nextSteps.trim(),
                  updated_at: new Date().toISOString(),
                }
              : row
          )
        );
        setQuickDrafts((prev) => ({
          ...prev,
          [selectedEntry.student_id]: {
            scoreStr: absent || parsedScore === null ? '' : String(parsedScore),
            absent,
          },
        }));

        onChanged();
        if (advanceNext && selectedIndex >= 0 && selectedIndex < entries.length - 1) {
          setSelectedStudentId(entries[selectedIndex + 1].student_id);
          notify('success', `Saved ${selectedEntry.student_name} → next student`);
        } else {
          notify('success', `Saved feedback for ${selectedEntry.student_name}`);
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to save entry.');
      } finally {
        setSavingEntry(false);
      }
    },
    [
      assessment,
      selectedEntry,
      absent,
      scoreStr,
      masteryLevel,
      comment,
      strengths,
      nextSteps,
      selectedIndex,
      entries,
      notify,
      onChanged,
    ]
  );

  // Ctrl+Enter saves & advances to next student
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !quickScoreMode) {
        e.preventDefault();
        handleSaveCurrent(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSaveCurrent, quickScoreMode]);

  const handleSaveQuickScores = async () => {
    if (!assessment) return;
    const updates: Array<{ studentId: number; score: number | null; absent: boolean }> = [];
    for (const row of entries) {
      const draft = quickDrafts[row.student_id];
      if (!draft) continue;
      const parsed = !draft.absent && draft.scoreStr.trim() !== '' ? Number(draft.scoreStr.trim()) : null;
      if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
        notify('error', `Invalid score for ${row.student_name}`);
        return;
      }
      updates.push({
        studentId: row.student_id,
        score: draft.absent ? null : parsed,
        absent: draft.absent,
      });
    }

    setSavingBulk(true);
    try {
      await api.bulkSaveScores(assessment.id, updates);
      notify('success', `Saved scores for ${updates.length} students.`);
      await loadDetail(true);
      onChanged();
      setQuickScoreMode(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save scores.');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleTogglePublish = async () => {
    if (!assessment) return;
    setTogglingPublish(true);
    const nextPub = assessment.published !== 1;
    try {
      await api.updateAssessment(assessment.id, { published: nextPub });
      setAssessment({ ...assessment, published: nextPub ? 1 : 0 });
      onChanged();
      notify(
        'success',
        nextPub
          ? 'Published — students can now see their own scores & feedback.'
          : 'Moved back to Draft — hidden from students.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update visibility.');
    } finally {
      setTogglingPublish(false);
    }
  };

  const handleDeleteAssessment = async () => {
    if (!assessment) return;
    if (!window.confirm(`Delete "${assessment.title}" and all scores/feedback in it?`)) return;
    try {
      await api.deleteAssessment(assessment.id);
      notify('success', 'Assessment deleted.');
      onDeleted();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleExportCsv = () => {
    if (!assessment) return;
    const headers = [
      'Student Code',
      'Student Name',
      'Status',
      `Score (/${assessment.max_score})`,
      'Percentage',
      'Mastery',
      'Teacher Feedback',
      'What Went Well',
      'Next Steps',
      'Student Read',
      'Student Reflection',
    ];
    const rows = entries.map((e) => {
      const pct = e.absent ? '' : calcPercentage(e.score, assessment.max_score);
      return [
        e.student_code,
        e.student_name,
        e.absent ? 'Absent' : e.score !== null ? 'Graded' : 'Pending',
        e.absent ? '' : e.score ?? '',
        pct !== '' && pct !== null ? `${pct}%` : '',
        e.mastery_level,
        e.comment,
        e.strengths,
        e.next_steps,
        e.student_read_at ? formatShortDate(e.student_read_at) : 'Unread',
        e.student_reflection,
      ];
    });
    const safeTitle = assessment.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    downloadCsv(`${safeTitle}-results.csv`, headers, rows);
  };

  const insertTemplate = (tpl: CommentTemplate) => {
    const appendText = (prev: string, add: string) => {
      const trimmed = prev.trim();
      if (!trimmed) return add;
      if (trimmed.includes(add)) return prev;
      return `${trimmed} ${add}`;
    };
    if (tpl.target_field === 'strengths') {
      setStrengths((prev) => appendText(prev, tpl.body));
    } else if (tpl.target_field === 'next_steps') {
      setNextSteps((prev) => appendText(prev, tpl.body));
    } else {
      setComment((prev) => appendText(prev, tpl.body));
    }
  };

  if (loading || !assessment) {
    return (
      <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-400 ring-1 ring-slate-900/[0.06]">
        Loading assessment...
      </div>
    );
  }

  const liveScoreNum = !absent && scoreStr.trim() !== '' ? Number(scoreStr.trim()) : null;
  const livePct =
    liveScoreNum !== null && Number.isFinite(liveScoreNum)
      ? calcPercentage(liveScoreNum, assessment.max_score)
      : null;
  const liveGrade = settings.showGradeBands ? getGradeBand(livePct) : null;

  return (
    <div className="animate-fade-up space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06] lg:flex-row lg:items-center">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-900"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            All Assessments
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900 sm:text-xl">
              {assessment.title}
            </h2>
            <PublishBadge published={assessment.published === 1} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {assessment.class_name} · {assessment.category} · {formatShortDate(assessment.assessment_date)} · Out of{' '}
            <span className="font-mono-num font-semibold text-slate-700">
              {formatScore(assessment.max_score)}
            </span>
            {assessment.topic_focus && <> · {assessment.topic_focus}</>}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            disabled={togglingPublish}
            onClick={handleTogglePublish}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              assessment.published === 1
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
                : 'bg-[#9B1C2E] text-white shadow-xs hover:bg-[#821626]'
            }`}
          >
            {assessment.published === 1 ? (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                Unpublish
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                Publish to Students
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => onEditAssessment(assessment)}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            title="Edit assessment details"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleDeleteAssessment}
            className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            title="Delete assessment"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Compact Stats Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Graded</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {stats.graded} / {stats.total}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Class Average</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {formatPercent(stats.avgPct)}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Highest</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-emerald-700">
            {formatPercent(stats.highPct)}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Feedback Written</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {stats.withFeedback} / {stats.total}
          </p>
        </div>
        <div className="col-span-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06] sm:col-span-1">
          <p className="text-[11px] font-medium text-slate-500">Read by Students</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {assessment.published === 1 ? `${stats.readCount} / ${stats.total}` : 'Draft'}
          </p>
        </div>
      </div>

      {/* Mode Switch: Feedback Split Workspace vs Quick Score Sheet */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setQuickScoreMode(false)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !quickScoreMode
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Mark &amp; Write Feedback
          </button>
          <button
            type="button"
            onClick={() => setQuickScoreMode(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              quickScoreMode
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            Quick Score Sheet
          </button>
        </div>

        {!quickScoreMode && (
          <span className="hidden text-xs text-slate-400 sm:inline">
            Tip: Press <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">Ctrl + Enter</kbd> to save &amp; move to the next student
          </span>
        )}
      </div>

      {quickScoreMode ? (
        /* Fast Bulk Score Table */
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Quick Score Entry</h3>
              <p className="text-xs text-slate-500">
                Enter all exam scores down the column, then save in one click.
              </p>
            </div>
            <button
              type="button"
              disabled={savingBulk}
              onClick={handleSaveQuickScores}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingBulk ? 'Saving...' : 'Save All Scores'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-4 py-3">Score (/{formatScore(assessment.max_score)})</th>
                  <th className="px-4 py-3">Percentage</th>
                  <th className="px-4 py-3">Absent</th>
                  <th className="px-4 py-3">Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((row) => {
                  const draft = quickDrafts[row.student_id] ?? { scoreStr: '', absent: false };
                  const num = !draft.absent && draft.scoreStr.trim() !== '' ? Number(draft.scoreStr) : null;
                  const pct = num !== null && Number.isFinite(num) ? calcPercentage(num, assessment.max_score) : null;
                  const hasFeedback = Boolean(row.comment.trim() || row.strengths.trim() || row.next_steps.trim());
                  return (
                    <tr key={row.student_id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{row.student_name}</div>
                        <div className="font-mono-num text-[11px] text-slate-400">{row.student_code}</div>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max={assessment.max_score * 1.5}
                          disabled={draft.absent}
                          value={draft.absent ? '' : draft.scoreStr}
                          onChange={(e) =>
                            setQuickDrafts((prev) => ({
                              ...prev,
                              [row.student_id]: { ...draft, scoreStr: e.target.value },
                            }))
                          }
                          placeholder="—"
                          className="font-mono-num w-24 rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm font-semibold text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none disabled:opacity-40"
                        />
                      </td>
                      <td className="font-mono-num px-4 py-3 text-xs font-semibold">
                        {draft.absent ? (
                          <span className="text-slate-400">Absent</span>
                        ) : (
                          <span className={getScoreColorClass(pct)}>{formatPercent(pct)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={draft.absent}
                          onChange={(e) =>
                            setQuickDrafts((prev) => ({
                              ...prev,
                              [row.student_id]: { ...draft, absent: e.target.checked },
                            }))
                          }
                          className="h-4 w-4 rounded border-slate-300 accent-[#9B1C2E]"
                        />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {hasFeedback ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <Check className="h-3.5 w-3.5" /> Written
                          </span>
                        ) : (
                          <span className="text-slate-400">None yet</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Split Marking & Feedback Workspace */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Student List */}
          <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06] lg:col-span-4">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-xs font-bold text-slate-700">
                Students ({entries.length})
              </p>
            </div>
            <div className="max-h-[640px] divide-y divide-slate-100 overflow-y-auto">
              {entries.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  No students in this class yet.
                </p>
              ) : (
                entries.map((row) => {
                  const active = row.student_id === selectedStudentId;
                  const pct = row.absent ? null : calcPercentage(row.score, assessment.max_score);
                  const hasFeedback = Boolean(
                    row.comment.trim() || row.strengths.trim() || row.next_steps.trim()
                  );
                  return (
                    <button
                      key={row.student_id}
                      type="button"
                      onClick={() => setSelectedStudentId(row.student_id)}
                      className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition ${
                        active ? 'bg-[#9B1C2E]/[0.06]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-sm font-semibold ${
                              active ? 'text-[#9B1C2E]' : 'text-slate-900'
                            }`}
                          >
                            {row.student_name}
                          </span>
                          {row.student_read_at && (
                            <span title={`Read ${formatDayMonth(row.student_read_at)}`}>
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-mono-num">{row.student_code}</span>
                          {hasFeedback && (
                            <span className="text-slate-500">· Comment saved</span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {row.absent ? (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                            Absent
                          </span>
                        ) : row.score !== null ? (
                          <div>
                            <span className={`font-mono-num text-sm font-bold ${getScoreColorClass(pct)}`}>
                              {formatScore(row.score)}
                            </span>
                            <span className="font-mono-num block text-[10px] text-slate-400">
                              {formatPercent(pct)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Feedback Composer */}
          <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06] lg:col-span-8">
            {!selectedEntry ? (
              <p className="py-12 text-center text-sm text-slate-400">
                Select a student to enter their score and feedback.
              </p>
            ) : (
              <div className="space-y-5">
                {/* Student Header & Prev/Next */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {selectedEntry.student_name}
                      </h3>
                      <span className="font-mono-num rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                        {selectedEntry.student_code}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Student {selectedIndex + 1} of {entries.length} · Private feedback visible only to{' '}
                      {selectedEntry.student_name.split(' ')[0]}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedIndex <= 0}
                      onClick={() => setSelectedStudentId(entries[selectedIndex - 1].student_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200/80 disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={selectedIndex >= entries.length - 1}
                      onClick={() => setSelectedStudentId(entries[selectedIndex + 1].student_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200/80 disabled:opacity-40"
                    >
                      Next
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Score & Mastery Controls */}
                <div className="grid grid-cols-1 gap-4 rounded-xl bg-slate-50/80 p-4 ring-1 ring-slate-200/60 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                      Score
                    </label>
                    <div className="flex items-center gap-2.5">
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max={assessment.max_score * 1.5}
                          disabled={absent}
                          value={absent ? '' : scoreStr}
                          onChange={(e) => setScoreStr(e.target.value)}
                          placeholder="0"
                          className="font-mono-num w-24 rounded-xl bg-white px-3 py-2 text-base font-bold text-slate-900 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                        />
                        <span className="font-mono-num ml-2 text-sm font-semibold text-slate-400">
                          / {formatScore(assessment.max_score)}
                        </span>
                      </div>

                      {!absent && livePct !== null && (
                        <div className="flex items-center gap-1.5">
                          <span className={`font-mono-num text-sm font-bold ${getScoreColorClass(livePct)}`}>
                            {formatPercent(livePct)}
                          </span>
                          {liveGrade && (
                            <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[11px] font-bold text-white">
                              {liveGrade}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={absent}
                        onChange={(e) => setAbsent(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#9B1C2E]"
                      />
                      Mark student as absent
                    </label>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                      Progress Indicator (optional)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {MASTERY_OPTIONS.map((opt) => (
                        <button
                          key={opt || 'none'}
                          type="button"
                          onClick={() => setMasteryLevel(opt)}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                            masteryLevel === opt
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {opt || 'None'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Comment Textareas */}
                <div className="space-y-3.5">
                  {/* Optional 1-click Gemini Feedback Drafter */}
                  <div className="flex flex-col gap-2 rounded-xl bg-slate-50/90 p-2.5 ring-1 ring-slate-200/70 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={aiHint}
                      onChange={(e) => setAiHint(e.target.value)}
                      placeholder="Optional quick cue for Gemini (e.g. neat algebra, check negative signs on Q8)..."
                      className="flex-1 rounded-lg bg-white px-3 py-1.5 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:ring-[#9B1C2E] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={draftingAi}
                      onClick={handleDraftWithGemini}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-rose-300" />
                      {draftingAi ? 'Drafting...' : ai.configured ? 'Draft with Gemini' : 'Setup Gemini'}
                    </button>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Teacher Feedback
                    </label>
                    <textarea
                      rows={3}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={`Write personal feedback for ${selectedEntry.student_name.split(' ')[0]}...`}
                      className="w-full rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                        <Sparkles className="h-3.5 w-3.5" />
                        What Went Well (optional)
                      </label>
                      <textarea
                        rows={2}
                        value={strengths}
                        onChange={(e) => setStrengths(e.target.value)}
                        placeholder="Key strengths shown in this test..."
                        className="w-full rounded-xl bg-emerald-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-emerald-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                        <Target className="h-3.5 w-3.5" />
                        Focus for Next Time (optional)
                      </label>
                      <textarea
                        rows={2}
                        value={nextSteps}
                        onChange={(e) => setNextSteps(e.target.value)}
                        placeholder="Specific next step or skill to practise..."
                        className="w-full rounded-xl bg-amber-50/35 px-3 py-2 text-xs leading-relaxed text-slate-900 ring-1 ring-amber-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Quick Insert Comment Bank */}
                {templates.length > 0 && (
                  <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Quick Comment Chips (click to insert)
                      </span>
                      <div className="flex gap-1">
                        {[
                          { id: 'all' as const, label: 'All' },
                          { id: 'comment' as const, label: 'Feedback' },
                          { id: 'strengths' as const, label: 'Strengths' },
                          { id: 'next_steps' as const, label: 'Next Steps' },
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setTemplateFilter(tab.id)}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                              templateFilter === tab.id
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-500 hover:bg-slate-200/70'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {filteredTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => insertTemplate(tpl)}
                          title={tpl.body}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200/90 transition hover:border-[#9B1C2E]/40 hover:text-[#9B1C2E]"
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              tpl.target_field === 'strengths'
                                ? 'bg-emerald-500'
                                : tpl.target_field === 'next_steps'
                                ? 'bg-amber-500'
                                : 'bg-[#9B1C2E]'
                            }`}
                          />
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Student Read / Reflection Status */}
                {selectedEntry.student_read_at && (
                  <div className="rounded-xl bg-emerald-50/60 px-4 py-3 text-xs text-emerald-900 ring-1 ring-emerald-200/70">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Read by {selectedEntry.student_name.split(' ')[0]} on{' '}
                      {formatShortDate(selectedEntry.student_read_at)}
                    </div>
                    {selectedEntry.student_reflection && (
                      <p className="mt-1 text-emerald-950/90">
                        Student reflection: &ldquo;{selectedEntry.student_reflection}&rdquo;
                      </p>
                    )}
                  </div>
                )}

                {/* Save Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="text-xs text-slate-400">
                    {selectedEntry.mastery_level && (
                      <MasteryBadge level={selectedEntry.mastery_level} />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingEntry}
                      onClick={() => handleSaveCurrent(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={savingEntry}
                      onClick={() => handleSaveCurrent(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
                    >
                      {savingEntry
                        ? 'Saving...'
                        : selectedIndex < entries.length - 1
                        ? 'Save & Next Student'
                        : 'Save Feedback'}
                      {selectedIndex < entries.length - 1 && <ArrowRight className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
