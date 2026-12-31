# Scotch Maths Analytics & AI Report Workspace

**Live Public Site**: https://scotch-maths-feedback.loud-eals-v48.workers.dev  
**GitHub Repository**: https://github.com/keyang20010703-stack/scotch-maths-feedback

A clean, 100% English **Teacher-Only** assessment analytics and AI report platform built for a Scotch College Mathematics teacher. Create unlimited classes, import students by name only (no Student IDs), track **Summative** vs **Formative** assessments, compute live class statistics (Mean, Median, Q1/Q3, Top 15% / Middle 70% / Bottom 15% bands, Z-scores), optionally log question-by-question & skill mastery with colour-coded heatmaps + **Zone of Proximal Development (ZPD)** visual diagnostics, and generate Australian-English student reports using 3 flexible AI options.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide icons (`src/`)
- **Backend**: Cloudflare Workers + Hono (`worker/`)
- **Database**: Cloudflare D1 (SQLite) (`migrations/`)
- **AI Engines**: Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` free tier), Google Gemini API (`@google/genai` Interactions API with `store: false`), and 1-click Copy Prompt for Gemini Web

## Key Features

- **Classes Hub (`Classes`)**: Create, edit, and delete unlimited custom classes; click any class to inspect **Summative / Formative / All** class stats, student rankings, mean Z-scores, and full assessment history.
- **Assessments (`Assessments`)**: Separate **Summative** (counts toward grades/rankings) and **Formative** (practice/diagnostic) alongside categories (`Topic Test`, `Quiz`, `Mid-Term Exam`, `End-of-Term Exam`, `Assignment`, `Investigation`). Under *All Classes*, assessments are cleanly grouped by class tiles.
- **Quick Score Sheet**: Sort by Last Name (A–Z / Z–A), First Name, Score / % (High–Low / Low–High), or Z-Score. Live **Mean**, **Median (Q2)**, **Q1 / Q3**, **SD**, **Top 15% / Middle 70% / Bottom 15%** bands, and individual **Z-scores**.
- **Optional Question & Skill Breakdown + ZPD Analytics**: Configure questions (`Q1`, max marks, skill tag), log per-student marks in a colour-coded mastery heatmap (`< 50%` flagged red, auto-sums into total scores while remaining manually overridable), and view automatic **By Skill** / **By Question** full-marks bar charts plus **Zone of Proximal Development (ZPD)** diagnostics.
- **Name-Only Student Roster (`Students`)**: Add or bulk-import students by pasting names (`First Last` or `Last, First`) — zero Student IDs or PINs needed.
- **3-Mode AI Report Studio (`AI Reports`)**:
  1. **Built-in Free AI** (Cloudflare Workers AI Llama 3.3 70B — works immediately with zero API key).
  2. **Google Gemini API Key** (optional custom key in Settings: `gemini-helium`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`).
  3. **1-Click "Copy Prompt & Open Gemini Web"** (use a consumer `gemini.google.com` subscription directly).
  - Includes editable **Custom School Report Format / Guidelines**, 1-click **Copy Narrative**, and **Print / Save as PDF**.

## Deployment (Cloudflare Workers + D1 + Workers AI)

```bash
npm install
npm run db:migrate:remote
npm run deploy
```

> Default teacher passcode: `scotch2026` (changeable anytime under **Settings**).
