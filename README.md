# Scotch Maths Feedback

**Live Public Site**: https://scotch-maths-feedback.loud-eals-v48.workers.dev  
**GitHub Repository**: https://github.com/keyang20010703-stack/scotch-maths-feedback

A clean, private student assessment score and feedback portal built for a Scotch College mathematics teacher. Teachers record exam/test scores, write structured feedback (teacher comment, strengths, next steps), reuse Maths comment bank chips, and publish results when ready. Students sign in privately with their personal Student Code & PIN to view **only their own** scores, progress chart, and teacher feedback.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide icons (`src/`)
- **Backend**: Cloudflare Workers + Hono (`worker/`)
- **Database**: Cloudflare D1 (SQLite) (`migrations/0001_init.sql`)
- **Hosting**: Cloudflare Workers Static Assets + D1

## Privacy & Security

- Passcodes and student PINs are salted & hashed with PBKDF2-SHA256 (`crypto.subtle`).
- Sessions are stored in D1 with `HttpOnly`, `SameSite=Lax`, `Secure` cookies.
- Every student API endpoint strictly filters by the authenticated `session.studentId` on the server — students can never read another student's scores, feedback, or notes.
- Draft assessments stay hidden until the teacher clicks **Publish to Students**.
- Students can update their own PIN anytime; teachers can reset forgotten PINs in 1 click.

## Features

- **Student Portal** (`Student Code` + `Personal PIN`)
  - Personal average, published assessment count, and unread feedback indicator
  - Personal score progression chart (SVG)
  - Clean assessment cards showing score, percentage, optional letter grade, progress badge, teacher feedback, *What Went Well*, and *Focus for Next Time*
  - Published **Term Reports** tab with print / Save as PDF report card layout
  - Mark as Read + optional private reflection/goal reply to the teacher
  - Private Teacher Notes tab & self-service Change PIN
- **Teacher Portal** (`Teacher Passcode`)
  - **Assessments**: Create/edit assessments, Draft vs Published toggle, **Split Marking & Feedback Workspace** (`Ctrl+Enter` Save & Next Student), 1-click **Draft with Gemini** assistant, **Quick Score Sheet** for fast bulk score entry, 1-click Maths Comment Bank chips, and CSV export
  - **Students**: Class filter, individual student profile & score trend chart, private general progress notes, add single student, bulk import with auto-generated unique 4-digit PINs + downloadable Login Slips CSV, 1-click PIN reset, class management
  - **AI Reports (Gemini)**: Synthesise any student's term scores, comments, and classroom habits (Effort, Homework, Participation) into an Australian-English formal school report using your own Gemini API quota (`@google/genai` Interactions API with `store: false` privacy), edit, 1-click copy, print/PDF, and optionally publish privately to the student
  - **Comments**: Customizable reusable Maths feedback snippets (*Feedback*, *What Went Well*, *Next Steps*)
  - **Settings**: Gemini API key & model selection (`gemini-helium`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`) with connection test, branding, sign-in privacy toggles, letter grade display toggle, teacher passcode change, and full JSON backup export (excludes PIN hashes & API keys)

## Local Development

```bash
npm install
npm run db:migrate:local
npm run dev
```

## Deployment (Cloudflare Workers + D1)

```bash
npm run db:migrate:remote
npm run deploy
```

> **Before real classroom use**: Sign in to the Teacher Portal → **Settings** to change the default teacher passcode (`scotch2026`) and uncheck *"Show demo quick-login links on sign-in page"*.
