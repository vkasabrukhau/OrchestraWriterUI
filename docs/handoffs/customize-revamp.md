# Handoff log — customize-revamp

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-01 — Customize revamp: scaffold (layout and navigation)

**Done**
- Plan `docs/plan/customize-revamp.md` (3 review rounds, last POSITIVE) and ADR 0027; `.claude/rules/ui.md` updated.
- Setup flow: `display.layout` (optional; new projects `confirmed: false`, server-validated), 9 arrangement presets + `detectArrangement` (`src/lib/visualizer/arrangements.ts`), style chooser and Arrangement (`src/components/customize/setup/`), no header or tool bar during setup (`WorkflowFrame`), one undo step per Arrangement visit (`cancelGesture`, `finishSetup`).
- Editor: Viewer with render scale, Editor panel (Basic/Movement/Effects; Part, Transform, Effect contexts), Timeline (ruler, pitch map, Main, transform clips, effect marks) in `src/components/customize/editor/` and `timeline/`; slim tool bar with one `⋯` menu; Instruments panel, Inspector and part lanes retired.
- Tests: unit (presets, setup history, phase, layout v2, project file), API (`layout` validation), e2e (`customize-editor.spec.ts` covers setup + editor; `passCustomizeSetup` helper; dev badge hidden in e2e).

**Decisions**
- ADR 0027 (proposed): first-visit-only setup, layout, retired panels, Alt+1/Alt+2, later-phase controls laid out but disabled.
- Plan deviations: the pitch map reuses the pure `src/lib/sync/roll.ts` model instead of splitting `PianoRoll` (Sync untouched); narrow screens stack the Editor panel instead of a bottom sheet; the planned `customize-setup.spec.ts` was folded into `customize-editor.spec.ts`.

**Open questions / blockers**
- Mappings (hue/brightness/saturation sources and ranges), Movement, transform settings and Effects need their own ADR plus a STATE.md change on `main`; brightness following anything but the written dynamic breaks the core rule.
- Should the workflow header come back during setup (plan §8 Q1)? Currently hidden per the brief.
- Preset templates are first cuts (e.g. chamber orchestra spreads brass wide); tune on real scores.

**Next steps**
1. Implementation review round 2 (round 1: REVISE, fixes in 7839be7).
2. Feature phase (plan §7): tune presets; real hover samples; persist transforms/effects in `display` with undo; two-thumb range sliders.
3. Team ADR for mappings/movement before wiring them.
4. STATE.md row 4 note in the merging PR.

**Verified by**
- `npm run lint` clean; `npm run typecheck` clean except untracked `scripts/_tmp_*.ts` scratch files (not on the branch).
- `npx vitest run tests/unit src`: 442 passed. `npm run test:api`: 59 passed.
- `npx playwright test`: 15/15 passed before the review fixes; after them the 4 Customize-related specs pass.
- Manual run in a headless browser (desktop and 820 px): setup → Arrangement → Confirm → editor, clips, Arrangement reopen/Back.

## 2026-12-01 — Scaffold review round 2: POSITIVE

**Done**
- Implementation review round 2 passed (owner intent 9, accuracy 8, effectiveness 8, alignment 9). Round-1 fixes in 7839be7 verified.

**Open questions / blockers**
- Nits left for the feature phase:
  - Arrangement's edits autosave while it is open, so a refresh there makes them the new undo base. Hold the display save during the gesture, or note it in ADR 0027.
  - Transforms and effects are view state: lost on reload, not in undo or `.ovproj`, with no hint in the Timeline.
  - Effect marks can't be moved with the arrow keys; transform names truncate early on narrow clips.
  - Range sliders are single-thumb; "set a range" needs two thumbs.

**Next steps**
1. Owner review of the scaffold in the browser.
2. Feature phase (plan §7), starting with persisting transforms/effects and the nits above.

**Verified by**
- Reviewer ran `npx vitest run tests/unit src`: 442 passed. `npx playwright test` after the fixes: 15/15 passed.
