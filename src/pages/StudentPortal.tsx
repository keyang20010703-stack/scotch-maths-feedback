import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  MessageSquareText,
  Printer,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { api, type StudentDashboardResponse } from '../api';
import type { GeneralNoteItem, StudentReportItem, StudentResultItem } from '../types';
import { MasteryBadge } from '../components/MasteryBadge';
import { Modal } from '../components/Modal';
import { ProgressChart } from '../components/ProgressChart';
import {
  calcPercentage,
  formatDayMonth,
  formatPercent,
  formatScore,
  formatShortDate,
  getGradeBand,
  getScoreBarColor,
  getScoreColorClass,
} from '../utils/format';
import { openPrintableReport } from '../utils/printReport';

interface StudentPortalProps {
  onLogout: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({ onLogout, notify }) => {
  const [data, setData] = useState<StudentDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'assessments' | 'reports' | 'notes'>('assessments');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  // Reflection editor state (keyed by "result:<id>" or "note:<id>")
  const [editingReflectionKey, setEditingReflectionKey] = useState<string | null>(null);
  const [reflectionDraft, setReflectionDraft] = useState('');
  const [savingAckKey, setSavingAckKey] = useState<string | null>(null);

  // Change PIN modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.studentDashboard();
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load your feedback.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const categories = useMemo(() => {
    if (!data) return ['All'];
    return ['All', ...Array.from(new Set(data.results.map((r) => r.category)))];
  }, [data]);

  const filteredResults = useMemo(() => {
    if (!data) return [];
    if (categoryFilter === 'All') return data.results;
    return data.results.filter((r) => r.category === categoryFilter);
  }, [data, categoryFilter]);

  const gradedNumeric = useMemo(() => {
    if (!data) return [];
    return data.results
      .filter((r) => !r.absent && r.score !== null)
      .map((r) => ({
        ...r,
        pct: calcPercentage(r.score, r.max_score) ?? 0,
      }));
  }, [data]);

  const averagePct = useMemo(() => {
    if (gradedNumeric.length === 0) return null;
    const sum = gradedNumeric.reduce((acc, r) => acc + r.pct, 0);
    return Math.round((sum / gradedNumeric.length) * 10) / 10;
  }, [gradedNumeric]);

  const chartPoints = useMemo(() => {
    return [...gradedNumeric]
      .reverse()
      .map((r) => ({
        label: r.title,
        date: r.assessment_date,
        percentage: r.pct,
      }));
  }, [gradedNumeric]);

  const trendDelta = useMemo(() => {
    if (chartPoints.length < 2) return null;
    const latest = chartPoints[chartPoints.length - 1].percentage;
    const prev = chartPoints[chartPoints.length - 2].percentage;
    return Math.round((latest - prev) * 10) / 10;
  }, [chartPoints]);

  const unreadAssessments = useMemo(
    () => (data?.results ?? []).filter((r) => !r.student_read_at).length,
    [data]
  );
  const unreadNotes = useMemo(
    () => (data?.notes ?? []).filter((n) => !n.student_read_at).length,
    [data]
  );
  const unreadReports = useMemo(
    () => (data?.reports ?? []).filter((r) => !r.student_read_at).length,
    [data]
  );

  const handleAcknowledgeReport = async (rep: StudentReportItem) => {
    const key = `report:${rep.id}`;
    setSavingAckKey(key);
    try {
      await api.acknowledgeReport(rep.id);
      notify('success', 'Report marked as read.');
      await loadDashboard();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update.');
    } finally {
      setSavingAckKey(null);
    }
  };

  const handleAcknowledgeResult = async (item: StudentResultItem, reflection?: string) => {
    const key = `result:${item.entry_id}`;
    setSavingAckKey(key);
    try {
      await api.acknowledgeResult(item.entry_id, reflection);
      notify('success', reflection ? 'Reflection saved.' : 'Marked as read.');
      setEditingReflectionKey(null);
      setReflectionDraft('');
      await loadDashboard();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update.');
    } finally {
      setSavingAckKey(null);
    }
  };

  const handleAcknowledgeNote = async (note: GeneralNoteItem, reflection?: string) => {
    const key = `note:${note.id}`;
    setSavingAckKey(key);
    try {
      await api.acknowledgeNote(note.id, reflection);
      notify('success', reflection ? 'Reply saved.' : 'Marked as read.');
      setEditingReflectionKey(null);
      setReflectionDraft('');
      await loadDashboard();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update.');
    } finally {
      setSavingAckKey(null);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      notify('error', 'New PIN must be at least 4 characters.');
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      notify('error', 'New PINs do not match.');
      return;
    }
    setSavingPin(true);
    try {
      await api.studentChangePin(currentPin.trim(), newPin.trim());
      notify('success', 'Your personal PIN has been updated.');
      setPinModalOpen(false);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update PIN.');
    } finally {
      setSavingPin(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9]">
        <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  const { student, settings, results, notes, reports = [] } = data;
  const totalUnread = unreadAssessments + unreadNotes + unreadReports;

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-16">
      {/* Slim Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#9B1C2E] text-white">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div>
              <span className="font-display block text-sm font-bold text-slate-900">
                {settings.portalName}
              </span>
              <span className="hidden text-[11px] text-slate-500 sm:block">
                {student.class_name}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-xl bg-slate-100/90 px-3 py-1.5 text-xs sm:flex">
              <span className="font-semibold text-slate-800">{student.name}</span>
              <span className="font-mono-num text-[11px] text-slate-400">
                {student.student_code}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              title="Change personal PIN"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Change PIN</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        {/* Welcome & Personal Summary */}
        <section className="animate-fade-up space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Hi, {student.name.split(' ')[0]}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                {student.class_name} · {settings.currentTerm} · Private assessment record
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200/80">
              <Lock className="h-3 w-3 text-[#9B1C2E]" />
              Visible only to you &amp; your teacher
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Personal Average</p>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-display font-mono-num text-2xl font-bold text-slate-900">
                  {formatPercent(averagePct)}
                </span>
                {settings.showGradeBands && averagePct !== null && (
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-700">
                    {getGradeBand(averagePct)}
                  </span>
                )}
                {trendDelta !== null && trendDelta !== 0 && (
                  <span
                    className={`font-mono-num inline-flex items-center gap-0.5 text-xs font-semibold ${
                      trendDelta > 0 ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    <TrendingUp className={`h-3 w-3 ${trendDelta < 0 ? 'rotate-180' : ''}`} />
                    {trendDelta > 0 ? `+${trendDelta}%` : `${trendDelta}%`}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Published Assessments</p>
              <p className="font-display font-mono-num mt-1.5 text-2xl font-bold text-slate-900">
                {results.length}
              </p>
            </div>

            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">New Feedback to Read</p>
              <div className="mt-1.5 flex items-center gap-2">
                <span
                  className={`font-display font-mono-num text-2xl font-bold ${
                    totalUnread > 0 ? 'text-[#9B1C2E]' : 'text-emerald-600'
                  }`}
                >
                  {totalUnread}
                </span>
                <span className="text-xs text-slate-500">
                  {totalUnread === 0 ? 'All caught up' : 'waiting for review'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Progress Chart */}
        {chartPoints.length >= 2 && (
          <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900">My Progress</h2>
              <span className="text-xs text-slate-400">
                Across {chartPoints.length} graded assessments
              </span>
            </div>
            <ProgressChart points={chartPoints} />
          </section>
        )}

        {/* Section Switch (shown when reports or teacher notes exist) */}
        {(reports.length > 0 || notes.length > 0) && (
          <div className="flex flex-wrap items-center gap-1 self-start rounded-xl bg-slate-200/70 p-1 sm:inline-flex">
            <button
              type="button"
              onClick={() => setActiveTab('assessments')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'assessments'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Assessment Results
              {unreadAssessments > 0 && (
                <span className="font-mono-num rounded-full bg-[#9B1C2E] px-1.5 py-0.2 text-[10px] text-white">
                  {unreadAssessments}
                </span>
              )}
            </button>
            {reports.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'reports'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Term Reports ({reports.length})
                {unreadReports > 0 && (
                  <span className="font-mono-num rounded-full bg-[#9B1C2E] px-1.5 py-0.2 text-[10px] text-white">
                    {unreadReports}
                  </span>
                )}
              </button>
            )}
            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'notes'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Teacher Notes ({notes.length})
                {unreadNotes > 0 && (
                  <span className="font-mono-num rounded-full bg-[#9B1C2E] px-1.5 py-0.2 text-[10px] text-white">
                    {unreadNotes}
                  </span>
                )}
              </button>
            )}
          </div>
        )}

        {/* Assessments Feed */}
        {activeTab === 'assessments' ? (
          <section className="space-y-4">
            {categories.length > 2 && (
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      categoryFilter === cat
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {filteredResults.length === 0 ? (
              <div className="rounded-2xl bg-white px-6 py-12 text-center ring-1 ring-slate-900/[0.06]">
                <BookOpenCheck className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700">
                  No published assessments yet
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Your exam scores and teacher feedback will appear here as soon as they are published.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredResults.map((item) => {
                  const pct = item.absent ? null : calcPercentage(item.score, item.max_score);
                  const grade = settings.showGradeBands ? getGradeBand(pct) : null;
                  const refKey = `result:${item.entry_id}`;
                  const isEditingRef = editingReflectionKey === refKey;
                  const isUnread = !item.student_read_at;

                  return (
                    <article
                      key={item.entry_id}
                      className={`rounded-2xl bg-white p-5 transition ring-1 ${
                        isUnread
                          ? 'ring-[#9B1C2E]/25 shadow-[0_8px_28px_-14px_rgba(155,28,46,0.22)]'
                          : 'ring-slate-900/[0.06]'
                      }`}
                    >
                      {/* Top Row: Title + Score */}
                      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              {item.category}
                            </span>
                            <span className="font-mono-num text-xs text-slate-400">
                              {formatShortDate(item.assessment_date)}
                            </span>
                            {isUnread && (
                              <span className="rounded-full bg-[#9B1C2E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#9B1C2E]">
                                New Feedback
                              </span>
                            )}
                          </div>
                          <h3 className="font-display mt-2 text-base font-bold text-slate-900 sm:text-lg">
                            {item.title}
                          </h3>
                          {item.topic_focus && (
                            <p className="mt-0.5 text-xs text-slate-500">{item.topic_focus}</p>
                          )}
                        </div>

                        {/* Right Score Box */}
                        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                          {item.absent ? (
                            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
                              Absent
                            </span>
                          ) : item.score !== null ? (
                            <>
                              <div className="flex items-baseline gap-2">
                                <span
                                  className={`font-display font-mono-num text-2xl font-bold ${getScoreColorClass(
                                    pct
                                  )}`}
                                >
                                  {formatScore(item.score)}
                                  <span className="text-sm font-medium text-slate-400">
                                    {' '}
                                    / {formatScore(item.max_score)}
                                  </span>
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono-num text-xs font-semibold text-slate-600">
                                  {formatPercent(pct)}
                                </span>
                                {grade && (
                                  <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[11px] font-bold text-white">
                                    {grade}
                                  </span>
                                )}
                                <MasteryBadge level={item.mastery_level} />
                              </div>
                            </>
                          ) : (
                            <MasteryBadge level={item.mastery_level} />
                          )}
                        </div>
                      </div>

                      {/* Subtle Progress Bar */}
                      {pct !== null && (
                        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${getScoreBarColor(pct)}`}
                            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                          />
                        </div>
                      )}

                      {/* Teacher Feedback Body */}
                      {(item.comment || item.strengths || item.next_steps) && (
                        <div className="mt-4 space-y-3">
                          {item.comment && (
                            <div className="rounded-xl border-l-[3px] border-[#9B1C2E] bg-slate-50/90 px-4 py-3">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                Teacher Feedback
                              </p>
                              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                                {item.comment}
                              </p>
                            </div>
                          )}

                          {(item.strengths || item.next_steps) && (
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              {item.strengths && (
                                <div className="rounded-xl bg-emerald-50/55 px-3.5 py-3 ring-1 ring-emerald-200/60">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                                    <Sparkles className="h-3.5 w-3.5" />
                                    What Went Well
                                  </div>
                                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-emerald-950/90">
                                    {item.strengths}
                                  </p>
                                </div>
                              )}
                              {item.next_steps && (
                                <div className="rounded-xl bg-amber-50/60 px-3.5 py-3 ring-1 ring-amber-200/70">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                                    <Target className="h-3.5 w-3.5" />
                                    Focus for Next Time
                                  </div>
                                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-amber-950/90">
                                    {item.next_steps}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Student Read / Reflection Footer */}
                      <div className="mt-4 border-t border-slate-100 pt-3.5">
                        {isEditingRef ? (
                          <div className="space-y-2">
                            <label className="block text-xs font-medium text-slate-600">
                              My reflection or goal for next time (optional, only your teacher sees this)
                            </label>
                            <textarea
                              rows={2}
                              value={reflectionDraft}
                              onChange={(e) => setReflectionDraft(e.target.value)}
                              placeholder="e.g. I'll review expanding negative brackets before Friday's quiz..."
                              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingReflectionKey(null)}
                                className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingAckKey === refKey}
                                onClick={() => handleAcknowledgeResult(item, reflectionDraft)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#9B1C2E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Save &amp; Mark Read
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {item.student_read_at ? (
                              <div className="flex flex-1 flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Read {formatDayMonth(item.student_read_at)}
                                </span>
                                {item.student_reflection && (
                                  <span className="text-slate-600">
                                    · My note: &ldquo;{item.student_reflection}&rdquo;
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Reviewed this feedback? Let your teacher know.
                              </span>
                            )}

                            <div className="flex items-center gap-2">
                              {settings.allowStudentReflection && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingReflectionKey(refKey);
                                    setReflectionDraft(item.student_reflection || '');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <MessageSquareText className="h-3.5 w-3.5" />
                                  {item.student_reflection ? 'Edit Note' : 'Add Reflection'}
                                </button>
                              )}
                              {isUnread && (
                                <button
                                  type="button"
                                  disabled={savingAckKey === refKey}
                                  onClick={() => handleAcknowledgeResult(item)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Mark as Read
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : activeTab === 'reports' ? (
          /* Published Term Reports */
          <section className="space-y-4">
            {reports.map((rep) => {
              const isUnread = !rep.student_read_at;
              const habits = [
                rep.effort_rating ? { label: 'Effort', value: rep.effort_rating } : null,
                rep.homework_rating ? { label: 'Homework', value: rep.homework_rating } : null,
                rep.participation_rating
                  ? { label: 'Participation', value: rep.participation_rating }
                  : null,
              ].filter((h): h is { label: string; value: string } => h !== null);

              return (
                <article
                  key={rep.id}
                  className={`rounded-2xl bg-white p-6 ring-1 ${
                    isUnread
                      ? 'ring-[#9B1C2E]/25 shadow-[0_8px_28px_-14px_rgba(155,28,46,0.22)]'
                      : 'ring-slate-900/[0.06]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          {rep.term}
                        </span>
                        <span className="text-xs text-slate-400">
                          Updated {formatShortDate(rep.updated_at)}
                        </span>
                        {isUnread && (
                          <span className="rounded-full bg-[#9B1C2E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#9B1C2E]">
                            New Report
                          </span>
                        )}
                      </div>
                      <h3 className="font-display mt-2 text-lg font-bold text-slate-900">
                        {rep.title}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openPrintableReport({
                          schoolName: settings.teacherName,
                          portalName: settings.portalName,
                          studentName: student.name,
                          studentCode: student.student_code,
                          className: student.class_name,
                          term: rep.term,
                          title: rep.title,
                          summary: rep.summary,
                          strengths: rep.strengths,
                          growthAreas: rep.growth_areas,
                          recommendations: rep.recommendations,
                          effortRating: rep.effort_rating,
                          homeworkRating: rep.homework_rating,
                          participationRating: rep.participation_rating,
                          showGradeBands: settings.showGradeBands,
                          results,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print / Save PDF
                    </button>
                  </div>

                  {habits.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {habits.map((h) => (
                        <div
                          key={h.label}
                          className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
                        >
                          <span className="text-slate-400">{h.label}: </span>
                          <span className="font-semibold text-slate-800">{h.value}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-4 rounded-xl border-l-[3px] border-[#9B1C2E] bg-slate-50/90 px-4 py-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Teacher Report
                    </p>
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                      {rep.summary}
                    </p>
                  </div>

                  {(rep.strengths || rep.growth_areas) && (
                    <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {rep.strengths && (
                        <div className="rounded-xl bg-emerald-50/55 px-3.5 py-3 ring-1 ring-emerald-200/60">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                            <Sparkles className="h-3.5 w-3.5" />
                            Key Strengths
                          </div>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-emerald-950/90">
                            {rep.strengths}
                          </p>
                        </div>
                      )}
                      {rep.growth_areas && (
                        <div className="rounded-xl bg-amber-50/60 px-3.5 py-3 ring-1 ring-amber-200/70">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                            <Target className="h-3.5 w-3.5" />
                            Areas for Growth
                          </div>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-amber-950/90">
                            {rep.growth_areas}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {rep.recommendations && (
                    <div className="mt-3.5 rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/70">
                      <p className="text-xs font-semibold text-slate-700">
                        Recommendations for Next Term
                      </p>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                        {rep.recommendations}
                      </p>
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                    {rep.student_read_at ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Read {formatDayMonth(rep.student_read_at)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">
                        Click once you have reviewed your term report.
                      </span>
                    )}
                    {isUnread && (
                      <button
                        type="button"
                        disabled={savingAckKey === `report:${rep.id}`}
                        onClick={() => handleAcknowledgeReport(rep)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark as Read
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        ) : (
          /* General Teacher Notes */
          <section className="space-y-3">
            {notes.map((note) => {
              const refKey = `note:${note.id}`;
              const isEditingRef = editingReflectionKey === refKey;
              const isUnread = !note.student_read_at;
              return (
                <article
                  key={note.id}
                  className={`rounded-2xl bg-white p-5 ring-1 ${
                    isUnread ? 'ring-[#9B1C2E]/25' : 'ring-slate-900/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {note.term}
                      </span>
                      <span className="text-xs text-slate-400">
                        {formatShortDate(note.created_at)}
                      </span>
                    </div>
                    {isUnread && (
                      <span className="rounded-full bg-[#9B1C2E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#9B1C2E]">
                        New Note
                      </span>
                    )}
                  </div>
                  <h3 className="font-display mt-2 text-base font-bold text-slate-900">
                    {note.title}
                  </h3>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                    {note.body}
                  </p>

                  <div className="mt-4 border-t border-slate-100 pt-3">
                    {isEditingRef ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={reflectionDraft}
                          onChange={(e) => setReflectionDraft(e.target.value)}
                          placeholder="Write a short reply to your teacher..."
                          className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingReflectionKey(null)}
                            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingAckKey === refKey}
                            onClick={() => handleAcknowledgeNote(note, reflectionDraft)}
                            className="rounded-lg bg-[#9B1C2E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#821626]"
                          >
                            Save Reply
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-500">
                          {note.student_read_at ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Read {formatDayMonth(note.student_read_at)}
                              {note.student_reflection && (
                                <span className="font-normal text-slate-600">
                                  · &ldquo;{note.student_reflection}&rdquo;
                                </span>
                              )}
                            </span>
                          ) : (
                            <span>Click to confirm you have read this note.</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {settings.allowStudentReflection && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReflectionKey(refKey);
                                setReflectionDraft(note.student_reflection || '');
                              }}
                              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                            >
                              {note.student_reflection ? 'Edit Reply' : 'Reply'}
                            </button>
                          )}
                          {isUnread && (
                            <button
                              type="button"
                              disabled={savingAckKey === refKey}
                              onClick={() => handleAcknowledgeNote(note)}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Mark as Read
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* Privacy Footer */}
        <footer className="flex items-center justify-center gap-1.5 pt-4 text-center text-xs text-slate-400">
          <Lock className="h-3.5 w-3.5" />
          <span>
            Private student portal · Signed in as {student.name} ({student.student_code})
          </span>
        </footer>
      </main>

      {/* Change PIN Modal */}
      <Modal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        title="Change Personal PIN"
        subtitle="Keep your PIN private so only you can view your feedback."
      >
        <form onSubmit={handleChangePin} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Current PIN</label>
            <input
              type="password"
              required
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value)}
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              New PIN / Passcode (4–20 characters)
            </label>
            <input
              type="password"
              required
              minLength={4}
              maxLength={20}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Confirm New PIN</label>
            <input
              type="password"
              required
              minLength={4}
              maxLength={20}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPinModalOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPin}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
            >
              {savingPin ? 'Saving...' : 'Update PIN'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
