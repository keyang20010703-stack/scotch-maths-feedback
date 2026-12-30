import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  Plus,
  Search,
} from 'lucide-react';
import { api } from '../../api';
import type {
  AiStatus,
  ClassRecord,
  CommentTemplate,
  PublicSettings,
  TeacherAssessmentRow,
} from '../../types';
import { Modal } from '../Modal';
import { PublishBadge } from '../MasteryBadge';
import { AssessmentMarkingView } from './AssessmentMarkingView';
import { formatPercent, formatScore, formatShortDate } from '../../utils/format';

interface AssessmentsTabProps {
  classes: ClassRecord[];
  assessments: TeacherAssessmentRow[];
  templates: CommentTemplate[];
  settings: PublicSettings;
  ai: AiStatus;
  onOpenSettings: () => void;
  onOpenStudents: () => void;
  selectedClassId: number | 'all';
  openAssessmentId: number | null;
  onOpenAssessment: (id: number | null) => void;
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
  onOpenSettings,
  onOpenStudents,
  selectedClassId,
  openAssessmentId,
  onOpenAssessment,
  onRefresh,
  notify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Create / Edit Assessment Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState<TeacherAssessmentRow | null>(null);
  const [classId, setClassId] = useState<number>(classes[0]?.id ?? 0);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Topic Test');
  const [assessmentDate, setAssessmentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [term, setTerm] = useState(settings.currentTerm);
  const [maxScore, setMaxScore] = useState('50');
  const [topicFocus, setTopicFocus] = useState('');
  const [description, setDescription] = useState('');
  const [published, setPublished] = useState(false);
  const [saving, setSaving] = useState(false);

  const filteredAssessments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assessments.filter((a) => {
      if (selectedClassId !== 'all' && a.class_id !== selectedClassId) return false;
      if (statusFilter === 'published' && a.published !== 1) return false;
      if (statusFilter === 'draft' && a.published !== 0) return false;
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
  }, [assessments, selectedClassId, statusFilter, searchQuery]);

  const openCreateModal = () => {
    setEditingAssessment(null);
    setClassId(selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0);
    setTitle('');
    setCategory('Topic Test');
    setAssessmentDate(new Date().toISOString().slice(0, 10));
    setTerm(settings.currentTerm);
    setMaxScore('50');
    setTopicFocus('');
    setDescription('');
    setPublished(false);
    setModalOpen(true);
  };

  const openEditModal = (a: TeacherAssessmentRow) => {
    setEditingAssessment(a);
    setClassId(a.class_id);
    setTitle(a.title);
    setCategory(a.category);
    setAssessmentDate(a.assessment_date);
    setTerm(a.term);
    setMaxScore(String(a.max_score));
    setTopicFocus(a.topic_focus);
    setDescription(a.description);
    setPublished(a.published === 1);
    setModalOpen(true);
  };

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
          category,
          assessmentDate,
          term: term.trim(),
          maxScore: maxNum,
          topicFocus: topicFocus.trim(),
          description: description.trim(),
          published,
        });
        notify('success', 'Assessment updated.');
        setModalOpen(false);
        await onRefresh();
      } else {
        const res = await api.createAssessment({
          classId,
          title: title.trim(),
          category,
          assessmentDate,
          term: term.trim(),
          maxScore: maxNum,
          topicFocus: topicFocus.trim(),
          description: description.trim(),
          published,
        });
        notify('success', 'Assessment created — ready to record scores & feedback.');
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

  const handleQuickTogglePublish = async (e: React.MouseEvent, a: TeacherAssessmentRow) => {
    e.stopPropagation();
    const next = a.published !== 1;
    try {
      await api.updateAssessment(a.id, { published: next });
      notify('success', next ? `Published "${a.title}"` : `Moved "${a.title}" to Draft`);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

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
                {(['all', 'published', 'draft'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition ${
                      statusFilter === st
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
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

            <button
              type="button"
              onClick={openCreateModal}
              disabled={classes.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              New Assessment
            </button>
          </div>

          {/* Assessment Cards */}
          {classes.length === 0 ? (
            <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
              <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                Start by creating your first class
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Add your classes and students first, then create assessments to record scores and private feedback.
              </p>
              <button
                type="button"
                onClick={onOpenStudents}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <Plus className="h-3.5 w-3.5" />
                Set Up Classes &amp; Students
              </button>
            </div>
          ) : filteredAssessments.length === 0 ? (
            <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
              <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">No assessments yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Create an exam, quiz, or topic test to record scores and share private student feedback.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <Plus className="h-3.5 w-3.5" />
                Create First Assessment
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAssessments.map((a) => (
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
                  className="group flex flex-col justify-between gap-4 rounded-2xl bg-white p-4 transition ring-1 ring-slate-900/[0.06] hover:ring-[#9B1C2E]/35 sm:flex-row sm:items-center sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <PublishBadge published={a.published === 1} />
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {a.class_name}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {a.category} · {formatShortDate(a.assessment_date)}
                      </span>
                    </div>
                    <h3 className="font-display mt-1.5 text-base font-bold text-slate-900 transition group-hover:text-[#9B1C2E]">
                      {a.title}
                    </h3>
                    {a.topic_focus && (
                      <p className="mt-0.5 truncate text-xs text-slate-500">{a.topic_focus}</p>
                    )}
                  </div>

                  {/* Quick Metrics */}
                  <div className="flex flex-wrap items-center gap-4 sm:gap-5">
                    <div className="text-left sm:text-right">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Graded
                      </p>
                      <p className="font-mono-num text-sm font-bold text-slate-900">
                        {a.graded_count}/{a.total_students}
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Class Avg
                      </p>
                      <p className="font-mono-num text-sm font-bold text-slate-900">
                        {formatPercent(a.avg_percentage)}
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Max
                      </p>
                      <p className="font-mono-num text-sm font-semibold text-slate-600">
                        /{formatScore(a.max_score)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => handleQuickTogglePublish(e, a)}
                        title={a.published === 1 ? 'Move to Draft' : 'Publish to Students'}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                      >
                        {a.published === 1 ? (
                          <Eye className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <EyeOff className="h-4 w-4" />
                        )}
                      </button>
                      <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#9B1C2E]" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Assessment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingAssessment ? 'Edit Assessment' : 'New Assessment'}
        subtitle="Set up an exam or test, then record scores & individual feedback."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveAssessment} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Topic Test 3: Linear Graphs"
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

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[#9B1C2E]"
            />
            <div>
              <span className="block text-xs font-semibold text-slate-800">
                Publish immediately to students
              </span>
              <span className="block text-[11px] text-slate-500">
                Leave unchecked to keep as a Draft while marking — you can publish in 1 click when ready.
              </span>
            </div>
          </label>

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
              {saving ? 'Saving...' : editingAssessment ? 'Save Changes' : 'Create & Mark'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
};
