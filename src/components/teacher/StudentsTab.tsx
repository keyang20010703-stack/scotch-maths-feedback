import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ExternalLink,
  FolderPlus,
  MessageSquarePlus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { api, type StudentProfileResponse } from '../../api';
import type { ClassRecord, PublicSettings, TeacherStudentRow } from '../../types';
import { AssessmentTypeBadge, CohortBandBadge, MasteryBadge } from '../MasteryBadge';
import { Modal } from '../Modal';
import { ProgressChart } from '../ProgressChart';
import {
  calcPercentage,
  formatPercent,
  formatScore,
  formatShortDate,
  getGradeBand,
  getScoreColorClass,
} from '../../utils/format';
import { formatZScore, getLastNameSortKey } from '../../utils/stats';

interface StudentsTabProps {
  classes: ClassRecord[];
  students: TeacherStudentRow[];
  settings: PublicSettings;
  selectedClassId: number | 'all';
  onOpenClassModal: () => void;
  onOpenAssessment: (assessmentId: number) => void;
  onOpenReportForStudent: (studentId: number) => void;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

type StudentSort = 'lastNameAsc' | 'sumDesc' | 'zDesc';

export const StudentsTab: React.FC<StudentsTabProps> = ({
  classes,
  students,
  settings,
  selectedClassId,
  onOpenClassModal,
  onOpenAssessment,
  onOpenReportForStudent,
  onRefresh,
  notify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<StudentSort>('lastNameAsc');

  // Student Profile Modal
  const [profile, setProfile] = useState<StudentProfileResponse | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileScope, setProfileScope] = useState<'all' | 'summative' | 'formative'>('all');

  // New General Note inside Profile
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  // Add Student Modal (Name Only!)
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newClassId, setNewClassId] = useState<number>(classes[0]?.id ?? 0);
  const [newPronouns, setNewPronouns] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Bulk Import Modal (Names Only — NO Student IDs!)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkClassId, setBulkClassId] = useState<number>(classes[0]?.id ?? 0);
  const [bulkText, setBulkText] = useState('');

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = students.filter((s) => {
      if (selectedClassId !== 'all' && s.class_id !== selectedClassId) return false;
      if (q) {
        return s.name.toLowerCase().includes(q) || s.class_name.toLowerCase().includes(q);
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'lastNameAsc') {
        return getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name));
      }
      const va = sortBy === 'zDesc' ? a.mean_z_score : a.summative_avg;
      const vb = sortBy === 'zDesc' ? b.mean_z_score : b.summative_avg;
      if (va === null && vb === null) {
        return getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name));
      }
      if (va === null) return 1;
      if (vb === null) return -1;
      return vb - va;
    });
    return list;
  }, [students, selectedClassId, searchQuery, sortBy]);

  const openProfile = async (studentId: number) => {
    setProfileOpen(true);
    setLoadingProfile(true);
    setProfileScope('all');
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
      });
      notify('success', 'Observation note saved.');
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
        pronouns: newPronouns,
      });
      setNewName('');
      setNewPronouns('');
      setAddStudentOpen(false);
      await onRefresh();
      notify('success', `Added ${res.name}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not add student.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (names.length === 0) {
      notify('error', 'Paste at least one student name.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.bulkImportStudents(bulkClassId, names);
      setBulkText('');
      setBulkOpen(false);
      await onRefresh();
      notify('success', `Imported ${res.count} student${res.count === 1 ? '' : 's'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStudent = async (s: TeacherStudentRow) => {
    if (!window.confirm(`Permanently remove ${s.name} and all their scores/reports?`)) return;
    try {
      await api.deleteStudent(s.id);
      await onRefresh();
      notify('success', `Removed ${s.name}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const profileFilteredResults = useMemo(() => {
    if (!profile) return [];
    if (profileScope === 'all') return profile.results;
    return profile.results.filter((r) => r.assessment_type === profileScope);
  }, [profile, profileScope]);

  const profileChartPoints = useMemo(() => {
    return [...profileFilteredResults]
      .filter((r) => !r.absent && r.score !== null)
      .reverse()
      .map((r) => ({
        label: r.title,
        date: r.assessment_date,
        percentage: calcPercentage(r.score, r.max_score) ?? 0,
      }));
  }, [profileFilteredResults]);

  return (
    <div className="animate-fade-up space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student or class..."
              className="w-56 rounded-xl bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 ring-1 ring-slate-200/90 placeholder:text-slate-400 focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-white px-2.5 py-1 ring-1 ring-slate-200/90">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StudentSort)}
              aria-label="Sort students"
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
            >
              <option value="lastNameAsc">Last Name (A → Z)</option>
              <option value="sumDesc">Summative Avg (High → Low)</option>
              <option value="zDesc">Mean Z-Score (High → Low)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenClassModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Class
          </button>
          <button
            type="button"
            disabled={classes.length === 0}
            onClick={() => {
              setBulkClassId(selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0);
              setBulkOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Bulk Import Names
          </button>
          <button
            type="button"
            disabled={classes.length === 0}
            onClick={() => {
              setNewClassId(selectedClassId !== 'all' ? selectedClassId : classes[0]?.id ?? 0);
              setAddStudentOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Student
          </button>
        </div>
      </div>

      {classes.length === 0 ? (
        <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
          <FolderPlus className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-slate-800">No classes added yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Create your first class, then paste your student names to import your class list in seconds.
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
      ) : (
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3 text-right">Summative Avg</th>
                  <th className="px-4 py-3 text-right">Formative Avg</th>
                  <th className="px-4 py-3">Standing</th>
                  <th className="px-4 py-3 text-right">Mean Z</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-400">
                      No students yet — click &ldquo;Add Student&rdquo; or &ldquo;Bulk Import Names&rdquo; above.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => {
                    const grade = settings.showGradeBands ? getGradeBand(s.summative_avg) : null;
                    return (
                      <tr
                        key={s.id}
                        onClick={() => openProfile(s.id)}
                        className="cursor-pointer transition hover:bg-slate-50/80"
                      >
                        <td className="px-5 py-3 font-semibold text-slate-900">{s.name}</td>
                        <td className="px-4 py-3">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {s.class_name}
                          </span>
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right">
                          <span className={`font-bold ${getScoreColorClass(s.summative_avg)}`}>
                            {formatPercent(s.summative_avg)}
                          </span>
                          {grade && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {grade}
                            </span>
                          )}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-xs font-semibold text-slate-600">
                          {formatPercent(s.formative_avg)}
                        </td>
                        <td className="px-4 py-3">
                          <CohortBandBadge band={s.cohort_band} />
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-xs font-semibold text-slate-700">
                          {formatZScore(s.mean_z_score)}
                        </td>
                        <td
                          className="px-5 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenReportForStudent(s.id)}
                              title="Generate AI Report"
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#9B1C2E] transition hover:bg-[#9B1C2E]/10"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              Report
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
        subtitle={profile ? `${profile.student.class_name}` : undefined}
        maxWidthClass="max-w-2xl"
      >
        {loadingProfile || !profile ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading student record...</p>
        ) : (
          <div className="space-y-5">
            {/* Top KPI Summary */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Summative Avg</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                  {formatPercent(profile.summary.summativeAvgPct)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Formative Avg</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-slate-700">
                  {formatPercent(profile.summary.formativeAvgPct)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Class Standing</p>
                <div className="mt-1">
                  <CohortBandBadge band={profile.summary.cohortStanding} />
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Mean Z-Score</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                  {formatZScore(profile.summary.meanZScore)}
                </p>
              </div>
            </div>

            {/* Skill Mastery Badges from Question Breakdown */}
            {(profile.skillProfile.strongSkills.length > 0 ||
              profile.skillProfile.zpdSkills.length > 0 ||
              profile.skillProfile.gapSkills.length > 0) && (
              <div className="space-y-2 rounded-xl bg-slate-50/70 p-3.5 ring-1 ring-slate-200/70">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Skill Mastery Profile (from Question Logs)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {profile.skillProfile.strongSkills.map((s) => (
                    <span
                      key={s.skill}
                      className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                    >
                      {s.skill}: {s.pct}%
                    </span>
                  ))}
                  {profile.skillProfile.zpdSkills.map((s) => (
                    <span
                      key={s.skill}
                      className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200"
                    >
                      ZPD · {s.skill}: {s.pct}%
                    </span>
                  ))}
                  {profile.skillProfile.gapSkills.map((s) => (
                    <span
                      key={s.skill}
                      className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200"
                    >
                      Gap · {s.skill}: {s.pct}%
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Summative / Formative Filter + Trend Chart */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {(['all', 'summative', 'formative'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setProfileScope(sc)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                      profileScope === sc ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    {sc}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onOpenReportForStudent(profile.student.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Open in AI Reports
              </button>
            </div>

            {profileChartPoints.length >= 2 && (
              <div className="rounded-xl bg-slate-50/70 p-4 ring-1 ring-slate-200/60">
                <ProgressChart points={profileChartPoints} />
              </div>
            )}

            {/* Assessment History */}
            <div className="space-y-2">
              {profileFilteredResults.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-400">
                  No matching assessment scores recorded yet.
                </p>
              ) : (
                profileFilteredResults.map((r) => {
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
                            <AssessmentTypeBadge type={r.assessment_type} />
                            <CohortBandBadge band={r.band} />
                            <MasteryBadge level={r.mastery_level} />
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {r.category} · {formatShortDate(r.assessment_date)}
                            {r.z_score !== null && ` · Z: ${formatZScore(r.z_score)}`}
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
                            title="Open assessment"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {r.comment && (
                        <p className="mt-2 text-xs leading-relaxed text-slate-700">{r.comment}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* General Teacher Observations */}
            <div className="border-t border-slate-100 pt-4">
              <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Teacher Observations ({profile.notes.length})
              </h4>

              <form
                onSubmit={handleAddNote}
                className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70"
              >
                <input
                  type="text"
                  required
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Observation heading (e.g. Class participation / Tutorial attendance)"
                  className="w-full rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-slate-900 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
                />
                <textarea
                  rows={2}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Saved notes automatically help the AI write more accurate reports..."
                  className="w-full rounded-lg bg-white px-3 py-1.5 text-xs text-slate-900 ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingNote}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {addingNote ? 'Saving...' : 'Save Observation'}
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
                      <div>
                        <p className="text-xs font-bold text-slate-900">{n.title}</p>
                        <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{n.body}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {formatShortDate(n.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Add Student Modal (Name Only — No Student ID) */}
      <Modal
        open={addStudentOpen}
        onClose={() => setAddStudentOpen(false)}
        title="Add Student"
        subtitle="Just enter the student's name and class — no Student ID required."
      >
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
              placeholder="e.g. Liam Harrison"
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Pronouns for AI Reports (optional)
            </label>
            <select
              value={newPronouns}
              onChange={(e) => setNewPronouns(e.target.value)}
              className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs font-medium ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            >
              <option value="">Not specified (Name only)</option>
              <option value="he/him">He / Him</option>
              <option value="she/her">She / Her</option>
              <option value="they/them">They / Them</option>
            </select>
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
              {submitting ? 'Adding...' : 'Add Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Import Modal (Names Only!) */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Import Students"
        subtitle="Paste student names one per line (supports 'First Last' or 'Last, First'). No Student IDs needed."
        maxWidthClass="max-w-lg"
      >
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
              Student Names (one per line)
            </label>
            <textarea
              rows={7}
              required
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'Liam Harrison\nOliver Chen\nJack Thompson\nPatel, Noah'}
              className="w-full rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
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
              {submitting ? 'Importing...' : 'Import Names'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
