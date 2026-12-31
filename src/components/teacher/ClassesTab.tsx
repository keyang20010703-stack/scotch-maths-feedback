import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Edit3,
  FolderPlus,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';
import { api, type ClassDetailResponse } from '../../api';
import type { AssessmentType, ClassRecord, PublicSettings } from '../../types';
import { AssessmentTypeBadge, CohortBandBadge } from '../MasteryBadge';
import { Modal } from '../Modal';
import { formatPercent, formatScore, formatShortDate, getGradeBand, getScoreColorClass } from '../../utils/format';
import { formatZScore, getLastNameSortKey } from '../../utils/stats';

interface ClassesTabProps {
  assessments: import('../../types').TeacherAssessmentRow[];
  classes: ClassRecord[];
  settings: PublicSettings;
  openClassId: number | null;
  onOpenClass: (id: number | null) => void;
  onOpenAssessment: (assessmentId: number) => void;
  onCreateAssessmentForClass: (classId: number) => void;
  onOpenClassModal: (editing?: ClassRecord | null) => void;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export const ClassesTab: React.FC<ClassesTabProps> = ({
  classes, assessments,
  settings,
  openClassId,
  onOpenClass,
  onOpenAssessment,
  onCreateAssessmentForClass,
  onOpenClassModal,
  onRefresh,
  notify,
}) => {
  const [detail, setDetail] = useState<ClassDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [scope, setScope] = useState<'summative' | 'formative' | 'all'>('summative');
  const [sortBy, setSortBy] = useState<'rank' | 'lastName'>('rank');

  // Quick Bulk Import Students inside Class Hub
  const [importOpen, setImportOpen] = useState(false);
  const [importNames, setImportNames] = useState('');
  const [importing, setImporting] = useState(false);

  const loadClassDetail = useCallback(
    async (classId: number) => {
      setLoadingDetail(true);
      try {
        const res = await api.getClassDetail(classId);
        setDetail(res);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load class details.');
        onOpenClass(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [notify, onOpenClass]
  );

  useEffect(() => {
    if (openClassId !== null) {
      loadClassDetail(openClassId);
    } else {
      setDetail(null);
    }
  }, [openClassId, loadClassDetail]);

  const filteredAssessments = useMemo(() => {
    if (!detail) return [];
    if (scope === 'all') return detail.assessments;
    return detail.assessments.filter((a) => a.assessment_type === scope);
  }, [detail, scope]);

  const rankedStudents = useMemo(() => {
    if (!detail) return [];
    const withMetric = detail.students.map((s) => {
      const avg =
        scope === 'summative'
          ? s.summative_avg
          : scope === 'formative'
          ? s.formative_avg
          : s.all_avg;
      const z =
        scope === 'summative'
          ? s.summative_z
          : scope === 'formative'
          ? s.formative_z
          : s.all_z;
      const standing =
        scope === 'summative'
          ? s.summative_standing
          : scope === 'formative'
          ? s.formative_standing
          : s.all_standing;
      return { ...s, activeAvg: avg, activeZ: z, activeStanding: standing };
    });

    // Compute rank by activeAvg descending (ties share rank)
    const scoredSorted = [...withMetric]
      .filter((s) => s.activeAvg !== null)
      .sort((a, b) => (b.activeAvg ?? -1) - (a.activeAvg ?? -1));
    const rankMap = new Map<number, number>();
    scoredSorted.forEach((s, idx) => {
      if (idx > 0 && scoredSorted[idx - 1].activeAvg === s.activeAvg) {
        rankMap.set(s.id, rankMap.get(scoredSorted[idx - 1].id)!);
      } else {
        rankMap.set(s.id, idx + 1);
      }
    });

    const decorated = withMetric.map((s) => ({
      ...s,
      rank: rankMap.get(s.id) ?? null,
    }));

    if (sortBy === 'lastName') {
      return decorated.sort((a, b) =>
        getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name))
      );
    }
    return decorated.sort((a, b) => {
      if (a.activeAvg === null && b.activeAvg === null) {
        return getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name));
      }
      if (a.activeAvg === null) return 1;
      if (b.activeAvg === null) return -1;
      return b.activeAvg - a.activeAvg;
    });
  }, [detail, scope, sortBy]);

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const names = importNames
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (names.length === 0) return;

    setImporting(true);
    try {
      const res = await api.bulkImportStudents(detail.classInfo.id, names);
      notify('success', `Added ${res.count} student${res.count === 1 ? '' : 's'} to ${detail.classInfo.name}.`);
      setImportNames('');
      setImportOpen(false);
      await loadClassDetail(detail.classInfo.id);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteClass = async () => {
    if (!detail) return;
    if (
      !window.confirm(
        `Permanently delete "${detail.classInfo.name}" along with all students, assessments, and scores in it?`
      )
    ) {
      return;
    }
    try {
      await api.deleteClass(detail.classInfo.id);
      notify('success', `Deleted ${detail.classInfo.name}.`);
      onOpenClass(null);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not delete class.');
    }
  };

  // Class Detail Hub View
  if (openClassId !== null) {
    if (loadingDetail || !detail) {
      return (
        <div className="flex min-h-[280px] items-center justify-center rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
          <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      );
    }

    const activeStats = detail.summaryStats[scope];
    const currentClassRecord = classes.find((c) => c.id === detail.classInfo.id) ?? null;

    return (
      <div className="animate-fade-up space-y-5">
        {/* Class Header */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06] lg:flex-row lg:items-center">
          <div>
            <button
              type="button"
              onClick={() => onOpenClass(null)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-900"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              All Classes
            </button>
            <h2 className="font-display mt-1.5 text-xl font-bold text-slate-900">
              {detail.classInfo.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {detail.classInfo.year_level} · {detail.classInfo.term} · {detail.students.length} students ·{' '}
              {detail.assessments.length} assessments
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80"
            >
              <Upload className="h-3.5 w-3.5" />
              Add / Import Students
            </button>
            <button
              type="button"
              onClick={() => onCreateAssessmentForClass(detail.classInfo.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Assessment
            </button>
            {currentClassRecord && (
              <button
                type="button"
                onClick={() => onOpenClassModal(currentClassRecord)}
                className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="Edit class"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleDeleteClass}
              className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              title="Delete class"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summative / Formative / All Scope Tabs + Stats */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            {(
              [
                { id: 'summative', label: 'Summative (Counts)' },
                { id: 'formative', label: 'Formative' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  scope === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === 'rank' ? 'lastName' : 'rank'))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Sort: {sortBy === 'rank' ? 'Class Rank (High → Low)' : 'Last Name (A–Z)'}
          </button>
        </div>

        {/* Cohort Statistics Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
            <p className="text-[11px] font-medium text-slate-500">Class Mean</p>
            <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
              {formatPercent(activeStats.mean)}
            </p>
          </div>
          <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
            <p className="text-[11px] font-medium text-slate-500">Class Median (Q2)</p>
            <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
              {formatPercent(activeStats.median)}
            </p>
          </div>
          <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
            <p className="text-[11px] font-medium text-slate-500">Q1 / Q3</p>
            <p className="font-mono-num mt-0.5 text-base font-bold text-slate-800">
              {activeStats.q1 !== null ? `${activeStats.q1}% / ${activeStats.q3}%` : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
            <p className="text-[11px] font-medium text-emerald-700">Top 15% Cutoff</p>
            <p className="font-mono-num mt-0.5 text-base font-bold text-emerald-700">
              {activeStats.p85 !== null ? `≥ ${activeStats.p85}%` : '—'}
            </p>
          </div>
          <div className="col-span-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06] sm:col-span-1">
            <p className="text-[11px] font-medium text-rose-700">Bottom 15% Cutoff</p>
            <p className="font-mono-num mt-0.5 text-base font-bold text-rose-700">
              {activeStats.p15 !== null ? `≤ ${activeStats.p15}%` : '—'}
            </p>
          </div>
        </div>

        {/* Class Ranking Table */}
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#9B1C2E]" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Class Ranking ({scope === 'summative' ? 'Summative' : scope === 'formative' ? 'Formative' : 'All Assessments'})
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              {filteredAssessments.length} assessment{filteredAssessments.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-right">Average</th>
                  <th className="px-4 py-3">Band</th>
                  <th className="px-4 py-3 text-right">Mean Z</th>
                  {filteredAssessments.map((a) => (
                    <th key={a.id} className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenAssessment(a.id)}
                        className="max-w-[110px] truncate text-right font-semibold text-slate-600 hover:text-[#9B1C2E]"
                        title={`${a.title} (Out of ${a.max_score})`}
                      >
                        {a.title}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rankedStudents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5 + filteredAssessments.length}
                      className="px-5 py-10 text-center text-xs text-slate-400"
                    >
                      No students in this class yet. Click &ldquo;Add / Import Students&rdquo; above.
                    </td>
                  </tr>
                ) : (
                  rankedStudents.map((s) => {
                    const grade = settings.showGradeBands ? getGradeBand(s.activeAvg) : null;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="font-mono-num px-4 py-3 text-xs font-bold text-slate-500">
                          {s.rank !== null ? `#${s.rank}` : '—'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                        <td className="font-mono-num px-4 py-3 text-right">
                          <span className={`font-bold ${getScoreColorClass(s.activeAvg)}`}>
                            {formatPercent(s.activeAvg)}
                          </span>
                          {grade && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {grade}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <CohortBandBadge band={s.activeStanding.band} />
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-xs font-semibold text-slate-700">
                          {formatZScore(s.activeZ)}
                        </td>
                        {filteredAssessments.map((a) => {
                          const cell = s.scores[a.id];
                          return (
                            <td
                              key={a.id}
                              className="font-mono-num px-3 py-3 text-right text-xs"
                            >
                              {cell?.absent ? (
                                <span className="text-slate-400">Abs</span>
                              ) : cell?.pct !== null && cell?.pct !== undefined ? (
                                <span className={`font-semibold ${getScoreColorClass(cell.pct)}`}>
                                  {formatPercent(cell.pct)}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* All Assessments in This Class */}
        <div className="space-y-2.5">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Assessments in {detail.classInfo.name} ({filteredAssessments.length})
          </h3>
          {filteredAssessments.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-400 ring-1 ring-slate-900/[0.06]">
              No {scope === 'all' ? '' : `${scope} `}assessments recorded in this class yet.
            </div>
          ) : (
            filteredAssessments.map((a) => (
              <div
                key={a.id}
                onClick={() => onOpenAssessment(a.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onOpenAssessment(a.id);
                }}
                className="group flex flex-col justify-between gap-3 rounded-2xl bg-white p-4 transition ring-1 ring-slate-900/[0.06] hover:ring-[#9B1C2E]/35 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AssessmentTypeBadge type={a.assessment_type as AssessmentType} />
                    <span className="text-xs text-slate-500">
                      {a.category} · {formatShortDate(a.assessment_date)}
                    </span>
                    {a.question_count > 0 && (
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        {a.question_count} Questions Logged
                      </span>
                    )}
                  </div>
                  <p className="font-display mt-1 text-sm font-bold text-slate-900 group-hover:text-[#9B1C2E]">
                    {a.title}
                  </p>
                </div>

                <div className="flex items-center gap-5 text-xs">
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-slate-400">Mean</span>
                    <span className="font-mono-num font-bold text-slate-900">
                      {formatPercent(a.mean_pct)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-slate-400">Median</span>
                    <span className="font-mono-num font-bold text-slate-900">
                      {formatPercent(a.median_pct)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-slate-400">Max</span>
                    <span className="font-mono-num font-semibold text-slate-600">
                      /{formatScore(a.max_score)}
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-[#9B1C2E]" />
                </div>
              </div>
            ))
          )}
        </div>

        {/* Bulk Import Students Modal (Names Only) */}
        <Modal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          title={`Add Students to ${detail.classInfo.name}`}
          subtitle="Paste student names one per line (e.g. Liam Harrison or Harrison, Liam). No Student IDs needed."
        >
          <form onSubmit={handleBulkImport} className="space-y-4">
            <textarea
              rows={7}
              required
              value={importNames}
              onChange={(e) => setImportNames(e.target.value)}
              placeholder={'Liam Harrison\nOliver Chen\nJack Thompson\nPatel, Noah'}
              className="w-full rounded-xl bg-slate-50 p-3 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importing}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
              >
                {importing ? 'Adding...' : 'Add Students'}
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  const ordered=[...assessments].sort((a,b)=>b.assessment_date.localeCompare(a.assessment_date)||b.id-a.id);
  const pending=ordered.filter(a=>a.graded_count<a.total_students);
  const remaining=pending.reduce((n,a)=>n+a.total_students-a.graded_count,0);
  // All Classes Grid View
  return (
    <div className="animate-fade-up space-y-4">
      <section className="mark-hub">
       <div><small>TEACHER WORKSPACE · {settings.currentTerm}</small><h1>Marking overview</h1>
       <p>{remaining ? remaining+' outstanding '+(remaining===1?'entry':'entries')+' across '+pending.length+' '+(pending.length===1?'assessment':'assessments')+'.':'All current marks are up to date.'}</p>
       {pending.length>0&&<button onClick={()=>onOpenAssessment(pending[0].id)}>Continue marking →</button>}</div>
       <div className="queue"><small>{pending.length?'NEEDS ATTENTION':'RECENT ASSESSMENTS'}</small>
        {(pending.length?pending:ordered).slice(0,3).map(a=><button key={a.id} onClick={()=>onOpenAssessment(a.id)}><span>{a.class_name} · {a.title}</span><strong>{a.graded_count} / {a.total_students}</strong></button>)}
        {!ordered.length&&<p>Create an assessment to start marking.</p>}
       </div>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Your classes</h2>
          <p className="text-xs text-slate-500">
            Select a class to view rankings, summative/formative breakdown, and all assessments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenClassModal(null)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626]"
        >
          <FolderPlus className="h-4 w-4" />
          New Class
        </button>
      </div>

      {classes.length === 0 ? (
        <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
          <FolderPlus className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-slate-800">Create your first class</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Add as many classes as you teach (e.g. Year 7 Maths 7M1, Year 9 Methods 9M2), import student names in seconds, and track every Summative &amp; Formative assessment.
          </p>
          <button
            type="button"
            onClick={() => onOpenClassModal(null)}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#821626]"
          >
            <Plus className="h-4 w-4" />
            Create First Class
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {classes.map((cls) => (
            <div
              key={cls.id}
              onClick={() => onOpenClass(cls.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenClass(cls.id);
              }}
              className="group flex flex-col justify-between rounded-2xl bg-white p-5 transition ring-1 ring-slate-900/[0.06] hover:shadow-sm hover:ring-[#9B1C2E]/40"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    {cls.year_level} · {cls.term}
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#9B1C2E]" />
                </div>
                <h3 className="font-display mt-2.5 text-base font-bold text-slate-900 group-hover:text-[#9B1C2E]">
                  {cls.name}
                </h3>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    <strong className="font-mono-num text-slate-700">{cls.student_count}</strong> {cls.student_count===1?'student':'students'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ClipboardList className="h-3.5 w-3.5 text-slate-400" />
                    <strong className="font-mono-num text-slate-700">{cls.summative_count}</strong> Sum ·{' '}
                    <strong className="font-mono-num text-slate-700">{cls.formative_count}</strong> Form
                  </span>
                </div>
              </div>

              <div className="test-bars">{ordered.filter(a=>a.class_id===cls.id && a.mean_pct!==null).slice(0,4).reverse().map(a=>
                <div key={a.id} title={a.title+' · '+formatShortDate(a.assessment_date)}><span>{a.title}</span><meter aria-label={a.title} min={0} max={100} value={a.mean_pct??0}/><b>{formatPercent(a.mean_pct)}</b></div>)}</div>
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3.5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Summative Mean
                  </p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold text-slate-900">
                    {formatPercent(cls.summative_mean)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Summative Median
                  </p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold text-slate-900">
                    {formatPercent(cls.summative_median)}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
