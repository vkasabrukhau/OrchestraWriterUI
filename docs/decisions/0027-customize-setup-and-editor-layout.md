# 0027. Customize: setup flow, then Viewer, Editor panel and Timeline

Date: 2026-12-01
Status: proposed

## Context
The owner redesigned Customize (`docs/plan/customize-revamp.md`):
- a minimal setup flow (style, then instrument arrangement);
- an editor in three parts, modeled on Premiere and on the Sync page:
  - a Viewer;
  - one vertical Editor panel;
  - a Timeline with a pitch map, a Main track, transform clips and effect
    clips.

The owner wants it simple, clean and effective, with no padding or filler.
Some of the requested controls are later phase (ADR 0001):
- hue, brightness and saturation mappings;
- movement;
- transforms;
- effects;
- the Abstract style.

## Decision
- **Setup runs on the first visit only.**
  - New projects get `display.layout = { style, preset, confirmed: false }`.
    The server's parse job, the client's `defaultDisplay` and the mock API
    (through the client fallback) all set it.
  - `confirmed: false` opens the style chooser, then Arrangement.
  - Confirm sets `confirmed: true`, outside the undo history.
  - A display with no `layout` (projects made before this ADR) opens
    straight in the editor.
  - Arrangement can be reopened from the editor's tool bar.
  - Replacing the score re-seeds the display, so setup runs again.
- **Setup screens show only what the owner described.**
  - Neither the workflow header nor the editor tool bar is rendered there.
  - The chooser is two cards, Abstract and Standard. Abstract is disabled
    for now.
  - Arrangement has a preset row on top, the parts with their section color
    on the left, the stage in the middle, and Back and Confirm at the bottom.
- **Undo during Arrangement.** It holds one store gesture while it is open:
  - Confirm records one undo step.
  - Back restores the positions it opened with and records nothing
    (`cancelGesture`).
  - Undo and redo never change `layout.confirmed`.
- **Presets** (`src/lib/visualizer/arrangements.ts`) re-seat the score's real
  parts. `detectArrangement` suggests one from the sections and the part
  count. Symphony orchestra is the old `defaultPositions`.
- **The editor layout:**
  - the Viewer with a render scale (Full, ½, ¼; per browser), on the left;
  - the Timeline under it;
  - the Editor panel on the right, at full height.
- **Retired:** the Instruments panel, the Properties panel and the part
  lanes. Their part fields move to the Editor panel's Part context, and
  section colors and glow size to Basic.
- **Tool bar:** undo/redo, Arrangement, a `⋯` menu holding every menu
  command, and Continue to Preview. The menu bar and the project name leave
  the bar; Rename is in `⋯`.
- **Shortcuts:** Alt+1 toggles the Editor panel and Alt+2 the Timeline;
  Alt+3 and Find instrument (⌘K) are removed.
- **The pitch map** reuses the Sync roll's pure model (`src/lib/sync/roll.ts`)
  on the score's clock. It works without a recording.
- **Timeline clips** are kept in score seconds, so re-aligning the recording
  doesn't move them. In the scaffold they live in view state and are not
  saved.
- **Later-phase controls** (mappings, movement, transforms, effects,
  Abstract) are laid out but disabled. Defaults stay: hue = section,
  brightness = written dynamic. Turning any of them on needs its own ADR and
  a STATE.md change on `main`.

## Consequences
- Supersedes the layout parts of ADR 0022 (docked panels, menu bar) and ADR
  0023 (the window's tool bar contents, panel sizes). The colors, the
  bordered window and the header on the other steps stand.
- `.claude/rules/ui.md` changes:
  - "instrument list left, visual layout center, settings right" becomes
    "Viewer and Timeline left, Editor panel right";
  - Customize's setup screens are the one place without the workflow header.
- The panel sizes move to `ov:editor-layout:v2`; v1 sizes are dropped.
- `DisplaySettings.layout` is optional, so the project file stays at version 1.
