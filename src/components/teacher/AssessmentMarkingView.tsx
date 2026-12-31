import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  ChevronLeft,
  Download,
  Edit3,
  Grid3x3,
  ListChecks,
  MessageSquareText,
  Plus,
  Save,
  Settings2,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type {
  AiStatus,
  AssessmentQuestion,
  CommentTemplate,
  MarkingEntryRow,
  MasteryLevel,
  PublicSettings,
  TeacherAssessmentRow,
} from '../../types';
import { AssessmentTypeBadge, CohortBandBadge } from '../MasteryBadge';
import { Modal } from '../Modal';
import {
  calcPercentage,
  downloadCsv,
  formatPercent,
  formatScore,
  formatShortDate,
  getGradeBand,
  getScoreColorClass,
} from '../../utils/format';
import {
  buildQuestionScoreMap,
  computeCohortStats,
  computeQuestionSkillAnalytics,
  computeStudentStanding,
  formatOrdinal,
  formatZScore,
  getHeatmapInputClass,
  getLastNameSortKey,
} from '../../utils/stats';

interface AssessmentMarkingViewProps {
  assessmentId: number;
  templates: CommentTemplate[];
  settings: PublicSettings;
  ai: AiStatus;
  onOpenSettings: () => void;
  onBack: () => void;
  onEditAssessment: (assessment: TeacherAssessmentRow) => void;
  onDeleted: () => void;
  onChanged: () => void;
  notify: (type: 'success' | 'error', text: string) => void;
}

type WorkspaceTab = 'scores' | 'questions' | 'analytics';
type SortMode =
  | 'lastNameAsc'
  | 'lastNameDesc'
  | 'firstNameAsc'
  | 'scoreDesc'
  | 'scoreAsc'
  | 'zDesc';

const MASTERY_OPTIONS: MasteryLevel[] = ['', 'Exceeding', 'On Track', 'Developing', 'Needs Support'];

interface EditableQuestion {
  id?: number;
  label: string;
  maxMarks: string;
  skillTag: string;
}

export const AssessmentMarkingView: React.FC<AssessmentMarkingViewProps> = ({
  assessmentId,
  templates,
  settings,
  ai,
  onOpenSettings,
  onBack,
  onEditAssessment,
  onDeleted,
  onChanged,
  notify,
}) => {
  const [assessment, setAssessment] = useState<TeacherAssessmentRow | null>(null);
  const [entries, setEntries] = useState<MarkingEntryRow[]>([]);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeSubTab, setActiveSubTab] = useState<WorkspaceTab>('scores');
  const [sortMode, setSortMode] = useState<SortMode>('lastNameAsc');
  const [analyticsView, setAnalyticsView] = useState<'skill' | 'question'>('skill');

  // Quick Score Sheet local drafts
  const [scoreDrafts, setScoreDrafts] = useState<
    Record<number, { scoreStr: string; absent: boolean }>
  >({});
  const [savingBulk, setSavingBulk] = useState(false);

  // Question & Skill Heatmap local drafts: "questionId:studentId" -> string
  const [qDrafts, setQDrafts] = useState<Record<string, string>>({});
  const [autoSumTotals, setAutoSumTotals] = useState(true);
  const [savingQMarks, setSavingQMarks] = useState(false);

  // Configure Questions Modal
  const [qConfigOpen, setQConfigOpen] = useState(false);
  const [qConfigRows, setQConfigRows] = useState<EditableQuestion[]>([]);
  const [syncMaxScore, setSyncMaxScore] = useState(true);
  const [savingQConfig, setSavingQConfig] = useState(false);

  // Per-Student Teacher Note Modal
  const [noteStudentId, setNoteStudentId] = useState<number | null>(null);
  const [noteMastery, setNoteMastery] = useState<MasteryLevel>('');
  const [noteComment, setNoteComment] = useState('');
  const [noteStrengths, setNoteStrengths] = useState('');
  const [noteNextSteps, setNoteNextSteps] = useState('');
  const [aiHint, setAiHint] = useState('');
  const [draftingAi, setDraftingAi] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  type Sheet={scores:typeof scoreDrafts; marks:typeof qDrafts};
  const keyDraft='scotch.feedback.marks.v1.'+assessmentId;
  const [original,setOriginal]=useState<Sheet|null>(null);
  const [history,setHistory]=useState<Sheet[]>([]);
  const [draftStored,setDraftStored]=useState(false);
  const changedTotals=!!original && JSON.stringify(original.scores)!==JSON.stringify(scoreDrafts);
  const changedMarks=!!original && JSON.stringify(original.marks)!==JSON.stringify(qDrafts);
  const dirty=changedTotals||changedMarks;
  function checkpoint(){setHistory(h=>[...h.slice(-39),{scores:scoreDrafts,marks:qDrafts}])}
  function undo(){
    const snapshot=history[history.length-1];if(!snapshot)return;
    setHistory(h=>h.slice(0,-1));setScoreDrafts(snapshot.scores);setQDrafts(snapshot.marks);
  }
  useEffect(()=>{
    if(!original||!assessment||assessment.id!==assessmentId)return;
    try{
      if(dirty)sessionStorage.setItem(keyDraft,JSON.stringify({original,scores:scoreDrafts,marks:qDrafts}));
      else sessionStorage.removeItem(keyDraft);
      setDraftStored(dirty);
    }catch{setDraftStored(false)}
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault(); e.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[original,scoreDrafts,qDrafts,dirty,assessment,assessmentId]);
  const loadDetail = useCallback(async () => {
    try {
      const res = await api.getAssessmentDetail(assessmentId);
      setAssessment(res.assessment);
      setEntries(res.entries);
      setQuestions(res.questions);

      const nextScoreDrafts: Record<number, { scoreStr: string; absent: boolean }> = {};
      for (const row of res.entries) {
        nextScoreDrafts[row.student_id] = {
          scoreStr: row.score !== null ? String(row.score) : '',
          absent: row.absent === 1,
        };
      }
      setScoreDrafts(nextScoreDrafts);

      const qMap = buildQuestionScoreMap(res.questionScores);
      const nextQDrafts: Record<string, string> = {};
      for (const q of res.questions) {
        for (const row of res.entries) {
          const val = qMap.get(`${q.id}:${row.student_id}`);
          if (val !== null && val !== undefined) {
            nextQDrafts[`${q.id}:${row.student_id}`] = String(val);
          }
        }
      }
      const base={scores:nextScoreDrafts,marks:nextQDrafts};
      setOriginal(base);setHistory([]);setQDrafts(nextQDrafts);
      try{
        const draft=JSON.parse(sessionStorage.getItem('scotch.feedback.marks.v1.'+assessmentId)||'null');
        if(draft && JSON.stringify(draft.original)===JSON.stringify(base)){
          setScoreDrafts(draft.scores);setQDrafts(draft.marks);setHistory([base]);
        }
      }catch{ /* Continue with stored marks if browser storage is disabled. */ }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load assessment.');
    } finally {
      setLoading(false);
    }
  }, [assessmentId, notify]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  // Live statistics computed straight from current drafts so teacher gets immediate feedback!
  const { rawStats, pctStats, standingByStudent } = useMemo(() => {
    if (!assessment) {
      return {
        rawStats: computeCohortStats([]),
        pctStats: computeCohortStats([]),
        standingByStudent: new Map<
          number,
          { raw: number | null; pct: number | null; percentile: number | null; band: '' | 'Top 15%' | 'Middle 70%' | 'Bottom 15%'; zScore: number | null }
        >(),
      };
    }

    const raws: number[] = [];
    const pcts: number[] = [];
    const perStudentVal = new Map<number, { raw: number | null; pct: number | null }>();

    for (const row of entries) {
      const draft = scoreDrafts[row.student_id];
      const absent = draft ? draft.absent : row.absent === 1;
      const raw =
        !absent && draft && draft.scoreStr.trim() !== ''
          ? Number(draft.scoreStr.trim())
          : !absent && !draft
          ? row.score
          : null;
      const validRaw = raw !== null && Number.isFinite(raw) ? raw : null;
      const pct = validRaw !== null ? calcPercentage(validRaw, assessment.max_score) : null;
      perStudentVal.set(row.student_id, { raw: validRaw, pct });
      if (validRaw !== null && pct !== null) {
        raws.push(validRaw);
        pcts.push(pct);
      }
    }

    const standingMap = new Map<
      number,
      { raw: number | null; pct: number | null; percentile: number | null; band: '' | 'Top 15%' | 'Middle 70%' | 'Bottom 15%'; zScore: number | null }
    >();
    for (const row of entries) {
      const val = perStudentVal.get(row.student_id) ?? { raw: null, pct: null };
      const st = computeStudentStanding(val.pct, pcts);
      standingMap.set(row.student_id, {
        raw: val.raw,
        pct: val.pct,
        percentile: st.percentile,
        band: st.band,
        zScore: st.zScore,
      });
    }

    return {
      rawStats: computeCohortStats(raws),
      pctStats: computeCohortStats(pcts),
      standingByStudent: standingMap,
    };
  }, [assessment, entries, scoreDrafts]);

  // Sorted student rows
  const sortedEntries = useMemo(() => {
    const list = [...entries];
    list.sort((a, b) => {
      const sa = standingByStudent.get(a.student_id);
      const sb = standingByStudent.get(b.student_id);
      if (sortMode === 'lastNameAsc') {
        return getLastNameSortKey(a.student_name).localeCompare(getLastNameSortKey(b.student_name));
      }
      if (sortMode === 'lastNameDesc') {
        return getLastNameSortKey(b.student_name).localeCompare(getLastNameSortKey(a.student_name));
      }
      if (sortMode === 'firstNameAsc') {
        return a.student_name.localeCompare(b.student_name);
      }
      if (sortMode === 'scoreDesc' || sortMode === 'zDesc') {
        const va = sortMode === 'zDesc' ? sa?.zScore ?? null : sa?.pct ?? null;
        const vb = sortMode === 'zDesc' ? sb?.zScore ?? null : sb?.pct ?? null;
        if (va === null && vb === null) {
          return getLastNameSortKey(a.student_name).localeCompare(getLastNameSortKey(b.student_name));
        }
        if (va === null) return 1;
        if (vb === null) return -1;
        return vb - va;
      }
      // scoreAsc
      const va = sa?.pct ?? null;
      const vb = sb?.pct ?? null;
      if (va === null && vb === null) {
        return getLastNameSortKey(a.student_name).localeCompare(getLastNameSortKey(b.student_name));
      }
      if (va === null) return 1;
      if (vb === null) return -1;
      return va - vb;
    });
    return list;
  }, [entries, sortMode, standingByStudent]);

  const navigate=(e:React.KeyboardEvent<HTMLInputElement>,studentId:number,col:number)=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo();return}
    if(!['Enter','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    let r=sortedEntries.findIndex(s=>s.student_id===studentId);
    const delta=e.key==='ArrowUp'||(e.key==='Enter'&&e.shiftKey)?-1:['Enter','ArrowDown'].includes(e.key)?1:0;
    const dest=col+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0);
    if(dest<0||(col===0)!==(dest===0))return;
    do{r+=delta}while(delta&&sortedEntries[r]&&scoreDrafts[sortedEntries[r].student_id]?.absent);
    if(!sortedEntries[r])return;
    const field=document.getElementById('mark-'+sortedEntries[r].student_id+'-'+dest) as HTMLInputElement|null;
    field?.focus();field?.select();
  };
  function paste(e:React.ClipboardEvent<HTMLInputElement>,studentId:number,col:number){
    e.preventDefault();
    if(!assessment)return;
    const rows=e.clipboardData.getData('text/plain').replace(/\r/g,'').replace(/\n$/,'').split('\n').map(r=>r.split('\t'));
    const start=sortedEntries.findIndex(row=>row.student_id===studentId);
    if(start<0||start+rows.length>sortedEntries.length||rows.some(r=>r.length!==rows[0].length||r.length>(col===0?1:questions.length-col+1))){
      notify('error','The pasted range does not fit. No marks changed.');return;
    }
    const scores={...scoreDrafts},marks={...qDrafts};
    if(!col && rows.some((row,i)=>scores[sortedEntries[start+i].student_id].absent && row[0].trim() && !/^(abs|absent)$/i.test(row[0].trim()))){notify('error','Clear the absence flag before assigning a mark. Nothing was pasted.');return}
    for(const [i,row] of rows.entries()){
      const st=sortedEntries[start+i];
      for(const [j,raw] of row.entries()){
        const text=raw.trim();
        if(!text)continue;
        const q=col?questions[col+j-1]:null;
        const absent=!col&&/^(abs|absent)$/i.test(text);
        if(!absent&&(!/^\d+(?:\.\d+)?$/.test(text)||Number(text)>(q?q.max_marks:assessment.max_score)*1.5||(q&&scores[st.student_id]?.absent))){
          notify('error','Check the mark for '+st.student_name+'. Nothing was pasted.');return;
        }
        if(q)marks[q.id+':'+st.student_id]=text;
        else scores[st.student_id]={scoreStr:absent?'':text,absent};
      }
    }
    checkpoint();setScoreDrafts(scores);setQDrafts(marks);
    notify('success','Pasted '+rows.length+' row(s). Review before saving.');
  }
  // Live question/skill analytics computed from qDrafts
  const questionScoreMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const [key, val] of Object.entries(qDrafts)) {
      const trimmed = val.trim();
      if (trimmed === '') continue;
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) map.set(key, parsed);
    }
    return map;
  }, [qDrafts]);

  const qAnalytics = useMemo(
    () => computeQuestionSkillAnalytics(questions, entries, questionScoreMap),
    [questions, entries, questionScoreMap]
  );

  // Cohort band student lists for Analytics tab
  const cohortLists = useMemo(() => {
    const top15: Array<{ name: string; pct: number; z: number | null }> = [];
    const bottom15: Array<{ name: string; pct: number; z: number | null }> = [];
    for (const row of entries) {
      const st = standingByStudent.get(row.student_id);
      if (!st || st.pct === null) continue;
      if (st.band === 'Top 15%') top15.push({ name: row.student_name, pct: st.pct, z: st.zScore });
      if (st.band === 'Bottom 15%') bottom15.push({ name: row.student_name, pct: st.pct, z: st.zScore });
    }
    top15.sort((a, b) => b.pct - a.pct);
    bottom15.sort((a, b) => a.pct - b.pct);
    return { top15, bottom15 };
  }, [entries, standingByStudent]);

  const handleSaveQuickScores = async () => {
    if (!assessment || changedMarks) return;
    const updates: Array<{ studentId: number; score: number | null; absent: boolean }> = [];
    for (const row of entries) {
      const draft = scoreDrafts[row.student_id];
      if (!draft) continue;
      const parsed =
        !draft.absent && draft.scoreStr.trim() !== '' ? Number(draft.scoreStr.trim()) : null;
      if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0 || parsed > assessment.max_score*1.5)) {
        notify('error', `Invalid score for ${row.student_name}`);
        return;
      }
      updates.push({
        studentId: row.student_id,
        score: draft.absent ? null : parsed,
        absent: draft.absent,
      });
    }

    setSavingBulk(true);
    try {
      await api.bulkSaveScores(assessment.id, updates);
      try{sessionStorage.removeItem(keyDraft)}catch{}
      notify('success', `Saved scores for ${updates.length} students.`);
      await loadDetail();
      onChanged();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save scores.');
    } finally {
      setSavingBulk(false);
    }
  };

  // Question Setup Modal
  const openQuestionSetup = () => {
    if (questions.length > 0) {
      setQConfigRows(
        questions.map((q) => ({
          id: q.id,
          label: q.label,
          maxMarks: String(q.max_marks),
          skillTag: q.skill_tag,
        }))
      );
    } else {
      setQConfigRows([
        { label: 'Q1', maxMarks: '5', skillTag: '' },
        { label: 'Q2', maxMarks: '5', skillTag: '' },
        { label: 'Q3', maxMarks: '5', skillTag: '' },
      ]);
    }
    setSyncMaxScore(true);
    setQConfigOpen(true);
  };

  const handleSaveQuestionConfig = async (e: React.FormEvent) => {
    if(dirty){e.preventDefault();notify("error","Save your marks before changing the questions.");return}
    e.preventDefault();
    if (!assessment) return;
    const cleaned = qConfigRows
      .filter((r) => r.label.trim() !== '')
      .map((r) => ({
        id: r.id,
        label: r.label.trim(),
        maxMarks: Number(r.maxMarks),
        skillTag: r.skillTag.trim(),
      }));

    for (const q of cleaned) {
      if (!Number.isFinite(q.maxMarks) || q.maxMarks <= 0) {
        notify('error', `Enter valid max marks for ${q.label}.`);
        return;
      }
    }

    setSavingQConfig(true);
    try {
      await api.saveAssessmentQuestions(assessment.id, cleaned, syncMaxScore);
      notify('success', `Saved ${cleaned.length} question${cleaned.length === 1 ? '' : 's'}.`);
      setQConfigOpen(false);
      await loadDetail();
      onChanged();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save questions.');
    } finally {
      setSavingQConfig(false);
    }
  };

  const handleSaveQuestionMarks = async () => {
    if (!assessment || questions.length === 0) return;
    const payload: Array<{ questionId: number; studentId: number; marks: number | null }> = [];
    for (const row of entries) {
      for (const q of questions) {
        const key = `${q.id}:${row.student_id}`;
        const rawStr = (qDrafts[key] ?? '').trim();
        if (rawStr === '') {
          payload.push({ questionId: q.id, studentId: row.student_id, marks: null });
        } else {
          const parsed = Number(rawStr);
          if (!Number.isFinite(parsed) || parsed < 0 || parsed > q.max_marks * 1.5) {
            notify('error', `Invalid mark for ${row.student_name} on ${q.label}`);
            return;
          }
          payload.push({ questionId: q.id, studentId: row.student_id, marks: parsed });
        }
      }
    }

    setSavingQMarks(true);
    try {
      await api.saveQuestionScores(assessment.id, payload, autoSumTotals);
      try{sessionStorage.removeItem(keyDraft)}catch{}
      notify(
        'success',
        autoSumTotals
          ? 'Question marks saved & total scores auto-updated.'
          : 'Question marks saved.'
      );
      await loadDetail();
      onChanged();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save question marks.');
    } finally {
      setSavingQMarks(false);
    }
  };

  // Teacher Note Modal
  const openStudentNote = (row: MarkingEntryRow) => {
    setNoteStudentId(row.student_id);
    setNoteMastery(row.mastery_level || '');
    setNoteComment(row.comment || '');
    setNoteStrengths(row.strengths || '');
    setNoteNextSteps(row.next_steps || '');
    setAiHint('');
  };

  const noteStudent = useMemo(
    () => entries.find((e) => e.student_id === noteStudentId) ?? null,
    [entries, noteStudentId]
  );

  const handleDraftNoteAi = async () => {
    if (!assessment || !noteStudent) return;
    if (!ai.activeReady) {
      notify('error', 'Configure an AI engine in Settings first.');
      onOpenSettings();
      return;
    }
    const draft = scoreDrafts[noteStudent.student_id];
    const absent = draft?.absent ?? noteStudent.absent === 1;
    const score =
      !absent && draft && draft.scoreStr.trim() !== ''
        ? Number(draft.scoreStr.trim())
        : noteStudent.score;

    setDraftingAi(true);
    try {
      const res = await api.draftEntryFeedback({
        assessmentId: assessment.id,
        studentId: noteStudent.student_id,
        score: score !== null && Number.isFinite(score) ? score : null,
        absent,
        masteryLevel: noteMastery,
        teacherHint: aiHint.trim(),
      });
      setNoteComment(res.draft.comment);
      setNoteStrengths(res.draft.strengths);
      setNoteNextSteps(res.draft.next_steps);
      notify('success', `Drafted with ${res.draft.model}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'AI draft failed.');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleSaveStudentNote = async (e: React.FormEvent) => {
    if(dirty){e.preventDefault();notify("error","Save your marks before saving a note.");return}
    e.preventDefault();
    if (!assessment || !noteStudent) return;
    const draft = scoreDrafts[noteStudent.student_id];
    const absent = draft?.absent ?? noteStudent.absent === 1;
    const score =
      !absent && draft && draft.scoreStr.trim() !== ''
        ? Number(draft.scoreStr.trim())
        : noteStudent.score;

    setSavingNote(true);
    try {
      await api.saveEntry(assessment.id, noteStudent.student_id, {
        score: !absent && score !== null && Number.isFinite(score) ? score : null,
        absent,
        masteryLevel: noteMastery,
        comment: noteComment,
        strengths: noteStrengths,
        nextSteps: noteNextSteps,
      });
      notify('success', `Saved notes for ${noteStudent.student_name}`);
      setNoteStudentId(null);
      await loadDetail();
      onChanged();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save notes.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteAssessment = async () => {
    if (!assessment) return;
    if (!window.confirm(`Delete "${assessment.title}" and all scores/question marks in it?`)) return;
    try {
      await api.deleteAssessment(assessment.id);
      notify('success', 'Assessment deleted.');
      onDeleted();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleExportCsv = () => {
    if (!assessment) return;
    const headers = [
      'Student Name',
      'Status',
      `Score (/${assessment.max_score})`,
      'Percentage',
      'Cohort Band',
      'Percentile',
      'Z-Score',
      ...questions.map((q) => `${q.label}${q.skill_tag ? ` (${q.skill_tag})` : ''} [/${q.max_marks}]`),
      'Teacher Notes',
      'Strengths',
      'Next Steps',
    ];
    const rows = sortedEntries.map((row) => {
      const st = standingByStudent.get(row.student_id);
      const draft = scoreDrafts[row.student_id];
      const absent = draft?.absent ?? row.absent === 1;
      return [
        row.student_name,
        absent ? 'Absent' : st?.raw !== null && st?.raw !== undefined ? 'Graded' : 'Pending',
        absent ? '' : st?.raw ?? '',
        absent || st?.pct === null || st?.pct === undefined ? '' : `${st.pct}%`,
        st?.band ?? '',
        st?.percentile !== null && st?.percentile !== undefined ? `${st.percentile}` : '',
        st?.zScore !== null && st?.zScore !== undefined ? formatZScore(st.zScore) : '',
        ...questions.map((q) => qDrafts[`${q.id}:${row.student_id}`] ?? ''),
        row.comment,
        row.strengths,
        row.next_steps,
      ];
    });
    const safeTitle = assessment.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    downloadCsv(`${safeTitle}-analytics.csv`, headers, rows);
  };

  if (loading || !assessment) {
    return (
      <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-400 ring-1 ring-slate-900/[0.06]">
        Loading assessment...
      </div>
    );
  }

  return (
    <div className="animate-fade-up space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06] lg:flex-row lg:items-center">
        <div className="min-w-0">
          <button
            type="button"
            onClick={()=>{if(!dirty || window.confirm(draftStored?'Leave these marks as a draft in this tab?':'Discard unsaved changes?'))onBack()}}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-900"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            All Assessments
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900 sm:text-xl">
              {assessment.title}
            </h2>
            <AssessmentTypeBadge type={assessment.assessment_type} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {assessment.class_name} · {assessment.category} · {formatShortDate(assessment.assessment_date)} · Out of{' '}
            <span className="font-mono-num font-semibold text-slate-700">
              {formatScore(assessment.max_score)}
            </span>
            {assessment.topic_focus && <> · {assessment.topic_focus}</>}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => onEditAssessment(assessment)}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            title="Edit assessment details"
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleDeleteAssessment}
            className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            title="Delete assessment"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live Class Statistical Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Class Mean</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {formatPercent(pctStats.mean)}
          </p>
          <p className="font-mono-num text-[10px] text-slate-400">
            {rawStats.mean !== null ? `${rawStats.mean} / ${formatScore(assessment.max_score)}` : '—'}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Median (Q2)</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
            {formatPercent(pctStats.median)}
          </p>
          <p className="font-mono-num text-[10px] text-slate-400">
            {rawStats.median !== null ? `${rawStats.median} / ${formatScore(assessment.max_score)}` : '—'}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Quartiles (Q1 / Q3)</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-800">
            {pctStats.q1 !== null ? `${pctStats.q1}% / ${pctStats.q3}%` : '—'}
          </p>
          <p className="font-mono-num text-[10px] text-slate-400">
            {rawStats.q1 !== null ? `${rawStats.q1} – ${rawStats.q3} pts` : '25th / 75th'}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-slate-500">Std Dev (SD)</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-slate-800">
            {pctStats.sd !== null ? `${pctStats.sd}%` : '—'}
          </p>
          <p className="font-mono-num text-[10px] text-slate-400">
            {rawStats.sd !== null ? `${rawStats.sd} pts` : 'Needs 2+ scores'}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-emerald-700">Top 15% Band</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-emerald-700">
            {pctStats.p85 !== null ? `≥ ${pctStats.p85}%` : '—'}
          </p>
          <p className="text-[10px] text-slate-400">{cohortLists.top15.length} student(s)</p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-900/[0.06]">
          <p className="text-[11px] font-medium text-rose-700">Bottom 15% Band</p>
          <p className="font-mono-num mt-0.5 text-base font-bold text-rose-700">
            {pctStats.p15 !== null ? `≤ ${pctStats.p15}%` : '—'}
          </p>
          <p className="text-[10px] text-slate-400">{cohortLists.bottom15.length} student(s)</p>
        </div>
      </div>

      {/* Workspace Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          {(
            [
              { id: 'scores' as const, label: 'Quick Score Sheet', Icon: ListChecks },
              {
                id: 'questions' as const,
                label: `Question & Skill Log${questions.length > 0 ? ` (${questions.length})` : ' (Optional)'}`,
                Icon: Grid3x3,
              },
              { id: 'analytics' as const, label: 'Analytics & ZPD', Icon: BarChart3 },
            ]
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeSubTab === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {(activeSubTab === 'scores' || activeSubTab === 'questions') && (
          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort students"
              className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/90 focus:ring-[#9B1C2E] focus:outline-none"
            >
              <option value="lastNameAsc">Last Name (A → Z)</option>
              <option value="lastNameDesc">Last Name (Z → A)</option>
              <option value="firstNameAsc">First Name (A → Z)</option>
              <option value="scoreDesc">Score / % (High → Low)</option>
              <option value="scoreAsc">Score / % (Low → High)</option>
              <option value="zDesc">Z-Score (High → Low)</option>
            </select>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 text-xs text-slate-600">
        <strong className={dirty?'text-amber-800':'text-emerald-800'} role="status">{dirty?(draftStored?'Unsaved · Draft stored in this tab':'Unsaved changes'):'Saved'}</strong>
        <button disabled={!history.length||savingBulk||savingQMarks} onClick={undo} className="font-semibold disabled:opacity-40">↶ Undo</button>
        <button disabled={!dirty||savingBulk||savingQMarks} onClick={()=>{if(original&&window.confirm('Discard draft changes?')){setScoreDrafts(original.scores);setQDrafts(original.marks);setHistory([])}}} className="font-semibold disabled:opacity-40">Discard draft</button>
        <span>{changedMarks?'Save the question marks before editing totals.':changedTotals?'Save totals before editing question marks.':'Paste from Excel · Blank cells are skipped · Use ABS for absence · Enter moves down'}</span>
      </div>
      {/* ================= TAB 1: QUICK SCORE SHEET ================= */}
      {activeSubTab === 'scores' && (
        <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Quick Score Sheet</h3>
              <p className="text-xs text-slate-500">
                Enter or override total marks directly. Mean, Median, Top/Bottom 15% bands, and Z-scores update live.
              </p>
            </div>
            <button
              type="button"
              disabled={savingBulk||changedMarks}
              onClick={handleSaveQuickScores}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#821626] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingBulk ? 'Saving...' : 'Save All Scores'}
            </button>
          </div>

          <div className="overflow-x-auto mark-sheet">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-4 py-3">Score (/{formatScore(assessment.max_score)})</th>
                  <th className="px-4 py-3 text-right">%</th>
                  <th className="px-4 py-3">Band &amp; %ile</th>
                  <th className="px-4 py-3 text-right">Z-Score</th>
                  <th className="px-4 py-3 text-center">Absent</th>
                  <th className="px-5 py-3 text-right">Teacher Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedEntries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-400">
                      No students in this class yet. Add students in the Classes or Students tab.
                    </td>
                  </tr>
                ) : (
                  sortedEntries.map((row) => {
                    const draft = scoreDrafts[row.student_id] ?? { scoreStr: '', absent: false };
                    const st = standingByStudent.get(row.student_id);
                    const grade = settings.showGradeBands ? getGradeBand(st?.pct ?? null) : null;
                    const hasNotes = Boolean(
                      row.comment.trim() || row.strengths.trim() || row.next_steps.trim()
                    );

                    return (
                      <tr key={row.student_id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-2.5 font-semibold text-slate-900">
                          {row.student_name}
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max={assessment.max_score * 1.5}
                            id={'mark-'+row.student_id+'-0'} aria-label={'Score for '+row.student_name}
                            onKeyDown={e=>navigate(e,row.student_id,0)}
                            onPaste={e=>paste(e,row.student_id,0)}
                            disabled={draft.absent||savingBulk||changedMarks}
                            value={draft.absent ? '' : draft.scoreStr}
                            onChange={(e)=>{checkpoint(); const value=e.target.value, checked=e.target.checked; setScoreDrafts(prev=>({...prev,[row.student_id]: { ...draft, scoreStr: value },}))}}
                            placeholder="—"
                            className="font-mono-num w-24 rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm font-semibold text-slate-900 ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none disabled:opacity-40"
                          />
                        </td>
                        <td className="font-mono-num px-4 py-2.5 text-right text-xs font-bold">
                          {draft.absent ? (
                            <span className="font-medium text-slate-400">Absent</span>
                          ) : (
                            <span className={getScoreColorClass(st?.pct ?? null)}>
                              {formatPercent(st?.pct ?? null)}
                              {grade && (
                                <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-700">
                                  {grade}
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <CohortBandBadge band={st?.band ?? ''} />
                            {st?.percentile !== null && st?.percentile !== undefined && (
                              <span className="font-mono-num text-[11px] text-slate-400">
                                {formatOrdinal(st.percentile)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="font-mono-num px-4 py-2.5 text-right text-xs font-semibold">
                          <span
                            className={
                              st?.zScore === null || st?.zScore === undefined
                                ? 'text-slate-300'
                                : st.zScore >= 1
                                ? 'text-emerald-700'
                                : st.zScore <= -1
                                ? 'text-rose-700'
                                : 'text-slate-700'
                            }
                          >
                            {formatZScore(st?.zScore ?? null)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={draft.absent} disabled={savingBulk||changedMarks} aria-label={"Absent: "+row.student_name}
                            onChange={(e)=>{checkpoint(); const value=e.target.value, checked=e.target.checked; setScoreDrafts(prev=>({...prev,[row.student_id]: { ...draft, absent: checked },}))}}
                            className="h-4 w-4 rounded accent-[#9B1C2E]"
                          />
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openStudentNote(row)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                              hasNotes
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                            }`}
                          >
                            {hasNotes ? (
                              <>
                                <Check className="h-3 w-3" />
                                Edit Note
                              </>
                            ) : (
                              <>
                                <MessageSquareText className="h-3 w-3" />
                                Add Note
                              </>
                            )}
                          </button>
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

      {/* ================= TAB 2: OPTIONAL QUESTION & SKILL HEATMAP ================= */}
      {activeSubTab === 'questions' && (
        <div className="space-y-4">
          {questions.length === 0 ? (
            <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-slate-900/[0.06]">
              <Grid3x3 className="mx-auto h-9 w-9 text-slate-300" />
              <h3 className="font-display mt-3 text-base font-bold text-slate-900">
                Optional Question &amp; Skill Breakdown
              </h3>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                Want to log each student&apos;s mark per question and skill (e.g. Q1 · 5 marks · Solving Linear Equations)? Scores below 50% are automatically flagged red, totals auto-sum, and visual skill / ZPD graphs appear automatically.
              </p>
              <button
                type="button"
                onClick={openQuestionSetup}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626]"
              >
                <Plus className="h-4 w-4" />
                Set Up Questions &amp; Skills
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06]">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-3.5 lg:flex-row lg:items-center">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Question &amp; Skill Mastery Heatmap
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                      &lt; 50% Flagged
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                      50–74% Developing
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                      75–99% Proficient
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-200/85 px-1.5 py-0.5 font-semibold text-emerald-950">
                      100% Full Marks
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={autoSumTotals}
                      onChange={(e) => setAutoSumTotals(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[#9B1C2E]"
                    />
                    Auto-sum into total scores
                  </label>
                  <button
                    type="button"
                    onClick={openQuestionSetup}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/80"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Edit Questions
                  </button>
                  <button
                    type="button"
                    disabled={savingQMarks||changedTotals}
                    onClick={handleSaveQuestionMarks}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingQMarks ? 'Saving...' : 'Save Question Marks'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto mark-sheet">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/80 text-slate-500">
                    <tr>
                      <th className="sticky left-0 z-10 bg-slate-50 px-4 py-3 text-[11px] font-semibold uppercase tracking-wider">
                        Student
                      </th>
                      {questions.map((q) => (
                        <th key={q.id} className="min-w-[88px] px-2 py-2.5 text-center">
                          <div className="font-bold text-slate-800">
                            {q.label}{' '}
                            <span className="font-mono-num font-normal text-slate-400">
                              /{formatScore(q.max_marks)}
                            </span>
                          </div>
                          {q.skill_tag && (
                            <div
                              className="mx-auto mt-0.5 max-w-[96px] truncate text-[10px] font-medium text-slate-500"
                              title={q.skill_tag}
                            >
                              {q.skill_tag}
                            </div>
                          )}
                        </th>
                      ))}
                      <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider">
                        Sum
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedEntries.map((row) => {
                      const absent = scoreDrafts[row.student_id]?.absent ?? row.absent === 1;
                      let rowSum = 0;
                      let anyLogged = false;
                      const qTotalPossible = questions.reduce((s, q) => s + q.max_marks, 0);

                      for (const q of questions) {
                        const rawStr = (qDrafts[`${q.id}:${row.student_id}`] ?? '').trim();
                        if (rawStr !== '' && Number.isFinite(Number(rawStr))) {
                          rowSum += Number(rawStr);
                          anyLogged = true;
                        }
                      }
                      const rowPct = anyLogged && qTotalPossible > 0 ? calcPercentage(rowSum, qTotalPossible) : null;

                      return (
                        <tr key={row.student_id} className="hover:bg-slate-50/50">
                          <td className="sticky left-0 z-10 bg-white px-4 py-2.5 font-semibold text-slate-900">
                            {row.student_name}
                            {absent && (
                              <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                                Abs
                              </span>
                            )}
                          </td>
                          {questions.map((q,colIdx) => {
                            const key = `${q.id}:${row.student_id}`;
                            const valStr = qDrafts[key] ?? '';
                            const num = valStr.trim() !== '' && Number.isFinite(Number(valStr)) ? Number(valStr) : null;
                            const colorCls = getHeatmapInputClass(num, q.max_marks);
                            return (
                              <td key={q.id} className="px-2 py-2 text-center">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max={q.max_marks * 1.5}
                                  id={'mark-'+row.student_id+'-'+(colIdx+1)}
                                  aria-label={row.student_name+' '+q.label}
                                  onKeyDown={e=>navigate(e,row.student_id,colIdx+1)}
                                  onPaste={e=>paste(e,row.student_id,colIdx+1)}
                                  disabled={absent||savingQMarks||changedTotals}
                                  value={absent ? '' : valStr}
                                  onChange={(e)=>{checkpoint(); const value=e.target.value, checked=e.target.checked; setQDrafts(prev=>({...prev,[key]: value,}))}}
                                  placeholder="—"
                                  className={`font-mono-num w-16 rounded-lg px-2 py-1.5 text-center text-xs ring-1 transition focus:ring-[#9B1C2E] focus:outline-none disabled:opacity-35 ${colorCls}`}
                                />
                              </td>
                            );
                          })}
                          <td className="font-mono-num px-4 py-2.5 text-right">
                            {anyLogged ? (
                              <div>
                                <span className={`font-bold ${getScoreColorClass(rowPct)}`}>
                                  {formatScore(rowSum)}/{formatScore(qTotalPossible)}
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {formatPercent(rowPct)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 3: VISUAL ANALYTICS & ZPD ================= */}
      {activeSubTab === 'analytics' && (
        <div className="space-y-5">
          {/* Cohort Top 15% / Middle 70% / Bottom 15% Card */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Top 15% Performers ({cohortLists.top15.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Students at or above the 85th percentile ({pctStats.p85 !== null ? `≥ ${pctStats.p85}%` : 'needs 2+ scores'}).
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {cohortLists.top15.length === 0 ? (
                  <p className="text-xs text-slate-400">Enter at least 2 student scores to identify bands.</p>
                ) : (
                  cohortLists.top15.map((s) => (
                    <span
                      key={s.name}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200/80"
                    >
                      {s.name}
                      <span className="font-mono-num text-emerald-600">
                        {formatPercent(s.pct)} ({formatZScore(s.z)})
                      </span>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Bottom 15% — Priority Support ({cohortLists.bottom15.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Students at or below the 15th percentile ({pctStats.p15 !== null ? `≤ ${pctStats.p15}%` : 'needs 2+ scores'}).
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {cohortLists.bottom15.length === 0 ? (
                  <p className="text-xs text-slate-400">Enter at least 2 student scores to identify bands.</p>
                ) : (
                  cohortLists.bottom15.map((s) => (
                    <span
                      key={s.name}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-200/80"
                    >
                      {s.name}
                      <span className="font-mono-num text-rose-600">
                        {formatPercent(s.pct)} ({formatZScore(s.z)})
                      </span>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Skill / Question Visual Bar Chart + ZPD Panel */}
          {questions.length === 0 || !qAnalytics.hasAnyMarks ? (
            <div className="rounded-2xl bg-white px-6 py-12 text-center ring-1 ring-slate-900/[0.06]">
              <BarChart3 className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-800">
                Skill Charts &amp; Zone of Proximal Development (ZPD)
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                Log question marks in the optional <strong>Question &amp; Skill Log</strong> tab to automatically unlock skill mastery bar charts, full-mark percentages, and ZPD teaching diagnostics.
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab('questions')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                Go to Question &amp; Skill Log
              </button>
            </div>
          ) : (
            <>
              {/* Visual Bar Chart Card */}
              <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-900/[0.06]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Mastery &amp; Full-Marks Visual Breakdown
                    </h3>
                    <p className="text-xs text-slate-500">
                      Shows the percentage of students earning full marks alongside average class mastery.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setAnalyticsView('skill')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        analyticsView === 'skill'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Skill ({qAnalytics.bySkill.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsView('question')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        analyticsView === 'question'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      By Question ({qAnalytics.byQuestion.length})
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  {(analyticsView === 'skill'
                    ? qAnalytics.bySkill.map((s) => ({
                        key: s.skill,
                        title: s.skill,
                        subtitle: s.questionLabels.join(', '),
                        fullPct: s.fullMarksPct,
                        avgPct: s.avgPct,
                        fullLabel: `${s.fullMarksStudents}/${s.attemptedStudents} full marks`,
                        flaggedCount: s.below50Students.length,
                      }))
                    : qAnalytics.byQuestion.map((q) => ({
                        key: String(q.questionId),
                        title: `${q.label} (/${formatScore(q.maxMarks)})`,
                        subtitle: q.skillTag || 'General',
                        fullPct: q.fullMarksPct,
                        avgPct: q.avgPct,
                        fullLabel: `${q.fullMarksCount}/${q.attempted} full marks`,
                        flaggedCount: q.below50Students.length,
                      }))
                  ).map((bar) => (
                    <div key={bar.key} className="space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <div>
                          <span className="font-bold text-slate-900">{bar.title}</span>
                          <span className="ml-2 text-[11px] text-slate-400">{bar.subtitle}</span>
                        </div>
                        <div className="font-mono-num flex items-center gap-3 text-[11px]">
                          <span className="font-semibold text-emerald-700">
                            {formatPercent(bar.fullPct)} full marks ({bar.fullLabel})
                          </span>
                          <span className="font-bold text-slate-800">
                            Avg {formatPercent(bar.avgPct)}
                          </span>
                          {bar.flaggedCount > 0 && (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                              {bar.flaggedCount} &lt;50%
                            </span>
                          )}
                        </div>
                      </div>
                      {/* Dual visual bar: background track, avg mastery bar, solid full-marks bar */}
                      <div className="space-y-1">
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${
                              (bar.avgPct ?? 0) >= 80
                                ? 'bg-emerald-500'
                                : (bar.avgPct ?? 0) >= 50
                                ? 'bg-amber-400'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, bar.avgPct ?? 0))}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#9B1C2E]/80 transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, bar.fullPct ?? 0))}%` }}
                            />
                          </div>
                          <span className="w-20 text-right text-[10px] text-slate-400">
                            Full-marks %
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Zone of Proximal Development (ZPD) Diagnostic */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {/* Strong / Mastered */}
                <div className="rounded-2xl bg-emerald-50/55 p-5 ring-1 ring-emerald-200/80">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-800">
                    <Sparkles className="h-4 w-4" />
                    Strong / Mastered (≥ 80%)
                  </div>
                  <p className="mt-1 text-[11px] text-emerald-900/75">
                    Class is confident here — ready for extension or enrichment.
                  </p>
                  <div className="mt-3 space-y-2">
                    {qAnalytics.bySkill.filter((s) => s.zone === 'strong').length === 0 ? (
                      <p className="text-xs text-emerald-800/60">No skills ≥ 80% yet.</p>
                    ) : (
                      qAnalytics.bySkill
                        .filter((s) => s.zone === 'strong')
                        .map((s) => (
                          <div
                            key={s.skill}
                            className="rounded-xl bg-white/90 px-3 py-2 text-xs ring-1 ring-emerald-200/60"
                          >
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span>{s.skill}</span>
                              <span className="font-mono-num text-emerald-700">
                                {formatPercent(s.avgPct)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {formatPercent(s.fullMarksPct)} achieved full marks ({s.questionLabels.join(', ')})
                            </p>
                          </div>
                        ))
                    )}
                  </div>
                </div>

                {/* Zone of Proximal Development (50% - 79%) */}
                <div className="rounded-2xl bg-amber-50/70 p-5 ring-1 ring-amber-300/80">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-900">
                    <Target className="h-4 w-4" />
                    Zone of Proximal Development (50–79%)
                  </div>
                  <p className="mt-1 text-[11px] text-amber-950/75">
                    Sweet spot for guided practice in your next lessons — highest learning gain.
                  </p>
                  <div className="mt-3 space-y-2">
                    {qAnalytics.bySkill.filter((s) => s.zone === 'zpd').length === 0 ? (
                      <p className="text-xs text-amber-900/60">No skills in the 50–79% band.</p>
                    ) : (
                      qAnalytics.bySkill
                        .filter((s) => s.zone === 'zpd')
                        .map((s) => (
                          <div
                            key={s.skill}
                            className="rounded-xl bg-white/95 px-3 py-2.5 text-xs ring-1 ring-amber-200"
                          >
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span>{s.skill}</span>
                              <span className="font-mono-num text-amber-800">
                                {formatPercent(s.avgPct)}
                              </span>
                            </div>
                            {s.below50Students.length > 0 && (
                              <p className="mt-1 text-[11px] text-rose-700">
                                Flagged &lt;50%:{' '}
                                {s.below50Students
                                  .map((st) => `${st.studentName} (${st.earned}/${st.possible})`)
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                </div>

                {/* Priority Reteach (< 50%) */}
                <div className="rounded-2xl bg-rose-50/65 p-5 ring-1 ring-rose-200/90">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-800">
                    <AlertTriangle className="h-4 w-4" />
                    Needs Reteaching (&lt; 50%)
                  </div>
                  <p className="mt-1 text-[11px] text-rose-900/75">
                    Foundational gaps requiring explicit whole-class review before moving on.
                  </p>
                  <div className="mt-3 space-y-2">
                    {qAnalytics.bySkill.filter((s) => s.zone === 'reteach').length === 0 ? (
                      <p className="text-xs text-rose-800/60">No skills averaging below 50%.</p>
                    ) : (
                      qAnalytics.bySkill
                        .filter((s) => s.zone === 'reteach')
                        .map((s) => (
                          <div
                            key={s.skill}
                            className="rounded-xl bg-white/95 px-3 py-2.5 text-xs ring-1 ring-rose-200"
                          >
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span>{s.skill}</span>
                              <span className="font-mono-num text-rose-700">
                                {formatPercent(s.avgPct)}
                              </span>
                            </div>
                            {s.below50Students.length > 0 && (
                              <p className="mt-1 text-[11px] text-rose-700">
                                Students &lt;50%:{' '}
                                {s.below50Students
                                  .map((st) => `${st.studentName} (${st.earned}/${st.possible})`)
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================= CONFIGURE QUESTIONS MODAL ================= */}
      <Modal
        open={qConfigOpen}
        onClose={() => setQConfigOpen(false)}
        title="Configure Questions & Skills"
        subtitle="Add each question, its max marks, and the maths skill it tests (e.g. Solving Algebra)."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveQuestionConfig} className="space-y-4">
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {qConfigRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <input
                  type="text"
                  required
                  value={row.label}
                  onChange={(e) =>
                    setQConfigRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                    )
                  }
                  placeholder="Q1"
                  className="col-span-3 rounded-xl bg-slate-50 px-2.5 py-2 text-xs font-semibold ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  value={row.maxMarks}
                  onChange={(e) =>
                    setQConfigRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, maxMarks: e.target.value } : r))
                    )
                  }
                  placeholder="5"
                  className="font-mono-num col-span-2 rounded-xl bg-slate-50 px-2.5 py-2 text-xs font-semibold ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
                <input
                  type="text"
                  value={row.skillTag}
                  onChange={(e) =>
                    setQConfigRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, skillTag: e.target.value } : r))
                    )
                  }
                  placeholder="Skill tag (e.g. Solving Algebra)"
                  className="col-span-6 rounded-xl bg-slate-50 px-2.5 py-2 text-xs ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setQConfigRows((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="col-span-1 flex justify-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  title="Remove question"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setQConfigRows((prev) => [
                  ...prev,
                  { label: `Q${prev.length + 1}`, maxMarks: '5', skillTag: '' },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Question
            </button>
            <button
              type="button"
              onClick={() =>
                setQConfigRows((prev) => [
                  ...prev,
                  ...Array.from({ length: 5 }, (_, k) => ({
                    label: `Q${prev.length + k + 1}`,
                    maxMarks: '5',
                    skillTag: '',
                  })),
                ])
              }
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200"
            >
              + Add 5 Questions
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200/70">
            <input
              type="checkbox"
              checked={syncMaxScore}
              onChange={(e) => setSyncMaxScore(e.target.checked)}
              className="h-4 w-4 rounded accent-[#9B1C2E]"
            />
            Sync assessment Max Score to sum of question marks (
            <strong className="font-mono-num">
              {qConfigRows.reduce((s, r) => s + (Number(r.maxMarks) || 0), 0)}
            </strong>{' '}
            marks)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQConfigOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingQConfig}
              className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
            >
              {savingQConfig ? 'Saving...' : 'Save Question Setup'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= STUDENT FEEDBACK NOTE MODAL ================= */}
      <Modal
        open={Boolean(noteStudent)}
        onClose={() => setNoteStudentId(null)}
        title={noteStudent ? `Teacher Notes — ${noteStudent.student_name}` : 'Teacher Notes'}
        subtitle="Notes saved here automatically inform the AI Student Report generator."
        maxWidthClass="max-w-xl"
      >
        {noteStudent && (
          <form onSubmit={handleSaveStudentNote} className="space-y-4">
            {/* Optional AI Draft Bar */}
            <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/80 sm:flex-row sm:items-center">
              <input
                type="text"
                value={aiHint}
                onChange={(e) => setAiHint(e.target.value)}
                placeholder="Quick cue for AI (e.g. neat algebra, struggled on worded Q4)..."
                className="flex-1 rounded-lg bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200 focus:ring-[#9B1C2E] focus:outline-none"
              />
              <button
                type="button"
                disabled={draftingAi}
                onClick={handleDraftNoteAi}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-rose-300" />
                {draftingAi ? 'Drafting...' : 'Draft with AI'}
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Progress Indicator (optional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MASTERY_OPTIONS.map((opt) => (
                  <button
                    key={opt || 'none'}
                    type="button"
                    onClick={() => setNoteMastery(opt)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      noteMastery === opt
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {opt || 'None'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Assessment Comment
              </label>
              <textarea
                rows={3}
                value={noteComment}
                onChange={(e) => setNoteComment(e.target.value)}
                className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:bg-white focus:ring-[#9B1C2E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-800">
                  Strengths
                </label>
                <textarea
                  rows={2}
                  value={noteStrengths}
                  onChange={(e) => setNoteStrengths(e.target.value)}
                  className="w-full rounded-xl bg-emerald-50/35 px-3 py-2 text-xs ring-1 ring-emerald-200/80 focus:bg-white focus:ring-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Next Steps
                </label>
                <textarea
                  rows={2}
                  value={noteNextSteps}
                  onChange={(e) => setNoteNextSteps(e.target.value)}
                  className="w-full rounded-xl bg-amber-50/35 px-3 py-2 text-xs ring-1 ring-amber-200/80 focus:bg-white focus:ring-amber-500 focus:outline-none"
                />
              </div>
            </div>

            {templates.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                {templates.slice(0, 8).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      const add = (prev: string) =>
                        prev.trim() ? `${prev.trim()} ${tpl.body}` : tpl.body;
                      if (tpl.target_field === 'strengths') setNoteStrengths(add);
                      else if (tpl.target_field === 'next_steps') setNoteNextSteps(add);
                      else setNoteComment(add);
                    }}
                    className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNoteStudentId(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingNote}
                className="rounded-xl bg-[#9B1C2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#821626] disabled:opacity-50"
              >
                {savingNote ? 'Saving...' : 'Save Notes'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
