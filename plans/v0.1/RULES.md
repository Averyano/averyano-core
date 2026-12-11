# Rules for the v0.1 program (read on every resume)

Owner: user (Chris). Started 2026-12-11. Mode: autonomous, no questions, docs kept current.

## Scope
- Repos: `/Users/admin/Documents/vscode/GitHub/@avery` (branch `v0.1`) and
  `/Users/admin/Documents/vscode/GitHub/three-motion-portfolio` (branch `framework`). Nothing else.
- Never: `git push`, `npm publish`, deploys (wrangler deploy, firebase), history rewrites, deleting user files.
- Commit after every finished slice, on those branches only. Stage files by name; never stage
  `.DS_Store`, `app/` (user's Nuxt leftovers in @avery), `.claude/`, secrets.
- Commit message: conventional, body says what and why; end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Code
- No comments in code (user rule). Explanations go to docs (CLAUDE.md, README, this folder).
- Plain modern JS (ES2022, ESM), no TypeScript, no build step for the framework.
- Framework core has zero runtime dependencies.
- Portfolio port: the site must look and behave exactly as before (Phase C). New visible
  behaviour only in Phase D (routes), as planned.

## Workflow per slice
1. Read PROGRESS.md "Next". Do that slice.
2. Gate: the slice's check command passes (see PLAN.md). Fix until green.
3. Update PROGRESS.md (done, decisions, log line with date), then commit.
4. End of a phase: one code review (`/code-review` low/medium or one reviewer agent),
   fix confirmed findings, note it in the ledger.
5. Unclear point: pick the conservative default, record it under "Awaiting user", keep going.
   Real blocker: record it, move to the next independent slice.
6. When everything in PLAN.md is done: mark `STATUS: DONE` in PROGRESS.md, delete the resume
   cron (CronList → CronDelete), write the final recap.

## Resume
A session cron fires "resume" while idle. On resume: read this file, PROGRESS.md, then the
plan section for the next slice. Don't redo finished slices; trust `git log` + ledger.
