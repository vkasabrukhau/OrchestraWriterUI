# 0031. Customize: a dock of movable, resizable panels

Date: 2026-12-08
Status: accepted (the owner asked for it on 2026-12-07). It amends ADR 0027's
fixed editor layout. Plan: `docs/plan/customize-dock-and-transform-layers.md`.

## Context
The owner wants every part of the Customize editor to be minimizable,
resizable from tiny to very large, and movable: the visualization, the sound
(transport), the notation, the timeline and the side bar.

## Decision
- **Five panels** (`src/lib/editor/dock.ts`, `src/components/editor/Dock.tsx`):
  Stage, Playback, Score (new in Customize), Timeline, Editor.
  - Each has a slim header: drag it to move, double-click it to maximize.
  - Its buttons minimize and maximize, and its ⋯ menu moves the panel, hides
    it or resets the layout (the keyboard path for moving).
- **Model:** columns of stacks. Column widths and panel heights are shares,
  and a panel is open, minimized (a strip) or hidden.
  - A column whose panels are all minimized becomes a rail.
  - One panel at a time can be maximized.
  - The Stage can't be hidden, and the last open panel can't be minimized.
- **Lines push through.** Dragging a line takes room from the nearest panel
  first, then the next, each down to its minimum. A panel can grow until
  everything else is at its minimum.
- **No remounts.** Panels are one flat keyed list, positioned absolutely from
  the pure `layoutDock`. Moving, resizing or crossing the `lg` breakpoint
  keeps the stage's WebGL canvas and the engraved score. Below `lg` the panels
  stack in column order.
- **Playback keeps running without its panel.** `PlaybackClock` and
  `PlaybackShortcuts` are mounted by `CustomizeEditor`, not by the transport
  (`EditorTransport standalone={false}`). The transport sizes itself by its
  panel (container queries).
- **Score panel:** every part (no re-engraving when parts are shown or
  hidden). It is mounted only while open (it starts minimized) and follows
  playback bar by bar.
- **Stored per browser** (`ov:editor-layout:v3`, written on user changes only).
  - A damaged layout is repaired, not reset.
  - From v2 only the render scale carries over.
  - Layout changes are not undoable: undo is for the project.
- **View menu:** a checkbox per panel (Alt+1 Editor, Alt+2 Timeline, Alt+3
  Score, Alt+4 Playback) and Reset layout.

## Consequences
- `useEditor.panels` and `togglePanel` are gone; visibility lives in the
  dock.
- **Not done yet:**
  - focus moves on minimize, maximize and hide;
  - an `aria-live` note after a move;
  - throttling the stage's buffer reallocation during a live resize.
