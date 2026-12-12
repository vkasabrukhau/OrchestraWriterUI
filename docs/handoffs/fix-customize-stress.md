# Handoff log — fix/customize-stress

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-12 · Customize stress test: layout, label and interaction fixes

Cut from `feat/effects-design` (86 commits ahead of origin/main, inherited). Committed on
this branch; not pushed.

**Done**
- Stage layout (`src/lib/visualizer/seating.ts`, `arrangements.ts`, `guides.ts`; `clampPosition` in `src/lib/editor/commands.ts`):
  - One `STAGE_SAFE` rect and a shape-preserving `fitToStage`, replacing per-point clamping.
  - Retuned arc radii; "Other" now sits beside the strings, no longer stacked on the left edge.
  - Duplicate string names get separate seats.
- Labels (`src/lib/visualizer/labels.ts`, `src/components/visualizer/Stage.tsx`):
  - Compact one-line labels when a column is crowded.
  - Names capped at `min(150px, 22% of stage width)` with an ellipsis.
  - No tracking or uppercase for Arabic, Hebrew and other joining scripts (`dir="auto"` in the DOM).
  - Side columns start below the percussion top band.
  - The Customize legend scales with stage width.
  - An "All parts are hidden · Show all" overlay (`src/lib/editor/show-all.ts`) in Customize and Preview.
- Editor UI:
  - `Viewer.tsx`: the resolution and full-screen controls show on hover or focus; Playback uses `justify-center-safe overflow-y-auto`.
  - `EditorPanel.tsx`, `fields.tsx`: the Color row fits a narrow panel.
- Interactions:
  - `EffectTrack.tsx`: duplicate uses the platform modifier like undo. A click no longer creates a clip; a drawn span shorter than one bar grows to one bar (`src/lib/store/effect-clips.ts`).
  - New `src/lib/utils/names.ts` (`nextFreeName`) for unique default group, palette and clip names. `renameGroup` refuses a name another group already has.
  - `NeedsScore` explains a failed parse.
  - `Waveform` is a real slider (Home/End, arrows).
  - 3-digit hex is accepted.
  - A blank part name falls back to the instrument name, then the abbreviation, then "Part N" (`src/shared/score/parse.ts`).
- Tests: `resetHistoryForTests` (`src/lib/store/project.ts`) fixes an existing order dependency in `useEditorShortcuts.test.tsx`. The undo history lives outside the store and leaked between tests; it also fails on HEAD when filtered with `-t "editor shortcuts|cancelled gesture"`.

**Decisions**
- "Clear when busy" at density: crowded label columns go compact (name + glyph on one line), not hidden. This is the follow-up STATE.md's known-breakage list names, recorded with `STAGE_SAFE` in [ADR 0043](../decisions/0043-stage-safe-area-and-compact-labels.md) (proposed; 0042 is the marker guide on the integration branch).
- The stress report's "⌘Z doesn't undo with a clip focused" was a test artifact. Playwright's "Desktop Chrome" device reports `userAgentData.platform = "Windows"` on a Mac, so the app expects Ctrl; ⌘Z works on a real Mac. The real inconsistency, duplicate accepting either modifier, is fixed.
- Deferred, not on this branch:
  - Implied "mp" for parts with no written dynamic (`parse.ts:29` `DEFAULT_DYNAMIC`). The label shows a dynamic the score never wrote; changing it changes info-map semantics.
  - Repeat-printed bar numbers on the ruler (1 6 11 16 13 …) are expected behavior.

**Open questions / blockers**
- **Data bug 1 (teammate scope): a failed autosave is lost.**
  - Cause: `flush` (`src/lib/store/project.ts`, around line 335) deletes the kind from `pendingKinds` before the request and never re-adds it on failure. After one failure, `saveNow` (Save button) and the `pagehide` keepalive (around line 1150) are no-ops, and nothing retries when the network returns.
  - Repro: route `PUT /api/projects/:id/display` to 500 once → change a setting → toast "Could not save the project" → click Save: 0 requests sent → reload: the edit is gone.
  - Fix idea: re-add the kind to `pendingKinds` on failure, and retry with backoff and on `online`.
- **Data bug 2 (teammate scope): two tabs silently overwrite each other.**
  - Cause: `PUT /api/projects/:id/display` (`src/server/routes/projects.ts`, around line 147) replaces the whole document with no version check.
  - Repro: tab B sets labels to Sections and shows "Saved". Tab A, loaded earlier, toggles Reduced motion. The server ends with tab A's stale label mode.
  - Fix idea: `If-Match` / `updatedAt` precondition → 409 → reload or merge prompt.
- **Frame rate:** 64-part frame rate fell about 10% (headless, software WebGL: paused 51→46 fps, playing 33→31). A bisect puts it entirely in the new seating: every glow is now fully on stage, where before some were off-canvas. Accept it, or fold it into the existing perf pass in STATE.md?
- **Small stage:** on the small Customize stage (about 466×262), side label columns can still sit over glows near the stage edges (e.g. "Horn in F" over the harp). With 64 labels on a 262 px-tall stage, even compact labels can't fit. Possible follow-ups: fall back to section labels, or add a dark halo behind label text.
- **Not checked in a browser:** the narrow-dock Playback and the 300 px Editor panel fixes are CSS-only.
- **Still possible duplicate names:** a user-typed new group name and `"<palette> copy"` names can repeat.
- **STATE.md (edit on main):** the label-overlap known-breakage line can be narrowed once this merges.

**Next steps**
1. Review the diff and ADR 0043, then open a PR into `feat/effects-design` (or `main`, per the team's merge order).
2. Teammates: data bugs 1 and 2 above.
3. Decide on the 64-part frame-rate cost; measure on a real GPU.
4. Optional: dark halo or section-label fallback for the smallest stages; unique names for typed group names and palette copies.

**Verified by**
- `npm run lint`: clean. `npm run typecheck`: clean.
- `npx vitest run`: 91 files, 892/892 pass.
- `npx playwright test customize-editor effect-clips palettes glow-visualizer workflow-score-only --timeout=300000`: 8/8 pass (2.5 min).
- Stress probes re-run against the generated 64-part and weird-name scores; before and after screenshots are in `/tmp/stress/` (`after-*.png`).
