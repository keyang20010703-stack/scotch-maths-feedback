import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpenCheck, Eye, EyeOff, Lock, Search } from 'lucide-react';
import { api, type BootstrapResponse } from '../api';
import type { AuthState } from '../types';

interface LoginPageProps {
  bootstrap: BootstrapResponse;
  onSuccess: (auth: AuthState) => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ bootstrap, onSuccess, notify }) => {
  const settings = bootstrap.settings;
  const classes = bootstrap.classes ?? [];
  const roster = bootstrap.roster ?? [];
  const pickerEnabled = settings.allowNamePicker && roster.length > 0;

  const [mode, setMode] = useState<'student' | 'teacher'>('student');
  const [lookupMode, setLookupMode] = useState<'code' | 'picker'>('code');
  const [selectedClassId, setSelectedClassId] = useState<number>(classes[0]?.id ?? 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentCode, setStudentCode] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roster.filter((s) => {
      if (!q && selectedClassId && s.class_id !== selectedClassId) return false;
      if (q) {
        return (
          s.name.toLowerCase().includes(q) || s.student_code.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [roster, selectedClassId, searchQuery]);

  const selectedStudent = useMemo(
    () => roster.find((s) => s.id === selectedStudentId) ?? null,
    [roster, selectedStudentId]
  );

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (pickerEnabled && lookupMode === 'picker') {
      if (!selectedStudentId) {
        setErrorMsg('Select your name first.');
        return;
      }
    } else if (!studentCode.trim()) {
      setErrorMsg('Enter your Student Code (e.g. SC701).');
      return;
    }

    if (pin.trim().length < 4) {
      setErrorMsg('Enter your personal PIN (at least 4 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const auth = await api.studentLogin(
        pickerEnabled && lookupMode === 'picker'
          ? { studentId: selectedStudentId!, pin: pin.trim() }
          : { studentCode: studentCode.trim(), pin: pin.trim() }
      );
      onSuccess(auth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!passcode.trim()) {
      setErrorMsg('Enter teacher passcode.');
      return;
    }
    setSubmitting(true);
    try {
      const auth = await api.teacherLogin(passcode.trim());
      onSuccess(auth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemo = async (who: 'student' | 'teacher') => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (who === 'student') {
        const auth = await api.studentLogin({ studentCode: 'SC701', pin: '1234' });
        notify('success', `Signed in as ${auth.student?.name ?? 'Liam Harrison'}`);
        onSuccess(auth);
      } else {
        const auth = await api.teacherLogin('scotch2026');
        onSuccess(auth);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Demo sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="subtle-dots flex min-h-screen flex-col items-center justify-center bg-[#F6F7F9] px-4 py-10">
      <div className="w-full max-w-[420px] animate-fade-up">
        {/* Compact Brand Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#9B1C2E] text-white shadow-[0_8px_20px_-6px_rgba(155,28,46,0.45)]">
            <BookOpenCheck className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-3.5 text-xl font-bold text-slate-900">
            {settings.portalName}
          </h1>
          <p className="mt-0.5 text-xs font-medium text-slate-500">
            {settings.teacherName} · {settings.currentTerm}
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl bg-white p-6 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.1)] ring-1 ring-slate-900/[0.06]">
          {/* Segmented Role Switch */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            {(['student', 'teacher'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setMode(tab);
                  setErrorMsg(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold capitalize transition ${
                  mode === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {mode === 'student' ? (
            <form onSubmit={handleStudentSubmit} className="mt-5 space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-600">
                  {pickerEnabled && lookupMode === 'picker' ? 'Select your name' : 'Student Code'}
                </label>
                {pickerEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setLookupMode(lookupMode === 'picker' ? 'code' : 'picker');
                      setErrorMsg(null);
                    }}
                    className="text-xs font-medium text-[#9B1C2E] hover:underline"
                  >
                    {lookupMode === 'picker' ? 'Use student code' : 'Pick from class list'}
                  </button>
                )}
              </div>

              {pickerEnabled && lookupMode === 'picker' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {classes.map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setSelectedClassId(cls.id);
                          setSearchQuery('');
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          selectedClassId === cls.id && !searchQuery
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                        }`}
                      >
                        {cls.name}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name or code..."
                      className="w-full rounded-xl bg-slate-50 py-2 pr-3 pl-9 text-xs text-slate-900 ring-1 ring-slate-200/80 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                    />
                  </div>

                  <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                    {filteredRoster.length === 0 ? (
                      <p className="col-span-2 py-5 text-center text-xs text-slate-400">
                        No students found
                      </p>
                    ) : (
                      filteredRoster.map((student) => {
                        const active = selectedStudentId === student.id;
                        return (
                          <button
                            key={student.id}
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(student.id);
                              setErrorMsg(null);
                            }}
                            className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                              active
                                ? 'bg-[#9B1C2E] font-semibold text-white shadow-xs'
                                : 'bg-slate-50 font-medium text-slate-700 ring-1 ring-inset ring-slate-200/70 hover:bg-slate-100'
                            }`}
                          >
                            <span className="truncate">{student.name}</span>
                            <span
                              className={`font-mono-num ml-1.5 shrink-0 text-[10px] ${
                                active ? 'text-rose-100' : 'text-slate-400'
                              }`}
                            >
                              {student.student_code}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <input
                  type="text"
                  autoComplete="username"
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SC701"
                  className="font-mono-num w-full rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm font-semibold uppercase tracking-wide text-slate-900 ring-1 ring-slate-200 placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-600">Personal PIN</label>
                  {selectedStudent && pickerEnabled && lookupMode === 'picker' && (
                    <span className="font-semibold text-slate-800">{selectedStudent.name}</span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Enter your PIN"
                    className="font-mono-num w-full rounded-xl bg-slate-50 py-2.5 pr-10 pl-3.5 text-sm text-slate-900 ring-1 ring-slate-200 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
              >
                {submitting ? 'Signing in...' : 'View My Feedback'}
                <ArrowRight className="h-4 w-4" />
              </button>

              <p className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-slate-400">
                <Lock className="h-3 w-3 shrink-0" />
                Private account — you can only see your own scores &amp; feedback.
              </p>
            </form>
          ) : (
            <form onSubmit={handleTeacherSubmit} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Teacher Passcode
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter teacher passcode"
                    className="w-full rounded-xl bg-slate-50 py-2.5 pr-10 pl-3.5 text-sm text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                {submitting ? 'Signing in...' : 'Open Teacher Portal'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>

        {/* Subtle Demo Quick Links */}
        {settings.showDemoHint && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 text-xs text-slate-400">
            <span>Demo:</span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickDemo('student')}
              className="font-medium text-slate-600 underline-offset-2 hover:text-[#9B1C2E] hover:underline"
            >
              Student (SC701 · 1234)
            </button>
            <span>·</span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickDemo('teacher')}
              className="font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
            >
              Teacher (scotch2026)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
