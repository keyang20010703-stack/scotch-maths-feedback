import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  ClipboardList,
  FolderPlus,
  Plus,
  Search,
} from 'lucide-react';
import { api } from '../../api';
import type {
  AiStatus,
  AssessmentType,
  ClassRecord,
  CommentTemplate,
  PublicSettings,
  TeacherAssessmentRow,
} from '../../types';
import { AssessmentTypeBadge } from '../MasteryBadge';
import { Modal } from '../Modal';
import { AssessmentMarkingView } from './AssessmentMarkingView';
import { formatPercent, formatScore, formatShortDate } from '../../utils/format';

interface AssessmentsTabProps {
  classes: ClassRecord[];
  assessments: TeacherAssessmentRow[];
  templates: CommentTemplate[];
  settings: PublicSettings;
  ai: AiStatus;
  selectedClassId: number | 'all';
  openAssessmentId: number | null;
  pendingCreateClassId: number | null;
  onClearPendingCreate: () => void;
  onOpenAssessment: (id: number | null) => void;
  onOpenClassModal: () => void;
  onOpenClassHub: (classId: number) => void;
  onOpenSettings: () => void;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const CATEGORIES = [
  'Topic Test',
  'Quiz',
  'Mid-Term Exam',
  'End-of-Term Exam',
  'Assignment',
  'Investigation',
];

export const AssessmentsTab: React.FC<AssessmentsTabProps> = ({
  classes,
  assessments,
  templates,
  settings,
  ai,
  selectedClassId,
  openAssessmentId,
  pendingCreateClassId,
  onClearPendingCreate,
  onOpenAssessment,
  onOpenClassModal,
  onOpenClassHub,
  onOpenSettings,
  onRefresh,
  notify,
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | AssessmentType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Create / Edit Assessment Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState<TeacherAssessmentRow | null>(null);
  const [classId, setClassId] = useState<number>(classes[0]?.id ?? 0);
  const [title, setTitle] = useState('');
  const [assessmentType, setAssessmentType] = useState<AssessmentType>('summative');
  const [category, setCategory] = useState('Topic Test');
  const [assessmentDate, setAssessmentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [term, setTerm] = useState(settings.currentTerm);
  const [maxScore, setMaxScore] = useState('50');
  const [topicFocus, setTopicFocus] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const openCreateModal = React.useCallback(
    (forClassId?: number) => {
      setEditingAssessment(null);
      setClassId(
        forClassId ?? (selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0)
      );
      setTitle('');
      setAssessmentType('summative');
      setCategory('Topic Test');
      setAssessmentDate(new Date().toISOString().slice(0, 10));
      setTerm(settings.currentTerm);
      setMaxScore('50');
      setTopicFocus('');
      setDescription('');
      setModalOpen(true);
    },
    [classes, selectedClassId, settings.currentTerm]
  );

  React.useEffect(() => {
    if (pendingCreateClassId !== null) {
      openCreateModal(pendingCreateClassId);
      onClearPendingCreate();
    }
  }, [pendingCreateClassId, openCreateModal, onClearPendingCreate]);

  const openEditModal = (a: TeacherAssessmentRow) => {
    setEditingAssessment(a);
    setClassId(a.class_id);
    setTitle(a.title);
    setAssessmentType(a.assessment_type === 'formative' ? 'formative' : 'summative');
    setCategory(a.category);
    setAssessmentDate(a.assessment_date);
    setTerm(a.term);
    setMaxScore(String(a.max_score));
    setTopicFocus(a.topic_focus);
    setDescription(a.description);
    setModalOpen(true);
  };

  const filteredAssessments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assessments.filter((a) => {
      if (selectedClassId !== 'all' && a.class_id !== selectedClassId) return false;
      if (typeFilter !== 'all' && a.assessment_type !== typeFilter) return false;
      if (q) {
        return (
          a.title.toLowerCase().includes(q) ||
          a.topic_focus.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          a.class_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [assessments, selectedClassId, typeFilter, searchQuery]);

  // Group into distinct class tiles when viewing "All Classes"
  const groupedByClass = useMemo(() => {
    return classes.map((cls) => ({
      cls,
      items: filteredAssessments.filter((a) => a.class_id === cls.id),
    }));
  }, [classes, filteredAssessments]);

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxNum = Number(maxScore);
    if (!title.trim()) {
      notify('error', 'Enter an assessment title.');
      return;
    }
    if (!Number.isFinite(maxNum) || maxNum <= 0) {
      notify('error', 'Enter a valid max score.');
      return;
    }
    setSaving(true);
    try {
      if (editingAssessment) {
        await api.updateAssessment(editingAssessment.id, {
          title: title.trim(),
          assessmentType,
          category,
          assessmentDate,
          term: term.trim(),
          maxScore: maxNum,
          topicFocus: topicFocus.trim(),
          description: description.trim(),
        });
        notify('success', 'Assessment updated.');
        setModalOpen(false);
        await onRefresh();
      } else {
        const res = await api.createAssessment({
          classId,
          title: title.trim(),
          assessmentType,
          category,
          assessmentDate,
          term: term.trim(),
          maxScore: maxNum,
          topicFocus: topicFocus.trim(),
          description: description.trim(),
        });
        notify('success', 'Assessment created.');
        setModalOpen(false);
        await onRefresh();
        onOpenAssessment(res.id);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save assessment.');
    } finally {
      setSaving(false);
    }
  };

  const renderAssessmentRow = (a: TeacherAssessmentRow) => (
    <div
      key={a.id}
      onClick={() => onOpenAssessment(a.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenAssessment(a.id);
        }
      }}
      className="group flex flex-col justify-between gap-3 rounded-xl bg-slate-50/70 p-3.5 transition ring-1 ring-slate-200/70 hover:bg-white hover:ring-[#9B1C2E]/40 sm:flex-row sm:items-center sm:px-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <AssessmentTypeBadge type={a.assessment_type} />
          <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200/70">
            {a.category}
          </span>
          <span className="text-[11px] text-slate-400">{formatShortDate(a.assessment_date)}</span>
          {a.question_count > 0 && (
            <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
              {a.question_count}Q Breakdown
            </span>
          )}
        </div>
        <h4 className="font-display mt-1.5 text-sm font-bold text-slate-900 group-hover:text-[#9B1C2E]">
          {a.title}
        </h4>
        {a.topic_focus && <p className="mt-0.5 truncate text-xs text-slate-500">{a.topic_focus}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs">
        <div className="text-left sm:text-right">
          <span className="block text-[10px] uppercase text-slate-400">Graded</span>
          <span className="font-mono-num font-bold text-slate-800">
            {a.graded_count}/{a.total_students}
          </span>
        </div>
        <div className="text-left sm:text-right">
          <span className="block text-[10px] uppercase text-slate-400">Mean</span>
          <span className="font-mono-num font-bold text-slate-900">{formatPercent(a.mean_pct)}</span>
        </div>
        <div className="text-left sm:text-right">
          <span className="block text-[10px] uppercase text-slate-400">Median</span>
          <span className="font-mono-num font-bold text-slate-900">
            {formatPercent(a.median_pct)}
          </span>
        </div>
        <div className="text-left sm:text-right">
          <span className="block text-[10px] uppercase text-slate-400">Max</span>
          <span className="font-mono-num font-semibold text-slate-500">
            /{formatScore(a.max_score)}
          </span>
        </div>
        <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#9B1C2E]" />
      </div>
    </div>
  );

  return (
    <>
      {openAssessmentId !== null ? (
        <AssessmentMarkingView
          assessmentId={openAssessmentId}
          templates={templates}
          settings={settings}
          ai={ai}
          onOpenSettings={onOpenSettings}
          onBack={() => onOpenAssessment(null)}
          onEditAssessment={(a) => openEditModal(a)}
          onDeleted={async () => {
            onOpenAssessment(null);
            await onRefresh();
          }}
          onChanged={onRefresh}
          notify={notify}
        />
      ) : (
        <div className="animate-fade-up space-y-4">
          {/* Toolbar */}
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'summative', label: 'Summative' },
                    { id: 'formative', label: 'Formative' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setTypeFilter(st.id)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      typeFilter === st.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search assessments..."
                  className="w-52 rounded-xl bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 ring-1 ring-slate-200/90 placeholder:text-slate-400 focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenClassModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-50"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New Class
              </button>
              <button
                type="button"
                onClick={() => openCreateModal()}
                disabled={classes.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                New Assessment
              </button>
            </div>
          </div>

          {classes.length === 0 ? (
            <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
              <FolderPlus className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-800">
                Create your first class to begin
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Add a class (e.g. Year 8 Maths 8M2) first, then add students and assessments.
              </p>
              <button
                type="button"
                onClick={onOpenClassModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Create First Class
              </button>
            </div>
          ) : selectedClassId === 'all' ? (
            /* Class-separated Tiles under All Classes */
            <div className="space-y-4">
              {groupedByClass.map(({ cls, items }) => (
                <section
                  key={cls.id}
                  className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]"
                >
                  <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <button
                      type="button"
                      onClick={() => onOpenClassHub(cls.id)}
                      className="text-left group"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-slate-900 group-hover:text-[#9B1C2E]">
                          {cls.name}
                        </h3>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {cls.year_level} · {cls.student_count} students
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Summative Mean: <strong className="font-mono-num text-slate-600">{formatPercent(cls.summative_mean)}</strong> ·
                        Median: <strong className="font-mono-num text-slate-600">{formatPercent(cls.summative_median)}</strong>
                      </p>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenClassHub(cls.id)}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Class Ranking
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreateModal(cls.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                        Add Assessment
                      </button>
                    </div>
                  </div>

                  {items.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">
                      No matching assessments in {cls.name} yet.
                    </p>
                  ) : (
                    <div className="space-y-2">{items.map(renderAssessmentRow)}</div>
                  )}
                </section>
              ))}
            </div>
          ) : filteredAssessments.length === 0 ? (
            <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
              <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">No assessments yet</p>
              <button
                type="button"
                onClick={() => openCreateModal(selectedClassId)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Assessment
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]">
              <div className="space-y-2">{filteredAssessments.map(renderAssessmentRow)}</div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Assessment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingAssessment ? 'Edit Assessment' : 'New Assessment'}
        subtitle="Choose Summative (counts toward grade/ranking) or Formative (practice/diagnostic)."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveAssessment} className="space-y-4">
          {/* Summative vs Formative Toggle */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              Assessment Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: 'summative' as const,
                    title: 'Summative',
                    desc: 'Counts toward grade & class ranking',
                  },
                  {
                    id: 'formative' as const,
                    title: 'Formative',
                    desc: 'Diagnostic / practice (tracked separately)',
                  },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAssessmentType(opt.id)}
                  className={`rounded-xl p-3 text-left transition ring-1 ${
                    assessmentType === opt.id
                      ? opt.id === 'summative'
                        ? 'bg-[#9B1C2E]/[0.06] ring-[#9B1C2E]'
                        : 'bg-sky-50 ring-sky-500'
                      : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span className="block text-xs font-bold text-slate-900">{opt.title}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Topic Test 2: Linear Equations"
              className="w-full rounded-xl bg-slate-50 px-3.5 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Class</label>
              <select
                value={classId}
                disabled={Boolean(editingAssessment)}
                onChange={(e) => setClassId(Number(e.target.value))}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none disabled:opacity-60"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Max Score</label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="1000"
                required
                value={maxScore}
                onChange={(e) => setMaxScore(e.target.value)}
                className="font-mono-num w-full rounded-xl bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Date</label>
              <input
                type="date"
                required
                value={assessmentDate}
                onChange={(e) => setAssessmentDate(e.target.value)}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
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
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Topic Focus (optional)
            </label>
            <input
              type="text"
              value={topicFocus}
              onChange={(e) => setTopicFocus(e.target.value)}
              placeholder="e.g. Expanding brackets, factorising & solving linear equations"
              className="w-full rounded-xl bg-slate-50 px-3.5 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingAssessment ? 'Save Changes' : 'Create & Open'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
};
