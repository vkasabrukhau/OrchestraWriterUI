# Handoff log — feat/marker-guide

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-01 — Marker guide and first-visit walkthrough on Sync

**Done**
- `src/components/sync/guide/`: the guide's text and step checks (`content.ts`),
  its state (`useMarkerGuide.ts`) and its UI (`MarkerGuide.tsx`): an intro
  dialog, a seven-step walkthrough docked in the Sync sidebar, and a reference
  dialog. Replaces the "How to sync" popover (`SyncHelp.tsx`, deleted).
- `preferences.markerGuideDone` on the profile (shared type, `PUT /api/me`
  validation, stored-value merge, preferences store).
- The sample project is created at stage `sync` instead of `customize`.
- The pre-sync waiting screen and the empty Markers list point at the guide.
- A rule line in `.claude/rules/sync.md`: keep the guide's copy in step with
  the sync rules.

**Decisions**
- 0042 marker guide (proposed).

**Open questions / blockers**
- The owner asked for the guide to be "a critical part" of setup. It opens by
  itself and returns until finished or dismissed, but it does not block
  "Continue to Customize". Confirm that is strict enough.
- Sample projects created before this change stay at Customize.
- Marker details in the sidebar are 300 px wide in a narrower column and are
  clipped on the right (seen at 1440 px; not caused by this branch).
- `next dev` printed a Next.js security advisory notice for 16.4.3 and exited
  once before starting on retry. Not acted on here.

**Next steps**
1. Try the walkthrough on the Tchaikovsky sample with a real listener and
   tighten the copy where they hesitate.
2. Consider pre-picking a practice bar on the sample project.

**Verified by**
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:api`,
  `npx playwright test` (see the PR for results).
