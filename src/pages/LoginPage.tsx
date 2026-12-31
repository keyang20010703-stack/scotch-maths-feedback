import React, { useState } from 'react';
import { ArrowRight, BookOpenCheck, Eye, EyeOff, Lock } from 'lucide-react';
import { api } from '../api';
import type { AuthState } from '../types';
import { ThemeToggle } from '../components/ThemeToggle';

interface LoginPageProps {
  auth: AuthState;
  onSuccess: (auth: AuthState) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ auth, onSuccess }) => {
  const settings = auth.settings;
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!passcode.trim()) {
      setErrorMsg('Enter teacher passcode.');
      return;
    }
    setSubmitting(true);
    try {
      const nextAuth = await api.teacherLogin(passcode.trim());
      onSuccess(nextAuth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="subtle-dots relative flex min-h-screen flex-col items-center justify-center bg-[#F6F7F9] px-4 py-10">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle className="bg-white shadow-xs ring-1 ring-slate-900/[0.06]" />
      </div>
      <div className="w-full max-w-[400px] animate-fade-up">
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

        <div className="rounded-2xl bg-white p-6 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.1)] ring-1 ring-slate-900/[0.06]">
          <form onSubmit={handleTeacherSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Teacher Passcode
              </label>
              <div className="relative">
                <input
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter teacher passcode"
                  className="w-full rounded-xl bg-slate-50 py-2.5 pr-10 pl-3.5 text-sm text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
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
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
            >
              {submitting ? 'Signing in...' : 'Open Teacher Workspace'}
              <ArrowRight className="h-4 w-4" />
            </button>

            <p className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-slate-400">
              <Lock className="h-3 w-3 shrink-0" />
              Teacher-only assessment analytics &amp; AI reporting workspace.
            </p>
          </form>
        </div>
      </div>
    </div>
  );
};
