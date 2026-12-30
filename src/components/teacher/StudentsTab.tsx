import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  KeyRound,
  MessageSquarePlus,
  Search,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { api, type StudentProfileResponse } from '../../api';
import type { ClassRecord, PublicSettings, TeacherStudentRow } from '../../types';
import { MasteryBadge, PublishBadge } from '../MasteryBadge';
import { Modal } from '../Modal';
import { ProgressChart } from '../ProgressChart';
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

interface StudentsTabProps {
  classes: ClassRecord[];
  students: TeacherStudentRow[];
  settings: PublicSettings;
  selectedClassId: number | 'all';
  onOpenAssessment: (assessmentId: number) => void;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

export const StudentsTab: React.FC<StudentsTabProps> = ({
  classes,
  students,
  settings,
  selectedClassId,
  onOpenAssessment,
  onRefresh,
  notify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  // Student Profile Modal
  const [profile, setProfile] = useState<StudentProfileResponse | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // New General Note inside Profile
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  // Add Student Modal
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newClassId, setNewClassId] = useState<number>(classes[0]?.id ?? 0);
  const [newCode, setNewCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [createdCreds, setCreatedCreds] = useState<
    Array<{ name: string; student_code: string; pin: string }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  // Bulk Import Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkClassId, setBulkClassId] = useState<number>(classes[0]?.id ?? 0);
  const [bulkText, setBulkText] = useState('');

  // Manage Classes Modal
  const [classesOpen, setClassesOpen] = useState(false);
  const [clsName, setClsName] = useState('');
  const [clsYear, setClsYear] = useState('Year 7');
  const [clsTerm, setClsTerm] = useState(settings.currentTerm);

  // Reset PIN Modal
  const [resetTarget, setResetTarget] = useState<{ id: number; name: string; code: string } | null>(null);
  const [customResetPin, setCustomResetPin] = useState('');
  const [resetResultPin, setResetResultPin] = useState<string | null>(null);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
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

  const openProfile = async (studentId: number) => {
    setProfileOpen(true);
    setLoadingProfile(true);
    setNoteTitle('');
    setNoteBody('');
    try {
      const res = await api.getStudentProfile(studentId);
      setProfile(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load student profile.');
      setProfileOpen(false);
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !noteTitle.trim() || !noteBody.trim()) return;
    setAddingNote(true);
    try {
      await api.createStudentNote(profile.student.id, {
        title: noteTitle.trim(),
        body: noteBody.trim(),
        term: settings.currentTerm,
        published: true,
      });
      notify('success', `Private note sent to ${profile.student.name}`);
      setNoteTitle('');
      setNoteBody('');
      const refreshed = await api.getStudentProfile(profile.student.id);
      setProfile(refreshed);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not add note.');
    } finally {
      setAddingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: number) => {
    if (!profile || !window.confirm('Delete this note?')) return;
    try {
      await api.deleteNote(noteId);
      const refreshed = await api.getStudentProfile(profile.student.id);
      setProfile(refreshed);
      await onRefresh();
      notify('success', 'Note deleted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.createStudent({
        classId: newClassId,
        name: newName.trim(),
        studentCode: newCode.trim() || undefined,
        pin: newPin.trim() || undefined,
      });
      setCreatedCreds([res.student]);
      setNewName('');
      setNewCode('');
      setNewPin('');
      await onRefresh();
      notify('success', `Added ${res.student.name} (${res.student.student_code})`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create student.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      notify('error', 'Paste at least one student name.');
      return;
    }
    const rows = lines.map((line) => {
      const parts = line.split(/[,\t]/).map((p) => p.trim());
      return {
        name: parts[0],
        studentCode: parts[1] || undefined,
        pin: parts[2] || undefined,
      };
    });

    setSubmitting(true);
    try {
      const res = await api.bulkImportStudents(bulkClassId, rows);
      setCreatedCreds(res.created);
      setBulkText('');
      await onRefresh();
      notify(
        'success',
        `Imported ${res.created.length} student${res.created.length === 1 ? '' : 's'}${
          res.skipped.length ? ` (${res.skipped.length} skipped)` : ''
        }.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsName.trim()) return;
    setSubmitting(true);
    try {
      await api.createClass({ name: clsName.trim(), yearLevel: clsYear, term: clsTerm.trim() });
      setClsName('');
      await onRefresh();
      notify('success', 'Class added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create class.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveClass = async (cls: ClassRecord) => {
    if (!window.confirm(`Archive "${cls.name}"? It will be hidden from active views.`)) return;
    try {
      await api.updateClass(cls.id, { archived: true });
      await onRefresh();
      notify('success', `Archived ${cls.name}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not archive class.');
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSubmitting(true);
    try {
      const res = await api.resetStudentPin(resetTarget.id, customResetPin.trim() || undefined);
      setResetResultPin(res.pin);
      notify('success', `PIN reset for ${resetTarget.name}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStudent = async (s: TeacherStudentRow) => {
    if (!window.confirm(`Permanently delete ${s.name} and all their scores/feedback?`)) return;
    try {
      await api.deleteStudent(s.id);
      await onRefresh();
      notify('success', `Removed ${s.name}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const downloadCredsCsv = (creds: Array<{ name: string; student_code: string; pin: string }>) => {
    downloadCsv(
      'student-login-slips.csv',
      ['Student Name', 'Student Code', 'Temporary PIN'],
      creds.map((c) => [c.name, c.student_code, c.pin])
    );
  };

  const profileChartPoints = useMemo(() => {
    if (!profile) return [];
    return [...profile.results]
      .filter((r) => !r.absent && r.score !== null)
      .reverse()
      .map((r) => ({
        label: r.title,
        date: r.assessment_date,
        percentage: calcPercentage(r.score, r.max_score) ?? 0,
      }));
  }, [profile]);

  return (
    <div className="animate-fade-up space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student or code..."
            className="w-60 rounded-xl bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 ring-1 ring-slate-200/90 placeholder:text-slate-400 focus:ring-[#9B1C2E] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setClassesOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Classes ({classes.length})
          </button>
          <button
            type="button"
            disabled={classes.length === 0}
            onClick={() => {
              setBulkClassId(selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0);
              setCreatedCreds([]);
              setBulkOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Bulk Import
          </button>
          <button
            type="button"
            disabled={classes.length === 0}
            onClick={() => {
              setNewClassId(selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0);
              setCreatedCreds([]);
              setAddStudentOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Student
          </button>
        </div>
      </div>

      {/* Empty-state helper when teacher has not created any classes yet */}
      {classes.length === 0 ? (
        <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
          <FolderPlus className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">No classes added yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Create your first class (e.g. Year 7 Maths 7M1), then add students individually or via Bulk Import.
          </p>
          <button
            type="button"
            onClick={() => setClassesOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Create First Class
          </button>
        </div>
      ) : (
        /* Students Table */
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Student</th>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3 text-right">Graded</th>
                <th className="px-4 py-3 text-right">Average</th>
                <th className="px-4 py-3 text-right">Unread</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-400">
                    No students match this filter.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => {
                  const grade = settings.showGradeBands ? getGradeBand(s.avg_percentage) : null;
                  return (
                    <tr
                      key={s.id}
                      onClick={() => openProfile(s.id)}
                      className="cursor-pointer transition hover:bg-slate-50/80"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        <div className="font-mono-num text-[11px] text-slate-400">
                          {s.student_code}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          {s.class_name}
                        </span>
                      </td>
                      <td className="font-mono-num px-4 py-3 text-right text-xs font-semibold text-slate-700">
                        {s.graded_count}
                      </td>
                      <td className="font-mono-num px-4 py-3 text-right">
                        <span className={`text-sm font-bold ${getScoreColorClass(s.avg_percentage)}`}>
                          {formatPercent(s.avg_percentage)}
                        </span>
                        {grade && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {grade}
                          </span>
                        )}
                      </td>
                      <td className="font-mono-num px-4 py-3 text-right text-xs">
                        {s.unread_count > 0 ? (
                          <span className="rounded-full bg-[#9B1C2E]/10 px-2 py-0.5 font-semibold text-[#9B1C2E]">
                            {s.unread_count}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td
                        className="px-5 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget({ id: s.id, name: s.name, code: s.student_code });
                              setCustomResetPin('');
                              setResetResultPin(null);
                            }}
                            title="Reset student PIN"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(s)}
                            title="Delete student"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Individual Student Profile Modal */}
      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title={profile ? profile.student.name : 'Student Profile'}
        subtitle={
          profile
            ? `${profile.student.class_name} · Code: ${profile.student.student_code}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {loadingProfile || !profile ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading student record...</p>
        ) : (
          <div className="space-y-5">
            {profileChartPoints.length >= 2 && (
              <div className="rounded-xl bg-slate-50/70 p-4 ring-1 ring-slate-200/60">
                <p className="mb-2 text-xs font-bold text-slate-700">Score Trend</p>
                <ProgressChart points={profileChartPoints} />
              </div>
            )}

            {/* Assessment History */}
            <div>
              <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Assessment History ({profile.results.length})
              </h4>
              {profile.results.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-400">
                  No recorded assessment scores yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {profile.results.map((r) => {
                    const pct = r.absent ? null : calcPercentage(r.score, r.max_score);
                    return (
                      <div
                        key={r.entry_id}
                        className="rounded-xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/70"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900">{r.title}</span>
                              <PublishBadge published={r.published === 1} />
                              <MasteryBadge level={r.mastery_level} />
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {r.category} · {formatShortDate(r.assessment_date)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            {r.absent ? (
                              <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-semibold text-slate-600">
                                Absent
                              </span>
                            ) : (
                              <span className={`font-mono-num text-sm font-bold ${getScoreColorClass(pct)}`}>
                                {formatScore(r.score)}/{formatScore(r.max_score)} ({formatPercent(pct)})
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setProfileOpen(false);
                                onOpenAssessment(r.assessment_id);
                              }}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-[#9B1C2E]"
                              title="Open in assessment marking view"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {r.comment && (
                          <p className="mt-2 text-xs leading-relaxed text-slate-700">{r.comment}</p>
                        )}
                        {r.student_read_at && (
                          <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Read {formatDayMonth(r.student_read_at)}
                            {r.student_reflection && (
                              <span className="font-normal text-slate-600">
                                · &ldquo;{r.student_reflection}&rdquo;
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Private General Notes */}
            <div className="border-t border-slate-100 pt-4">
              <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Private Progress Notes ({profile.notes.length})
              </h4>

              <form onSubmit={handleAddNote} className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70">
                <input
                  type="text"
                  required
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title (e.g. Mid-Term Progress Check-in)"
                  className="w-full rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-900 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
                />
                <textarea
                  rows={2}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder={`Write a private note visible only to ${profile.student.name.split(' ')[0]}...`}
                  className="w-full rounded-lg bg-white px-3 py-1.5 text-xs text-slate-900 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingNote}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {addingNote ? 'Sending...' : 'Send Private Note'}
                  </button>
                </div>
              </form>

              {profile.notes.length > 0 && (
                <div className="space-y-2">
                  {profile.notes.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-start justify-between gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200/80"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">{n.title}</p>
                        <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{n.body}</p>
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          {formatShortDate(n.created_at)}
                          {n.student_read_at && (
                            <span className="ml-2 text-emerald-600">
                              · Read {formatDayMonth(n.student_read_at)}
                            </span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Add Student Modal */}
      <Modal
        open={addStudentOpen}
        onClose={() => setAddStudentOpen(false)}
        title="Add Student"
        subtitle="Creates a private student account with a unique Student Code & PIN."
      >
        {createdCreds.length > 0 ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
              <p className="text-xs font-bold text-emerald-800">Account Created — Save Login Details</p>
              <div className="mt-2 space-y-1 text-xs text-emerald-950">
                <p>
                  Name: <strong>{createdCreds[0].name}</strong>
                </p>
                <p className="font-mono-num">
                  Student Code: <strong>{createdCreds[0].student_code}</strong>
                </p>
                <p className="font-mono-num">
                  Personal PIN: <strong>{createdCreds[0].pin}</strong>
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `${createdCreds[0].name} — Code: ${createdCreds[0].student_code}, PIN: ${createdCreds[0].pin}`
                  );
                  notify('success', 'Copied login details.');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => setCreatedCreds([])}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                Add Another
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateStudent} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Class</label>
              <select
                value={newClassId}
                onChange={(e) => setNewClassId(Number(e.target.value))}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Charlie Mitchell"
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Student Code (optional)
                </label>
                <input
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="Auto (e.g. SC712)"
                  className="font-mono-num w-full rounded-xl bg-slate-50 px-3 py-2 text-xs uppercase ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Initial PIN (optional)
                </label>
                <input
                  type="text"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Auto 4-digit"
                  className="font-mono-num w-full rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddStudentOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                {submitting ? 'Creating...' : 'Create Account'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Bulk Import Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Import Students"
        subtitle="Paste one student per line (Name, optional Code, optional PIN). Unique PINs are auto-generated."
        maxWidthClass="max-w-lg"
      >
        {createdCreds.length > 0 ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200">
              <span className="text-xs font-bold text-emerald-800">
                Created {createdCreds.length} private accounts
              </span>
              <button
                type="button"
                onClick={() => downloadCredsCsv(createdCreds)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Login Slips CSV
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">PIN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {createdCreds.map((c) => (
                    <tr key={c.student_code}>
                      <td className="px-3 py-2 font-medium text-slate-800">{c.name}</td>
                      <td className="font-mono-num px-3 py-2 font-semibold">{c.student_code}</td>
                      <td className="font-mono-num px-3 py-2 font-bold text-[#9B1C2E]">{c.pin}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBulkImport} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Target Class</label>
              <select
                value={bulkClassId}
                onChange={(e) => setBulkClassId(Number(e.target.value))}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Student List (one per line)
              </label>
              <textarea
                rows={6}
                required
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'Charlie Mitchell\nMax Campbell, SC709\nHugo Zhang, SC710, 4821'}
                className="font-mono-num w-full rounded-xl bg-slate-50 p-3 text-xs ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                {submitting ? 'Importing...' : 'Import & Generate PINs'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manage Classes Modal */}
      <Modal
        open={classesOpen}
        onClose={() => setClassesOpen(false)}
        title="Manage Classes"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateClass} className="space-y-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
            <p className="text-xs font-bold text-slate-700">Add a New Class</p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="e.g. Year 10 Maths (10M1)"
                className="rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
              />
              <select
                value={clsYear}
                onChange={(e) => setClsYear(e.target.value)}
                className="rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
              >
                {['Year 7', 'Year 8', 'Year 9', 'Year 10', 'Year 11', 'Year 12'].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={clsTerm}
                onChange={(e) => setClsTerm(e.target.value)}
                placeholder="Term 1, 2026"
                className="flex-1 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Add Class
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
            {classes.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">
                No classes created yet. Add your first class above.
              </p>
            ) : (
              classes.map((c) => (
                <div key={c.id} className="flex items-center justify-between px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    <p className="text-slate-400">
                      {c.term} · {c.student_count ?? 0} students · {c.assessment_count ?? 0} assessments
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleArchiveClass(c)}
                    className="rounded-lg px-2.5 py-1 font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    Archive
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Reset Student PIN Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `Reset PIN — ${resetTarget.name}` : 'Reset PIN'}
        subtitle={resetTarget ? `Student Code: ${resetTarget.code}` : undefined}
      >
        {resetResultPin ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 p-4 text-center ring-1 ring-emerald-200">
              <p className="text-xs font-medium text-emerald-800">New Personal PIN</p>
              <p className="font-mono-num mt-1 text-2xl font-bold tracking-widest text-emerald-950">
                {resetResultPin}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700">
                Any older sessions for this student have been signed out automatically.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `${resetTarget?.name} — Code: ${resetTarget?.code}, PIN: ${resetResultPin}`
                  );
                  notify('success', 'Copied to clipboard.');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                <Check className="h-3.5 w-3.5" />
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetPin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Custom PIN (leave blank to auto-generate a random 4-digit PIN)
              </label>
              <input
                type="text"
                value={customResetPin}
                onChange={(e) => setCustomResetPin(e.target.value)}
                placeholder="Auto-generate 4 digits"
                className="font-mono-num w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                {submitting ? 'Resetting...' : 'Reset PIN'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
