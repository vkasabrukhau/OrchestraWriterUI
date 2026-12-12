# Handoff log — feat/light-design-language

Append-only. Newest entry at the bottom. Written by `/handoff`.
Also covers `feat/light-design-screens`, which is stacked on this branch.

---

## 2026-12-12 — Paper and ink: the light design language and the ink stage

**Done**
- `feat/light-design-language` (PR #21): one light token set in `globals.css` (`--brass*` renamed `--accent*`, now ink; `--mark` blue for sync markers), `press` / `lift` utilities, restyled `src/components/ui/**` and `src/components/shell/**` (sliding thumb in `Segmented`, the app nav and the step rail via `useThumb`; `PageHeader quiet`), dark theme removed from Settings and the editor's View menu.
- The stage is ink on paper: `src/lib/visualizer/glow/shaders.ts` and `webgl.ts` (`inkOf`, `INK_LIMIT`, `setPaper`), `effects-draw.ts` (`EFFECTS_BLEND`), `labels.ts` (`labelInk`, `LADDER_ALPHA`), `guides.ts`, `Stage.tsx`, `StageThumb.tsx`, `src/lib/export/mp4.ts`.
- Docs: ADR 0048; CLAUDE.md, README, `.claude/rules/ui.md`, `.claude/rules/visualizer.md`, the glow-visualizer skill and the reviewer and visual-engineer agents say depth of color instead of brightness; ADR 0005 superseded, ADR 0002 amended.
- `feat/light-design-screens` (stacked): the per-screen pass. Library, Programs, Program detail, Profile, sign-in/up, 404, Import, Export, Preview, Sync, and in Customize the setup screens, dock, timeline, quick insert, dialogs, and the Parts, Color groups, Palettes, Movement, Color group, Transform and Layer views. The stage end-to-end test counts ink (`stageInk`), not light.

**Decisions**
- ADR 0048 (proposed): one light theme; the interface has no hue; depth of color = written dynamic; Lora only for the music's names; six rules for every screen.
- The redesign is split in two pull requests so the foundation could be checked and merged without waiting for the screen pass.

**Open questions / blockers**
- The screen pass was stopped early. Not restyled: Settings; in the Editor panel the Stage section, the Part view, Effects, Motifs and every effect clip view. Old "brightness / bright / dim / lights up" copy remains in those files, in `src/lib/effects/registry.ts` and in two stage legend notes (the list name "What color and brightness show here" is used by `customize-editor.spec.ts:151`; rename both together).
- Restyled screens were looked at in screenshots at 1440×900 only. Narrow widths, tooltips, the marker guide on its blue wash, marker details in the sidebar and the finished-MP4 row were not looked at.
- A dark stage for video is gone with the dark theme (STATE open question 17).
- `0043-stage-safe-area-and-compact-labels.md` from PR #20 collides with main's 0043; rename to 0047 (STATE open question 18).
- Shared-component requests from the pass that were not done: `Waveform` `playhead={false}` option (Import hides the playhead through Waveform's internals); `Field` `Input` height cannot be overridden through `className` (`h-11` wins); `Toggle` small size keeps a 14 px label; `Panes` minimized summary is `text-ink-4`; `Menubar` overflow menu still has uppercase group labels and a border; `WorkflowFrame` still has a border; `.display` line-height beats `leading-*` utilities.

**Next steps**
1. Finish the screen pass: Settings, then the remaining Editor panel views, then the copy listed above.
2. Look at every restyled screen at 1024 px wide and fix what wraps or clips.
3. Re-measure the stage on software rendering on a quiet machine (see below) and on a real low-end GPU with 64 parts.
4. Decide open questions 17 and 18.

**Verified by**
- `npm test`: 887 passed. `npx eslint src tests`: clean. `npx tsc --noEmit`: clean.
- Stage cost, 64 parts, standalone benchmark of the renderer before and after (Chrome, Metal): 1.5 ms per frame at 1080p and about 4.6 ms at 4K, both before and after. On software rendering (SwiftShader, 720p): about 61–69 ms before and 68 ms after, measured while the machine was busy, so the difference is within noise.
- End-to-end: see the pull requests' CI runs.
