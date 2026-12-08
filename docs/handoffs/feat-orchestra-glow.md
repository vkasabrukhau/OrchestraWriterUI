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

## 2026-12-07 — ADR 0030: color groups, transforms on the Timeline, pull toward a point

**Done**
- **Data and engine:**
  - `src/shared/display.ts` defines the groups, rules, movement and transforms, and the strict reader the server, mock and `.ovproj` share.
  - The renderer evaluates the rules (hue, saturation and brightness by pitch, part or dynamic, in OKLCH), transforms in score time, and the affine pull. Stage drags invert the pull.
- **Store:** groups (create, rename, delete, rule, move, ungroup), movement and transforms are all undoable display edits.
- **Customize UI:**
  - Panel: Color groups, the Group view and Movement; the Transform view (bars, fades in beats, applies to, Replace / Add to, Color / Movement / Size, Play this passage).
  - Parts list: Select mode, then Make a color group.
  - Timeline: the Transforms track. Drag across the ruler or the pitch map to mark bars, then Add transform (or T). Clips snap to bars, drag and stretch, take arrows and Delete.
  - Viewer: pick a pull point (Esc cancels) and drag the ⌖ marker.
- **Legend honesty:** a line on the stage and in the MP4 for every rule or transform that changes what color or brightness means. Made groups name their parts. The labels-off video key lists groups. Labels drop the dynamic for remapped parts.
- **Reviewer:** findings 1–8 and most nits fixed (commits f5663ef, 2065ae6, f5ee234).

**Decisions**
- ADR 0030 is accepted by the owner, with these defaults:
  - one group per part;
  - brightness can be remapped (default = written dynamic);
  - pull applies to the whole piece and in transforms, capped at 60 %;
  - transforms snap to bars;
  - labels still group by section.
- `ui.md` and `visualizer.md` are amended. The CLAUDE.md scope table and STATE.md change only at merge.

**Open questions / blockers**
- **Stash:** stash@{0} holds the palette/seat experiment the owner asked to undo. Drop it or pop it only with the owner.
- **Not done:**
  - A new transform is not one undo step until deselected.
  - Labels use base colors, not the per-frame `composed.colors`, which nothing reads yet.
  - ⌘Z during a drag splits later moves into many undo steps.
  - Esc in pick mode also deselects a selected part.
- **Effects** stay undefined and hidden.

**Next steps**
1. The owner tries the flow: Select → Make a color group → hue by pitch; drag bars on the ruler → Add transform → Color / pull.
2. Decide whether labels should take per-frame colors (wire `composed.colors`, or drop it).
3. Make a new transform one undo step; guard the gesture against ⌘Z mid-drag.
4. At merge: STATE.md row 4 and the CLAUDE.md scope table (groups, rules and transforms move out of "later phase").

**Verified by**
- `npx vitest run tests/unit src`: 507 passed.
- `npx tsc --noEmit`: clean apart from `scripts/_tmp_*`.
- `npm run lint`: clean apart from `scripts/_tmp_*`.
- Playwright: customize-editor, glow-visualizer (2), open-project, workflow-recording and workflow-score-only — 6 passed.
- Screenshots of the group, range, transform and pull flows checked by eye.

## 2026-12-08 — Customize dock (ADR 0031) and transforms as layers (ADR 0032)

**Done**
- Dock: every Customize panel (Stage, Playback, Score, Timeline, Editor) can be resized, minimized, maximized, hidden and moved, by drag or menu. The layout is remembered per browser. Separators push through to further panels. The new Score panel shows the engraved score. Playback keeps running with its panel hidden (`src/lib/editor/dock.ts`, `src/components/editor/Dock.tsx`, `src/lib/store/editor-layout.ts`).
- Layers model: transforms are layers applied bottom to top. Each has optional `enabled`, `opacity` and `invert`; ids are unique, and an import drops a bad layer on its own (`src/shared/display.ts`, `display-rules.ts`). Labels take each glow's color per frame, on stage and in the MP4.
- Store: reorder, duplicate, split, paste. A new layer and its first edits are one undo step until the selection leaves it.
- Drags: they register in `src/lib/editor/drag.ts`, so Esc and ⌘Z cancel one without leaving an undo step.
- Keys: one Esc handler with a fixed order: drag → picking → maximized panel → part → Display. Layer keys ⌘C, ⌘V, ⌘D, ⌘K, ⌘[ and ⌘] act only on a selected layer and otherwise stay the browser's.
- Timeline: one row per layer, top first. Each row has a grip, an eye, double-click rename and an opacity badge; clips have fade handles. The Transform panel gets a Layer group and Invert.

**Decisions**
- ADR 0031 (dock) and ADR 0032 (transform layers) are written and accepted per the owner's requests.
- Defaults I chose; the owner can override any of them:
  - The Score panel shows all parts.
  - Split is ⌘K; S and H keep their meanings.
  - ⌘[ / ⌘] are taken at the ends of the stack (no browser Back).
  - Paste falls back to all parts when its targets are gone.
  - Array order is the stack, with no migration.
- Effects are not built here. `origin/feat/motif-detection` owns them, and the Effects track stays hidden.

**Open questions / blockers**
- stash@{0} still holds the palette and seat experiment. Drop or pop it only with the owner.
- Not done:
  - the parts list's dots still show the base color, not the live one;
  - dock: focus doesn't move when a panel is minimized or hidden;
  - no aria-live announcements for layout changes;
  - resize reallocation isn't throttled.
- Merging still needs team sign-off on principle 1 and the MVP table (ADR 0028, 0030, 0032).

**Next steps**
1. The owner tries the layers flow: T, Add to, opacity, eye, ⌘[ / ⌘], ⌘D, ⌘K and ⌘Z mid-drag. Also try the dock: drag a panel header, maximize, Reset layout.
2. At merge: STATE.md row 4 and the CLAUDE.md scope table.
3. Reconcile with `feat/motif-detection` when it lands (Effects track, layer rows).

**Verified by**
- `npx vitest run tests/unit src`: 551 passed.
- `npx tsc --noEmit` and `npm run lint`: clean apart from `scripts/_tmp_*`.
- Playwright: customize-editor (now with the dock and layers steps), glow-visualizer (2), open-project, workflow-recording and workflow-score-only all passed.
- The reviewer agent's findings 1–8 are fixed, with regression tests. Screenshots of the dock and layer rows were checked by eye.

## 2026-12-08 — Timeline tracks and a drifting pull (ADR 0033)

**Done**
- Timeline as tracks, top to bottom: room for effects, the layers (top first), the whole-piece track (selecting it is Display), and the pitch map.
- Layers (`display.layers`) hold several transforms that don't overlap, and own on/off, opacity, name and order. A new Layer view in the Editor panel shows them.
- Transforms: a passage marked on a layer's row goes on that layer. A transform moves along its row and up or down onto another layer where that layer is free (by drag or Alt+↑ / ↓).
- Pull toward a point now drifts with the music, like the library's harmony links:
  - the core moves by strength × amplitude;
  - the halo follows a lagged amplitude (`F.ampLag` in the track);
  - a silent part sits on its seat.
- Store: `addLayer`, `updateLayer`, `removeLayer`, `moveLayer` (on layers). `addTransform` places transforms on a layer, and edits that would overlap are refused.

**Decisions**
- Owner answers this session:
  - pull drifts like the library;
  - order is effects, then layers, then base;
  - on/off, opacity and order live on the layer;
  - effects: leave room and wait for `feat/motif-detection`.
- ADR 0033 written; it supersedes the layer model of ADR 0032.

**Open questions / blockers**
- The pull's 60 % cap is unchanged. Strong pulls only reach it at ff. Check with the owner whether the drift feels strong enough.
- stash@{0} (the palette experiment) is still there for the owner to drop.
- The dock and parts-list follow-ups from the previous entry are still open.

**Next steps**
1. The owner tries:
   - marking passages on different layers, then moving a transform between layers;
   - the Layer view (on, opacity, Up/Down);
   - a pull while playing.
2. When `feat/motif-detection` merges, add the effects rows above the layers.
3. At merge: STATE.md row 4 and the CLAUDE.md scope table.

**Verified by**
- `npx vitest run tests/unit src`: 560 passed.
- `npx tsc --noEmit` and lint: clean apart from `scripts/_tmp_*`.
- Playwright: customize-editor (rewritten Timeline step) and glow-visualizer (2), open-project, workflow-recording and workflow-score-only passed.
- Timeline and Layer view screenshots checked by eye.

## 2026-12-08 — Color ranges by their ends, and palettes (ADR 0034)

**Done**
- A color group's varying hue is set by two end colors ("At low" / "At high"), with Swap ends, Long way round, and Use ± spread. The ends set the hue only. Parts keep their own shade, and brightness still follows the dynamic.
- Palettes:
  - presets Concert, Warm, Cool, Pastel and Vivid;
  - the user's own (up to 24 × 12 colors), saved in account preferences.
- A ▾ beside every color picker in Customize offers the active palette.
- Display → Palettes chooses a palette, applies it to the color groups (one undo step), and makes, edits, duplicates and deletes your own (with an Undo toast).
- Preferences now PUT only the changed keys.

**Decisions**
- Owner answers this session:
  - pick the two end colors;
  - presets Concert plus Warm, Cool, Pastel and Vivid;
  - palettes saved to the account;
  - swatches by every picker plus apply to groups.
- Ends change the hue only, not lightness (reviewer: lightness would be a later-phase brightness gradient). ADR 0034.

**Open questions / blockers**
- No API test for `PUT /api/me` with palettes: Docker isn't available here. Add one to `tests/api` when it is.
- A failed preferences save is still silent.
- "Palettes…" in the popover jumps to Display and leaves the group view.

**Next steps**
1. The owner tries:
   - a range by its ends;
   - applying Cool or Vivid;
   - making a palette from the groups.
2. Add the API test and a toast when a preferences save fails.

**Verified by**
- `npx vitest run tests/unit src`: 573 passed. tsc and lint are clean.
- Playwright: palettes (new), customize-editor, open-project and workflow-recording passed. glow-visualizer and workflow-score-only passed before the review fixes.
- Screenshots of the popover, the range ends and the Palettes section checked by eye.
