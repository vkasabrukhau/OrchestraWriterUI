---
name: customize-revamp-traps
description: Customize revamp (setup popup, arrangement, Viewer/Editor/Timeline) plan traps found 2026-12-01; first-visit detection, unvalidated display fields, e2e fan-out
metadata:
  type: project
---
Plan `docs/plan/customize-revamp.md` (branch `customize-revamp`) was reviewed on 2026-12-01. Traps to re-check when its code lands:

- **"No display yet" never means a new project.** The server's parse-score job seeds `display` via `defaultDisplaySettings`, and the client falls back to `defaultDisplay`. So "a missing `display.layout` or display means first visit" must come from an explicit seeded value, such as `layout.confirmed: false`, and not from the field being absent.
- **`parseDisplay` in `src/server/routes/projects.ts` checks the known fields** (visibleParts, positions, colors as hex, glowScale range, and so on) but then returns the whole body. Unknown fields such as a new `layout` are stored unchecked unless the route adds a check.
- **Round 3 (2026-12-01):** if the phase is derived live from `layout.confirmed` and Confirm writes it inside [B]'s undo gesture, then the first Ctrl+Z in [C] reverts it to `false` and throws the user back into [A]. Check that the phase is latched at load, or that `confirmed` is kept out of undo history.
- The info map's score time is in **seconds**, not beats. Clip times stored "in beats" need a conversion through `infoMap.tempo`.
- Editor shortcuts (`useEditorShortcuts`) are mounted inside `EditorChrome`. Not rendering the chrome in [A]/[B] turns off Ctrl+Z there, which protects [B]'s gesture. Hiding the chrome with CSS would leave the shortcuts on.
- **Several e2e specs go through Customize** (workflow-score-only, workflow-recording, open-project, sync-workspace, api-isolation). A new gate in front of the editor breaks all of them unless `tests/e2e/helpers.ts` gets a pass-through step.
- **Fixtures:** only orchestra-demo and Tchaikovsky 6 exist. There is no quartet or band score.
- **Owner literalism:** the owner asked for "no additional ui outside of what I mentioned" in setup. Treat the workflow header, eye toggles and tooltips in [A]/[B] as additions. Basic must include "general shapes" (glowScale has no other home once Inspector is retired).
- **Round 2 (2026-12-01) traps:** the project store has one module-level `gesture`. Stage drags call `beginGesture`/`endGesture`, and so does `restoreDisplay`, which nulls it. A "whole [B] = one undo step" gesture therefore breaks on the first drag. Back also needs a cancel that drops the recorded snapshot.
- `WorkflowNav` and `EditorChrome` render in `WorkflowFrame` outside `ProjectLoader`. Hiding them by phase needs a store that the frame reads, plus no render before the display loads (otherwise the header flashes).
- The `view.instruments/properties/lanes` commands (Alt+1/2/3) point at the panels being retired, so "keep all commands" is false.
- `PianoRoll` uses `useProject(s => s.sync)!` and the recording waveform. Score-only projects have no sync, so the Timeline pitch map needs a score-time path.
- Re-parsing a score re-seeds the whole display (`parse-score.ts`). Mock projects have `display: null`, so the client fallback applies.

**Why:** These were real gaps in the plan, and each would ship a broken or off-brief flow.
**How to apply:** Grep for these when reviewing customize-revamp code. Related: [[owner-intent-priority]], [[recurring-review-findings]].

**Implementation review (2026-12-01, scaffold commits 2f6f384..6a63ce6):** most plan traps were handled (phase latched per infoMap, `confirmed` kept out of undo in `restoreDisplay`, `cancelGesture`, chrome not rendered in setup, e2e helper plus built projects seeded as confirmed). New traps to re-check:
- `customize-ui` phase lives across routes. If [B] is opened from [C] and the user leaves with browser Back, the phase stays "arrangement", so Preview → Customize reopens [B] with no header. Reset to "editor" on unmount when `arrangementFrom === "editor"`.
- The Timeline `PitchMap` memoizes `buildRollIndex` on the whole `display` object. Every drag frame then rebuilds the index and redraws. Key it on `display.sections`, and the drawing on `visibleParts` and `sectionColors`.
- "Range" controls were single-thumb sliders. The owner asked to "set a range", so the feature phase needs two thumbs.

**Implementation round 2 (2026-12-01, after 7839be7):** POSITIVE. All round-1 fixes verified. Residual nits for the feature phase:
- Arrangement edits autosave mid-gesture. A refresh in [B] makes the seated display the new gesture base (so Back keeps the preset seating). A refresh in [B] opened from the editor lands in [C] with the unconfirmed seating saved and nothing to undo.
- Timeline clips (`customize-ui` transforms/effects) survive route changes but not reloads, and they are not in undo or `.ovproj`. This is accepted scaffold state (plan §7.3).
- `npx vitest` on local Node 22.14 reports 18 "unhandled errors" from the undici/jsdom worker start, while all 442 tests pass. This is the known local-Node issue, not a regression.
