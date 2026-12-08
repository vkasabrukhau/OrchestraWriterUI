# Handoff log — feat/motif-detection

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-04 — Effect clips: the motif visual as a timeline effect (uncommitted)

**Done**
- Shared contract `src/shared/effect-clips.ts`:
  - `EffectClip` holds a bar + beat span, parts, fade in/out, phrasing, look, per-part looks and mute.
  - `display.motifMode` ("auto" | "clips") and `display.effectClips`.
  - `parseEffectClips` and the score-position helpers.
  - Clips are checked in `src/server/routes/projects.ts` and in `src/lib/export/project-file.ts`.
- Renderer: `src/lib/visualizer/effect-clips.ts` builds the same `MotifRingIndex` from any notes (top line → phrases), and `buildEffectFx` picks the mode.
  - `motif-rings.ts` and `motif-particles.ts` gained a per-ring clip envelope (edge fades or hard cut) and per-style reach, fade over glows, meet on doublings and intensity.
  - The motif key now groups by `keyId`.
  - `Stage`, `mp4.ts`, Customize and Preview are wired to it.
- UI:
  - Placeholder `EffectTrack` row on the part lanes: draw, move, resize, Delete, Cmd/Ctrl+D.
  - New Effects tab (`EffectsPanel.tsx`): mode, clip list, clip editor, per-part look.
  - Commands live in `src/lib/store/effect-clips.ts`, backed by the store's `setEffectClips` and `setMotifMode` (undo + autosave).
- Tests:
  - unit: `tests/unit/motifs/effect-clips.test.ts`, `tests/unit/visualizer/effect-clips.test.ts`
  - API case in `tests/api/projects.test.ts`
  - e2e: `tests/e2e/effect-clips.spec.ts`
- Docs: ADR 0036, plus the glow-visualizer and project-file-format skill notes.

**Decisions**
- [ADR 0036](../decisions/0036-effect-clips.md) (proposed):
  - clips trace any notes (no motif needed);
  - clip times are score bar + beat;
  - edges have a fade per side, where 0 = hard cut;
  - rings are phrases split at rests or every N notes;
  - a new clip's default parts are the selected part, otherwise none;
  - the later clip in the list wins where clips overlap;
  - Automatic/Clips is a toggle, and automatic stays the default;
  - project file version stays 2.
- Minor: `RingEntry.motifId` holds the clip id in clips mode. It was not renamed to `sourceId`, to keep the diff small.

**Open questions / blockers**
- Scope: motif stage display (ADR 0035) and effect clips need the team's agreement. `STATE.md` must move them out of later phase in the merging PR.
- Coordinate the data shape (`EffectClip`, `effect` discriminator, commands in `src/lib/store/effect-clips.ts`) with the teammate building the timeline.
- Beats come from the score's single time signature. Bars in another meter get a proportional beat.
- Not yet exercised: MP4 export with clips, Safari and Firefox, and 64-part performance with many clip parts.

**Next steps**
1. Review and commit on `feat/motif-detection`, and share ADR 0036 with the team.
2. Export a short MP4 with a clip and compare it with Preview.
3. Profile a tutti clip (all parts) against the 60 fps budget.
4. When the timeline lands, swap `EffectTrack` for it and keep the store commands.
5. Maybe: "Add clip from this motif statement" in the Motifs tab.

**Verified by**
- `npm run lint`: clean
- `npm run typecheck`: clean
- `npm test`: 69 files, 600 tests passed
- `npm run test:api -- tests/api/projects.test.ts`: 9 passed
- `npx playwright test tests/e2e/effect-clips.spec.ts tests/e2e/motifs.spec.ts tests/e2e/customize-editor.spec.ts`: 3 passed
- Manual screenshot while playing: rings on the clip's string parts, and "Effect 1 ×1" in the stage key.

## 2026-12-08 — Merged feat/orchestra-glow; effects ported to the WebGL stage and dock

**Done**
- Merged `origin/feat/orchestra-glow` (merge commit `b70b8ae`). Their WebGL renderer, Customize dock, Timeline layers, color groups and palettes are the base; `canvas2d.ts`, `Inspector.tsx` and `PartLanes.tsx` are gone.
- Visualizer: `effects-frame.ts` places effects from the composed frame (drawn seats, drawn colors); `effects-draw.ts` draws rings, particles, rhythm line and trails as a 2D overlay. The Stage has a third canvas (`plus-lighter`), and the MP4 export draws the overlay on the encode canvas. The spotlight is a WebGL shade pass (`GlowFrame.shade`, `SHADE_FRAG`); `drawGuides({ conductorOpacity })` fades the conductor.
- UI: `timeline/EffectsRows.tsx` (motif passages, effect clips); Editor panel `effect` view (`EffectClipContext`); Effects and Motifs sections in Display; E = Insert effect (opens the Timeline); Esc leaves a clip through `useEditorCommands`. "Find similar" uses bars marked on the Timeline ruler.
- Data: effect settings go through the shared strict `parseDisplay` (`readEffectExtras`); preferences hold both `recentEffects` and palettes; project file stays v3.
- Docs/tests: our ADRs renumbered 0027–0030 → 0035–0038; new ADR 0039. Unit tests ported to `effectSprites` + `fakeComposed`; e2e `effect-clips`, `motifs` rewritten for the dock; `glow-visualizer` now expects 3 stage canvases.

**Decisions**
- Full integration, effects as a 2D overlay with the spotlight as a GL pass: [ADR 0039](../decisions/0039-effects-on-the-webgl-stage.md) (proposed).
- Selecting an effect clip clears the part selection, so the Editor panel shows one thing.

**Open questions / blockers**
- `workflow-recording.spec.ts` MP4 export times out at 240 s: ~74% (3,600/3,881 frames) at 4 min, about 15 fps. No effects are drawn in that project (the overlay is skipped), so the merge shouldn't add cost, but there's no same-machine baseline from their branch yet (setting up a worktree with `.env` copied was denied).
- `useEditorShortcuts.test.tsx` "cancelled gesture drag" fails when run with the suite; it fails on `feat/orchestra-glow` too (test isolation).
- Motif-particle model cost: a 64-part tutti note-rings clip spends ~5–10 ms in `motifParticlesAt` per frame, over the 60 fps budget.
- `plus-lighter` in Firefox unverified. The overlay isn't tone mapped. Trail handles use saved seats, not drawn positions. `EffectTrack` drags aren't registered in `src/lib/editor/drag.ts`, so Esc/⌘Z don't cancel them.
- `STATE.md` scope update (effects in scope, ADR 0039) waits for the PR to `main`.

**Next steps**
1. Baseline the MP4 export test on `feat/orchestra-glow`; if it's also slow, raise the timeout or shorten the fixture, otherwise profile `mp4.ts`.
2. Manual check in `npm run dev`: clips on the stage, spotlight dims only the stage, conductor fades under the rhythm line; tune `RING_DESIGN_PX` by screenshot; export a short MP4 with clips and compare with Preview.
3. Profile 64 parts with a tutti clip at 4× CPU throttle; speed up `motifParticlesAt`.
4. Register `EffectTrack` drags with `drag.ts`; fix the shortcut test's isolation.
5. Review ADR 0039 with the team, then open the PR to `main` with the STATE.md update.

**Verified by**
- `npm run lint`: clean; `npm run typecheck`: clean
- `npm test`: 86 files, 804 passed, 1 failed (the existing shortcut test above)
- `npm run test:api`: 6 files, 61 passed
- `npx playwright test` (full): 20 passed, 2 failed, then glow-visualizer fixed (2 passed alone); workflow-recording still fails on the MP4 export timeout
- `npx playwright test tests/e2e/effect-clips.spec.ts tests/e2e/motifs.spec.ts tests/e2e/customize-editor.spec.ts`: 5 passed
- Not done: manual visual check, MP4 export with clips, 64-part profile
