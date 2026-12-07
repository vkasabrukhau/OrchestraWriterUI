# Handoff log — feat/orchestra-glow

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-07 — Orchestra Glow renderer replaces the Canvas 2D glow

**Done**
- `src/lib/visualizer/glow/`: a TypeScript/WebGL2 port of Orchestra Glow 0.1.0. It covers the scene evaluator (prepare, features, signal, track, compose) and the four shader passes (shaders, webgl). The evaluator runs on the transport clock in deterministic 4 s blocks on a 60 Hz grid. The recording's RMS, ensemble response and swells come from the decoded PCM. Generated or absent audio is neutral (0.6).
- `Stage.tsx`, Preview, Customize (Viewer and ArrangementSetup) and `export/mp4.ts` all use one evaluator and one renderer. The WebGL frame is copied into the 2D encode canvas, and guides, labels, legend and caption are drawn over it. `canvas2d.ts` and `FrameEngine` are removed; the guides moved to `guides.ts`.
- `api/audio-cache.ts` and `http.ts`: a replacement recording's PCM is published only after the server registers it, and a per-project generation keeps stale loads out of the cache.
- Review fixes: the export context is released on every path, a lost context throws, a held drag no longer gets link drift twice, a resize error clears, the stage refits on DPR changes, prefetch works on Safari, the feature key ignores the presigned query, and the sample copy evicts in a `finally`.
- New `tests/e2e/glow-visualizer.spec.ts`, plus unit tests for signal, prepare, features, track and the drag hold, and audio-publication tests.

**Decisions**
- ADR 0028 (proposed). It covers the spectral-weighting deferral, using the app's family classifier rather than the library's regex, the neutral drive, reduced-motion and paused-Customize semantics, and hidden parts that keep index and seed.
- The design conflicts with design principle 1 and `.claude/rules/visualizer.md`: recording loudness drives brightness, and pitch, articulation and links are encoded. The owner authorized it; the team must sign off before merging to `main`.

**Open questions / blockers**
- Team sign-off on ADR 0028, followed by updates to `visualizer.md`, the CLAUDE.md MVP table and STATE.md, made in the merge PR.
- The spectral weighting is deferred. Without it, amplitude-derived terms differ by about −8 % to +14 % per note on the demo. The owner should judge whether that matters.
- 18 jsdom component suites can't start on local Node 22.14, because undici needs zstd (Node ≥ 22.15). This already happened before the branch, and those suites have not been run on this branch.

**Next steps**
1. Run the jsdom suites on Node ≥ 22.15: `npx vitest run src/components`.
2. Get team sign-off on ADR 0028, then update the rule, scope table and STATE in the merge PR.
3. Optional: an FFT feature pass for per-pitch spectral weighting, a check in Safari and Firefox, and a real-hardware fps check at 64 parts.

**Verified by**
- `npx vitest run tests/unit src`: 466 passed, plus the 18 environmental suite-start errors. `npx tsc --noEmit` is clean. `npm run lint` is clean on source; the only warning is in an untracked `_tmp` script.
- `npx playwright test` on glow-visualizer, workflow-recording (including the MP4 export), workflow-score-only, open-project and customize-editor: 6 passed against the local dev server.
- Harness checks in the scratchpad:
  - WebGL vs the library's CPU renderer: mean 0.23/255.
  - Evaluator vs `build_scene` with intensity at 1: matches to float precision.
  - `renderMp4` frames vs preview-path frames at the same timestamps: mean 0.4–0.7/255.
  - Full Tchaikovsky 6 sample (17 min): features in 628 ms with stalls of 15 ms or less, cold block about 8–12 ms, compose p99 0.1 ms. With 64 parts, compose p99 is 0.1 ms.

## 2026-12-07 · Customize made intuitive (ADR 0029)

**Done**
- **Walkthroughs:**
  - `docs/plan/user-journey.md` covers the whole app.
  - `docs/plan/customize-workflow-map.md` maps the Customize screen in detail, including before/after.
  - One planner and three reviewer passes.
- **Earlier fixes:**
  - Preview keeps Play in view.
  - Labels clear the on-stage legend.
  - The Import hint matches whether a recording is in.
- **Customize Editor panel:** the whole-piece view is now Display, with three sections:
  - Parts: a new `PartsList`, with search, show/hide per part and section, selecting hidden parts, and the live dynamic.
  - Colors: the encoding sentence and Reset.
  - Stage: size, Labels Off/Sections/Every part, reduced motion, editor-only guides and lock, Reset positions.
- **Part view:** playing/hidden state, a Shown switch, Show only this part.
- **Later phase:** controls and the Timeline clip tracks are hidden behind `SHOW_LATER_PHASE`.
- **Stage:**
  - a 4 px drag slop; the main button only; touch-none;
  - clicking a selected glow again cycles through overlapping ones;
  - `[` `]` pick parts and arrows move them (setup too);
  - an aria-live announcement on selection.
- **Viewer:** Locked and solo notices.
- **Store:** Reset uses the confirmed preset; solo restores the set from before it (also when chained or after undo).
- **Setup:** "Coming later", "Suggested", one caption line, roving tabindex, section names.

**Decisions**
- ADR 0029 (proposed, amends 0027): a parts list returns, later-phase controls are hidden instead of disabled, and setup gets minimal words. The owner may veto the setup words.

**Open questions / blockers**
- **Uncommitted palette/seat experiment.** The owner asked to undo it, but the guard hook blocks discarding it, so the owner has to restore those files to HEAD themselves. The files are `src/lib/visualizer/{scene,seating,labels,guides}.ts` and `glow/compose.ts`; a backup patch is in the session scratchpad. While those files are in the tree:
  - 2 `labels.test.ts` cases fail;
  - typecheck fails in `guides.ts`;
  - e2e clicks at saved seats miss (`glow-visualizer` drag and `customize-editor` glow click). The drag test fails with the committed Stage too.
- **Not done from the reviews:**
  - the ink-3 contrast token;
  - a section color key on the editor stage when labels are off;
  - an e2e for the Stage pointer logic;
  - virtualizing the list at 64 parts.

**Next steps**
1. The owner restores the 5 experiment files to HEAD. Then rerun `npx playwright test tests/e2e/customize-editor.spec.ts tests/e2e/glow-visualizer.spec.ts tests/e2e/workflow-recording.spec.ts`.
2. Get the owner's OK on ADR 0029, especially the setup wording.
3. Add an e2e for drag slop and overlap cycling. Fix the ink-3 contrast app-wide.

**Verified by**
- `npx vitest run tests/unit`: 475 passed. The 2 failures come from the uncommitted experiment. The new `tests/unit/editor/display-panel.test.ts` has 11 tests.
- `npx tsc --noEmit`: clean apart from `guides.ts` (the experiment) and `scripts/_tmp_*`.
- `npm run lint`: clean.
- `customize-editor.spec.ts` passes in full when Violin I is selected from the parts list instead of clicked at its saved seat. `workflow-score-only` passes.
- `glow-visualizer.spec.ts:32` fails with both the committed and the new Stage.
