import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { CommentTemplate } from '../../types';
import { Modal } from '../Modal';

interface TemplatesTabProps {
  templates: CommentTemplate[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export const TemplatesTab: React.FC<TemplatesTabProps> = ({ templates, onRefresh, notify }) => {
  const [filter, setFilter] = useState<'all' | 'comment' | 'strengths' | 'next_steps'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CommentTemplate | null>(null);
  const [label, setLabel] = useState('');
  const [body, setBody] = useState('');
  const [targetField, setTargetField] = useState<'comment' | 'strengths' | 'next_steps'>('comment');
  const [category, setCategory] = useState('General');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'all') return templates;
    return templates.filter((t) => t.target_field === filter);
  }, [templates, filter]);

  const openCreate = () => {
    setEditing(null);
    setLabel('');
    setBody('');
    setTargetField(filter === 'all' ? 'comment' : filter);
    setCategory('General');
    setModalOpen(true);
  };

  const openEdit = (t: CommentTemplate) => {
    setEditing(t);
    setLabel(t.label);
    setBody(t.body);
    setTargetField(t.target_field);
    setCategory(t.category);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !body.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await api.updateTemplate(editing.id, {
          label: label.trim(),
          body: body.trim(),
          targetField,
          category: category.trim() || 'General',
        });
        notify('success', 'Comment snippet updated.');
      } else {
        await api.createTemplate({
          label: label.trim(),
          body: body.trim(),
          targetField,
          category: category.trim() || 'General',
        });
        notify('success', 'Added to Comment Bank.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (t: CommentTemplate) => {
    if (!window.confirm(`Delete snippet "${t.label}"?`)) return;
    try {
      await api.deleteTemplate(t.id);
      await onRefresh();
      notify('success', 'Snippet removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const targetMeta = {
    comment: { label: 'Feedback', badge: 'bg-[#9B1C2E]/10 text-[#9B1C2E]' },
    strengths: { label: 'What Went Well', badge: 'bg-emerald-50 text-emerald-700' },
    next_steps: { label: 'Next Steps', badge: 'bg-amber-50 text-amber-800' },
  };

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            {[
              { id: 'all' as const, label: 'All' },
              { id: 'comment' as const, label: 'Feedback' },
              { id: 'strengths' as const, label: 'Strengths' },
              { id: 'next_steps' as const, label: 'Next Steps' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626]"
        >
          <Plus className="h-4 w-4" />
          New Comment Snippet
        </button>
      </div>

      <p className="text-xs text-slate-500">
        Reusable Maths feedback snippets appear as 1-click chips while marking assessments.
      </p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((t) => {
          const meta = targetMeta[t.target_field];
          return (
            <div
              key={t.id}
              className="flex flex-col justify-between rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                      {meta.label}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                      {t.category}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(t)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      title="Edit"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(t)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <h3 className="mt-2 text-sm font-bold text-slate-900">{t.label}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.body}</p>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Comment Snippet' : 'New Comment Snippet'}
        subtitle="Click to insert into student feedback when marking."
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Short Chip Label</label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Check negative signs"
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Inserts Into</label>
              <select
                value={targetField}
                onChange={(e) =>
                  setTargetField(e.target.value as 'comment' | 'strengths' | 'next_steps')
                }
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              >
                <option value="comment">Teacher Feedback</option>
                <option value="strengths">What Went Well</option>
                <option value="next_steps">Focus for Next Time</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Topic / Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Algebra, Exam Technique..."
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Full Comment Text</label>
            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the reusable feedback sentence..."
              className="w-full rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
            >
              {targetField === 'strengths' ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : targetField === 'next_steps' ? (
                <Target className="h-3.5 w-3.5" />
              ) : null}
              {saving ? 'Saving...' : 'Save Snippet'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
