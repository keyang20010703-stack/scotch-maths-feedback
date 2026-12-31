import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type { AiProvider, AiStatus, CommentTemplate, PublicSettings } from '../../types';
import { TemplatesTab } from './TemplatesTab';
import { downloadJson } from '../../utils/format';

interface SettingsTabProps {
  settings: PublicSettings;
  ai: AiStatus;
  templates: CommentTemplate[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const GEMINI_MODELS = [
  {
    id: 'gemini-helium',
    name: 'Gemini Helium (Recommended)',
    desc: 'Fast, crisp, token-efficient default for everyday reports & notes.',
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    desc: 'Frontier writing polish for end-of-term formal school reports.',
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    desc: 'Strongest reasoning model for complex multi-assessment synthesis.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    desc: 'Fastest & lowest quota cost.',
  },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  ai,
  templates,
  onRefresh,
  notify,
}) => {
  const [section, setSection] = useState<'general' | 'comments'>('general');

  // Portal settings
  const [portalName, setPortalName] = useState(settings.portalName);
  const [teacherName, setTeacherName] = useState(settings.teacherName);
  const [currentTerm, setCurrentTerm] = useState(settings.currentTerm);
  const [showGradeBands, setShowGradeBands] = useState(settings.showGradeBands);
  const [reportTemplate, setReportTemplate] = useState(settings.reportTemplate);
  const [savingSettings, setSavingSettings] = useState(false);

  // AI settings
  const [provider, setProvider] = useState<AiProvider>(ai.provider);
  const [geminiKey, setGeminiKey] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState(ai.geminiModel || 'gemini-helium');
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);

  // Passcode
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    try {
      await api.saveAiConfig({
        provider,
        apiKey: geminiKey.trim() || undefined,
        model: geminiModel,
      });
      setGeminiKey('');
      await onRefresh();
      notify('success', 'AI settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save AI settings.');
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      const res = await api.testAiConnection({
        provider,
        apiKey: geminiKey.trim() || undefined,
        model: geminiModel,
      });
      notify('success', `Connected to ${res.model} ("${res.reply}")`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTestingAi(false);
    }
  };

  const handleClearKey = async () => {
    if (!window.confirm('Remove the saved Gemini API key?')) return;
    setSavingAi(true);
    try {
      await api.saveAiConfig({ clearKey: true });
      setGeminiKey('');
      await onRefresh();
      notify('success', 'Gemini API key removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not remove key.');
    } finally {
      setSavingAi(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api.updateSettings({
        portalName: portalName.trim(),
        teacherName: teacherName.trim(),
        currentTerm: currentTerm.trim(),
        showGradeBands,
        reportTemplate,
      });
      await onRefresh();
      notify('success', 'Portal settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasscode.trim().length < 4) {
      notify('error', 'New passcode must be at least 4 characters.');
      return;
    }
    if (newPasscode.trim() !== confirmPasscode.trim()) {
      notify('error', 'New passcodes do not match.');
      return;
    }
    setSavingPass(true);
    try {
      await api.teacherChangePasscode(currentPasscode.trim(), newPasscode.trim());
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      notify('success', 'Teacher passcode updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update passcode.');
    } finally {
      setSavingPass(false);
    }
  };

  const handleExportBackup = async () => {
    setExporting(true);
    try {
      const backup = await api.exportBackup();
      const date = new Date().toISOString().slice(0, 10);
      downloadJson(`scotch-maths-analytics-backup-${date}.json`, backup);
      notify('success', 'Backup downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="animate-fade-up space-y-5">
      {/* Sub-navigation: General & AI vs Comment Bank */}
      <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSection('general')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            section === 'general'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          AI Engine &amp; Portal Settings
        </button>
        <button
          type="button"
          onClick={() => setSection('comments')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            section === 'comments'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Comment Bank ({templates.length})
        </button>
      </div>

      {section === 'comments' ? (
        <TemplatesTab templates={templates} onRefresh={onRefresh} notify={notify} />
      ) : (
        <div className="space-y-5">
          {/* AI Engine Configuration */}
          <form
            onSubmit={handleSaveAi}
            className="rounded-2xl bg-white p-6 ring-1 ring-slate-900/[0.06]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#9B1C2E]" />
                  <h3 className="font-display text-base font-bold text-slate-900">
                    AI Report Engine (3-Mode Support)
                  </h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Use the built-in free Cloudflare Workers AI out of the box, switch to your own Google AI Studio Gemini API key, or use 1-click &ldquo;Copy Prompt &amp; Open Gemini Web&rdquo; in AI Reports anytime.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Active: {ai.activeLabel}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setProvider('cloudflare')}
                className={`rounded-xl p-4 text-left transition ring-1 ${
                  provider === 'cloudflare'
                    ? 'bg-[#9B1C2E]/[0.05] ring-[#9B1C2E]'
                    : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">
                    Built-in Free AI (Cloudflare Llama 3.3 70B)
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Zero Key · Free
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Runs directly inside your Cloudflare Worker with 10,000 free Neurons/day — works immediately with no API key setup.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setProvider('gemini')}
                className={`rounded-xl p-4 text-left transition ring-1 ${
                  provider === 'gemini'
                    ? 'bg-[#9B1C2E]/[0.05] ring-[#9B1C2E]'
                    : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">
                    Google Gemini API (Your Own Key)
                  </span>
                  <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                    {ai.geminiConfigured ? `Saved (${ai.geminiKeyPreview})` : 'Optional'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Connect your Google AI Studio API key to use Gemini Helium or Gemini 4 Neon (`store: false` privacy).
                </p>
              </button>
            </div>

            {provider === 'gemini' && (
              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-12">
                <div className="lg:col-span-6">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">
                      Gemini API Key {ai.geminiConfigured && '(leave blank to keep current)'}
                    </label>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9B1C2E] hover:underline"
                    >
                      Get key in AI Studio
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="relative">
                    <input
                      type={showGeminiKey ? 'text' : 'password'}
                      value={geminiKey}
                      onChange={(e) => setGeminiKey(e.target.value)}
                      placeholder={
                        ai.geminiConfigured ? `Saved: ${ai.geminiKeyPreview}` : 'AIza...'
                      }
                      autoComplete="off"
                      className="font-mono-num w-full rounded-xl bg-slate-50 py-2.5 pr-10 pl-3.5 text-sm text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGeminiKey((v) => !v)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showGeminiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Gemini Model
                  </label>
                  <select
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  >
                    {GEMINI_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {GEMINI_MODELS.find((m) => m.id === geminiModel)?.desc}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <div>
                {ai.geminiSource === 'settings' && (
                  <button
                    type="button"
                    disabled={savingAi}
                    onClick={handleClearKey}
                    className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Saved Gemini Key
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingAi || (provider === 'gemini' && !ai.geminiConfigured && !geminiKey.trim())}
                  onClick={handleTestAi}
                  className="rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 disabled:opacity-50"
                >
                  {testingAi ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="submit"
                  disabled={savingAi}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#821626] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingAi ? 'Saving...' : 'Save AI Settings'}
                </button>
              </div>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Portal & Report Template Settings */}
            <form
              onSubmit={handleSaveSettings}
              className="space-y-4 rounded-2xl bg-white p-6 ring-1 ring-slate-900/[0.06] lg:col-span-7"
            >
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Portal &amp; Default Report Format
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Customize school display details and your preferred Scotch College report guidelines.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Portal Name
                  </label>
                  <input
                    type="text"
                    required
                    value={portalName}
                    onChange={(e) => setPortalName(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    School / Department
                  </label>
                  <input
                    type="text"
                    required
                    value={teacherName}
                    onChange={(e) => setTeacherName(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Current Term
                </label>
                <input
                  type="text"
                  required
                  value={currentTerm}
                  onChange={(e) => setCurrentTerm(e.target.value)}
                  className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none sm:w-64"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Default School Report Format / Style Guidelines
                </label>
                <textarea
                  rows={5}
                  value={reportTemplate}
                  onChange={(e) => setReportTemplate(e.target.value)}
                  placeholder="Paste your school's official report format, sentence rules, or an example paragraph..."
                  className="w-full rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50/70 p-3 ring-1 ring-slate-200/60">
                <input
                  type="checkbox"
                  checked={showGradeBands}
                  onChange={(e) => setShowGradeBands(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#9B1C2E]"
                />
                <span className="text-xs font-semibold text-slate-800">
                  Show letter grade bands (A+ to E) alongside percentages
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>

            {/* Right Column: Passcode & Backup */}
            <div className="space-y-5 lg:col-span-5">
              <form
                onSubmit={handleChangePasscode}
                className="space-y-3.5 rounded-2xl bg-white p-6 ring-1 ring-slate-900/[0.06]"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-slate-600" />
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Teacher Passcode
                  </h3>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Current Passcode
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPasscode}
                    onChange={(e) => setCurrentPasscode(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    New Passcode
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Confirm New Passcode
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-slate-900 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPass}
                  className="w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingPass ? 'Updating...' : 'Update Teacher Passcode'}
                </button>
              </form>

              <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-900/[0.06]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <h3 className="font-display text-base font-bold text-slate-900">Data Backup</h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Export a full JSON snapshot of all classes, students, assessments, question/skill scores, comments, and reports. API keys and passcodes are excluded.
                </p>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportBackup}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-200/80 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {exporting ? 'Preparing Backup...' : 'Download JSON Backup'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
