import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpenCheck,
  ClipboardList,
  FolderKanban,
  LogOut,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type { ClassRecord, TeacherOverview } from '../types';
import { ClassesTab } from '../components/teacher/ClassesTab';
import { AssessmentsTab } from '../components/teacher/AssessmentsTab';
import { StudentsTab } from '../components/teacher/StudentsTab';
import { ReportsTab } from '../components/teacher/ReportsTab';
import { SettingsTab } from '../components/teacher/SettingsTab';
import { Modal } from '../components/Modal';
import { ThemeToggle } from '../components/ThemeToggle';

interface TeacherDashboardProps {
  onLogout: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

type TeacherTab = 'classes' | 'assessments' | 'students' | 'reports' | 'settings';

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({ onLogout, notify }) => {
  const [data, setData] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TeacherTab>('classes');
  const [selectedClassId, setSelectedClassId] = useState<number | 'all'>('all');

  const [openClassId, setOpenClassId] = useState<number | null>(null);
  const [openAssessmentId, setOpenAssessmentId] = useState<number | null>(null);
  const [pendingCreateClassId, setPendingCreateClassId] = useState<number | null>(null);
  const [reportTargetStudentId, setReportTargetStudentId] = useState<number | null>(null);

  // Global Create / Edit Class Modal (accessible from Classes, Assessments, Students!)
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [clsName, setClsName] = useState('');
  const [clsYear, setClsYear] = useState('Year 7');
  const [clsTerm, setClsTerm] = useState('Term 1, 2026');
  const [savingClass, setSavingClass] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.teacherOverview();
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load workspace.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const openClassModal = (editing: ClassRecord | null = null) => {
    setEditingClass(editing);
    setClsName(editing ? editing.name : '');
    setClsYear(editing ? editing.year_level : 'Year 7');
    setClsTerm(editing ? editing.term : data?.settings.currentTerm || 'Term 1, 2026');
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsName.trim()) return;
    setSavingClass(true);
    try {
      if (editingClass) {
        await api.updateClass(editingClass.id, {
          name: clsName.trim(),
          yearLevel: clsYear,
          term: clsTerm.trim(),
        });
        notify('success', `Updated ${clsName.trim()}.`);
      } else {
        const res = await api.createClass({
          name: clsName.trim(),
          yearLevel: clsYear,
          term: clsTerm.trim(),
        });
        notify('success', `Created class "${clsName.trim()}".`);
        if (activeTab === 'classes') {
          setOpenClassId(res.id);
        }
      }
      setClassModalOpen(false);
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save class.');
    } finally {
      setSavingClass(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9]">
        <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  const { stats, classes, students, assessments, templates, settings, ai } = data;

  const navItems = [
    { id: 'classes' as const, label: 'Classes', Icon: FolderKanban },
    { id: 'assessments' as const, label: 'Assessments', Icon: ClipboardList },
    { id: 'students' as const, label: 'Students', Icon: Users },
    { id: 'reports' as const, label: 'AI Reports', Icon: Sparkles },
    { id: 'settings' as const, label: 'Settings', Icon: Settings },
  ];

  const handleOpenAssessment = (id: number | null) => {
    setOpenAssessmentId(id);
    if (id !== null) {
      setActiveTab('assessments');
    }
  };

  const handleOpenClassHub = (classId: number) => {
    setOpenClassId(classId);
    setActiveTab('classes');
  };

  const handleCreateAssessmentForClass = (classId: number) => {
    setOpenAssessmentId(null);
    setPendingCreateClassId(classId);
    setActiveTab('assessments');
  };

  const handleOpenReportForStudent = (studentId: number) => {
    setReportTargetStudentId(studentId);
    setActiveTab('reports');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-16">
      {/* Slim Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#9B1C2E] text-white">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div className="hidden sm:block">
              <span className="font-display text-sm font-bold text-slate-900">
                {settings.portalName}
              </span>
            </div>
          </div>

          <nav className="hidden items-center gap-1 rounded-xl bg-slate-100 p-1 md:flex">
            {navItems.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  if (id !== 'assessments') setOpenAssessmentId(null);
                  if (id !== 'classes') setOpenClassId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${id === 'reports' ? 'text-[#9B1C2E]' : ''}`} />
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {((activeTab === 'assessments' && openAssessmentId === null) ||
              activeTab === 'students' ||
              activeTab === 'reports') && (
              <select
                value={selectedClassId}
                onChange={(e) =>
                  setSelectedClassId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                aria-label="Filter class"
                className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:ring-1 focus:ring-slate-900 focus:outline-none"
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <ThemeToggle />
            <button
              type="button"
              onClick={loadOverview}
              className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              title="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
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

        {/* Mobile Nav */}
        <div className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 md:hidden">
          {navItems.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                if (id !== 'assessments') setOpenAssessmentId(null);
                if (id !== 'classes') setOpenClassId(null);
              }}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                activeTab === id ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-6 sm:px-6">
        {/* Top Overview KPI Strip (shown on top-level Classes or Assessments overview) */}
        {((activeTab === 'classes' && openClassId === null) ||
          (activeTab === 'assessments' && openAssessmentId === null)) && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Classes</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                {stats.totalClasses}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Students</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                {stats.totalStudents}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Summative / Formative</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                <span className="text-[#9B1C2E]">{stats.summativeAssessments}</span>
                <span className="mx-1 text-sm font-normal text-slate-300">/</span>
                <span className="text-sky-700">{stats.formativeAssessments}</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Saved AI Reports</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                {stats.totalReports}
              </p>
            </div>
          </div>
        )}

        {activeTab === 'classes' && (
          <ClassesTab assessments={assessments}
            classes={classes}
            settings={settings}
            openClassId={openClassId}
            onOpenClass={setOpenClassId}
            onOpenAssessment={handleOpenAssessment}
            onCreateAssessmentForClass={handleCreateAssessmentForClass}
            onOpenClassModal={openClassModal}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}

        {activeTab === 'assessments' && (
          <AssessmentsTab
            classes={classes}
            assessments={assessments}
            templates={templates}
            settings={settings}
            ai={ai}
            selectedClassId={selectedClassId}
            openAssessmentId={openAssessmentId}
            pendingCreateClassId={pendingCreateClassId}
            onClearPendingCreate={() => setPendingCreateClassId(null)}
            onOpenAssessment={handleOpenAssessment}
            onOpenClassModal={() => openClassModal(null)}
            onOpenClassHub={handleOpenClassHub}
            onOpenSettings={() => {
              setOpenAssessmentId(null);
              setActiveTab('settings');
            }}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}

        {activeTab === 'students' && (
          <StudentsTab
            classes={classes}
            students={students}
            settings={settings}
            selectedClassId={selectedClassId}
            onOpenClassModal={() => openClassModal(null)}
            onOpenAssessment={handleOpenAssessment}
            onOpenReportForStudent={handleOpenReportForStudent}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsTab
            students={students}
            settings={settings}
            ai={ai}
            selectedClassId={selectedClassId}
            initialStudentId={reportTargetStudentId}
            onClearInitialStudent={() => setReportTargetStudentId(null)}
            onOpenSettings={() => setActiveTab('settings')}
            onOpenStudents={() => setActiveTab('students')}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            settings={settings}
            ai={ai}
            templates={templates}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}
      </main>

      {/* Global Create / Edit Class Modal */}
      <Modal
        open={classModalOpen}
        onClose={() => setClassModalOpen(false)}
        title={editingClass ? 'Edit Class' : 'Create New Class'}
        subtitle="Add any class you teach — e.g. Year 7 Maths (7M1), Year 10 Methods (10MA)."
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Class Name</label>
            <input
              type="text"
              required
              autoFocus
              value={clsName}
              onChange={(e) => setClsName(e.target.value)}
              placeholder="e.g. Year 8 Maths (8M2)"
              className="w-full rounded-xl bg-slate-50 px-3.5 py-2 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Year Level</label>
              <select
                value={clsYear}
                onChange={(e) => setClsYear(e.target.value)}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              >
                {['Year 7', 'Year 8', 'Year 9', 'Year 10', 'Year 11', 'Year 12', 'Other'].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Term / Year</label>
              <input
                type="text"
                value={clsTerm}
                onChange={(e) => setClsTerm(e.target.value)}
                placeholder="Term 1, 2026"
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClassModalOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingClass}
              className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
            >
              {savingClass ? 'Saving...' : editingClass ? 'Save Changes' : 'Create Class'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
