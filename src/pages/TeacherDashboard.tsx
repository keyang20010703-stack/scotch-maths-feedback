import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpenCheck,
  ClipboardList,
  LogOut,
  MessageSquareQuote,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type { TeacherOverview } from '../types';
import { AssessmentsTab } from '../components/teacher/AssessmentsTab';
import { StudentsTab } from '../components/teacher/StudentsTab';
import { ReportsTab } from '../components/teacher/ReportsTab';
import { TemplatesTab } from '../components/teacher/TemplatesTab';
import { SettingsTab } from '../components/teacher/SettingsTab';

interface TeacherDashboardProps {
  onLogout: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

type TeacherTab = 'assessments' | 'students' | 'reports' | 'templates' | 'settings';

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({ onLogout, notify }) => {
  const [data, setData] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TeacherTab>('assessments');
  const [selectedClassId, setSelectedClassId] = useState<number | 'all'>('all');
  const [openAssessmentId, setOpenAssessmentId] = useState<number | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.teacherOverview();
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9]">
        <RefreshCw className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  const { stats, classes, students, assessments, templates, settings, ai } = data;
  const readRate =
    stats.publishedEntries > 0
      ? Math.round((stats.readEntries / stats.publishedEntries) * 100)
      : null;

  const navItems = [
    {
      id: 'assessments' as const,
      label: 'Assessments',
      Icon: ClipboardList,
      badge: stats.draftAssessments > 0 ? stats.draftAssessments : null,
    },
    { id: 'students' as const, label: 'Students', Icon: Users, badge: null },
    { id: 'reports' as const, label: 'AI Reports', Icon: Sparkles, badge: null },
    { id: 'templates' as const, label: 'Comments', Icon: MessageSquareQuote, badge: null },
    { id: 'settings' as const, label: 'Settings', Icon: Settings, badge: null },
  ];

  const handleOpenAssessment = (id: number | null) => {
    setOpenAssessmentId(id);
    if (id !== null) {
      setActiveTab('assessments');
    }
  };

  const handleOpenSettings = () => {
    setOpenAssessmentId(null);
    setActiveTab('settings');
  };

  const handleOpenStudents = () => {
    setOpenAssessmentId(null);
    setActiveTab('students');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-16">
      {/* Slim Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div className="hidden sm:block">
              <span className="font-display text-sm font-bold text-slate-900">
                {settings.portalName}
              </span>
            </div>
          </div>

          {/* Center Tabs */}
          <nav className="hidden items-center gap-1 rounded-xl bg-slate-100 p-1 md:flex">
            {navItems.map(({ id, label, Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  if (id !== 'assessments') setOpenAssessmentId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    id === 'reports' ? 'text-[#9B1C2E]' : ''
                  }`}
                />
                {label}
                {badge !== null && (
                  <span
                    className="font-mono-num rounded-full bg-slate-200 px-1.5 py-0.2 text-[10px] text-slate-700"
                    title={`${badge} draft assessment${badge === 1 ? '' : 's'}`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Right Controls */}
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
        {/* Compact Overview Metrics (shown on Assessments list) */}
        {activeTab === 'assessments' && openAssessmentId === null && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Published Assessments</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                {stats.publishedAssessments}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Drafts in Marking</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-[#9B1C2E]">
                {stats.draftAssessments}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Active Students</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-slate-900">
                {stats.activeStudents}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-900/[0.06]">
              <p className="text-xs font-medium text-slate-500">Feedback Read Rate</p>
              <p className="font-display font-mono-num mt-1 text-xl font-bold text-emerald-700">
                {readRate !== null ? `${readRate}%` : '—'}
              </p>
            </div>
          </div>
        )}

        {activeTab === 'assessments' && (
          <AssessmentsTab
            classes={classes}
            assessments={assessments}
            templates={templates}
            settings={settings}
            ai={ai}
            onOpenSettings={handleOpenSettings}
            onOpenStudents={handleOpenStudents}
            selectedClassId={selectedClassId}
            openAssessmentId={openAssessmentId}
            onOpenAssessment={handleOpenAssessment}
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
            onOpenAssessment={handleOpenAssessment}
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
            onOpenSettings={handleOpenSettings}
            onOpenStudents={handleOpenStudents}
            onRefresh={loadOverview}
            notify={notify}
          />
        )}

        {activeTab === 'templates' && (
          <TemplatesTab templates={templates} onRefresh={loadOverview} notify={notify} />
        )}

        {activeTab === 'settings' && (
          <SettingsTab settings={settings} ai={ai} onRefresh={loadOverview} notify={notify} />
        )}
      </main>
    </div>
  );
};
