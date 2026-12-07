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
- Docs: ADR 0028, plus the glow-visualizer and project-file-format skill notes.

**Decisions**
- [ADR 0028](../decisions/0028-effect-clips.md) (proposed):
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
- Scope: motif stage display (ADR 0027) and effect clips need the team's agreement. `STATE.md` must move them out of later phase in the merging PR.
- Coordinate the data shape (`EffectClip`, `effect` discriminator, commands in `src/lib/store/effect-clips.ts`) with the teammate building the timeline.
- Beats come from the score's single time signature. Bars in another meter get a proportional beat.
- Not yet exercised: MP4 export with clips, Safari and Firefox, and 64-part performance with many clip parts.

**Next steps**
1. Review and commit on `feat/motif-detection`, and share ADR 0028 with the team.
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
