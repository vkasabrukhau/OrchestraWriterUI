# Customize: a flexible dock, and transforms as layers

Owner's brief (2026-12-07):
1. "Make the sizing of each part of the customizer a lot more flexible:
   minimize parts, make them super large or tiny, or move them around. Each
   part: the timeline, the sound, the notation, the side bar, the
   visualization area."
2. "Make the transforms apply on top of [each other], the way masking or a
   visual transformation works for editing. Make the editing process very
   complete." Also the open items from the ADR 0030 report.

ADRs: 0031 (dock) and 0032 (transform layers).

## Part 1: the dock (ADR 0031)

### Panels
There are five, and each is one movable box with a slim header.

| Panel | What | Can hide | Min open size |
|---|---|---|---|
| **Stage** | the visualization (Viewer without its transport) | no (it can be minimized and maximized) | 120 × 90 |
| **Playback** | the transport: play, time, waveform and scrubber, bar, rate | yes | 160 × 40 |
| **Score** | the engraved score (new in Customize); it follows playback, and a click on a bar starts there | yes | 160 × 80 |
| **Timeline** | ruler, pitch map and transform layers | yes | 200 × 90 |
| **Editor** | the side bar (Display, Part, Group and Transform views) | yes | 180 × 120 |

### Layout model
- The dock is a row of **columns**, and each column is a **stack** of
  panels.
- Column widths are shares of the width, and panel heights are shares of
  their column. Both are saved per browser (`ov:editor-layout:v3`) and
  written only on user changes. View state, never the project.
- Each panel is in exactly one state:
  - **open**;
  - **minimized**: a 24 px strip with its name, which restores it;
  - **hidden**: closed, and re-opened from View, the ⋯ menu or Alt+1…5.
- A column whose panels are all minimized becomes a 28 px **rail**, with
  vertical tabs.
- **Maximize** a panel (its header button, or a double-click on the header)
  to fill the whole editor. Restore it with the same button or Esc.
- The default is today's layout:
  - left column: Stage, Playback, Score (minimized), Timeline;
  - right column: Editor.

### Resize
- The line between two columns, or between two open panels in a column,
  drags. It also works from the keyboard: arrows, Shift for bigger steps,
  Home/End, and a double-click or Enter for an even split.
- There is no upper limit. A panel grows until its neighbours reach their
  minimum. Beyond that, minimize or maximize the others.
- Panel bodies adapt:
  - the Stage keeps 16:9 inside its box;
  - Playback drops the waveform when narrower than 520 px;
  - the Editor and the Score scroll.

### Move
- **Drag a panel by its header.** A blue drop marker shows where it will
  land:
  - above or below another panel (it joins that column);
  - the left or right edge of a column (a new column there);
  - the far left or right of the dock (a new outer column).

  Empty columns disappear, and their width goes to the neighbours.
- **Keyboard and menu:** the header's ⋯ menu offers Move up, Move down,
  Move to the column on the left or right, New column on the left or right,
  Minimize, Maximize, Hide, and Reset layout.

### Rendering
- Panels are positioned absolutely from a pure `layoutDock(model, box)`,
  keyed by panel id. Moving or resizing a panel never remounts it: the
  stage's WebGL context and the engraved score survive.
- Bodies are created by the page and passed in as elements. A live resize
  re-renders only the dock.
- Narrow windows (below `lg`) stack the open panels in column order at
  natural heights. Minimize works there; drag-move does not.

### Commands
- View lists every panel as a checkbox (Alt+1 Editor and Alt+2 Timeline as
  today; Alt+3 Score, Alt+4 Playback), plus Reset layout.
- T (add transform) works whenever the Timeline is open.

## Part 2: transforms as layers (ADR 0032)

> **Superseded in part by ADR 0033:** layers are tracks that hold several
> transforms; on/off, opacity and order belong to the layer; the whole piece
> is its own track at the bottom; the pull drifts with the music.

### Model: adjustment layers with masks
- The color groups and whole-piece movement are the **base**. Transforms
  are **layers** stacked above it, bottom to top, in array order.
- Each layer is evaluated on top of the result below it, like an adjustment
  layer in an image or video editor.
- A layer has:
  - **time**: start and end, in bars;
  - **feather**: the fade in and out;
  - **mask**: who it touches. "Applies to" is all, sections, groups or
    parts, and **Invert** means everyone except those.
  - **blend**:
    - **Replace**: the layer's settings take over;
    - **Add**: its changes are offsets on top: hue turn, saturation,
      brightness, size and pull.
  - **opacity** (0–100 %): how much of the layer's change is mixed in. It
    multiplies the fade envelope.
  - **on/off** (the eye), to compare with and without it. A layer that is off
    keeps its settings and is skipped by the renderer, Preview and the video.
- Overlapping layers compose in stack order, so a higher layer wins (Replace)
  or adds (Add).

### Timeline: one row per layer
- The Transforms area lists the layers top to bottom, with the top layer
  first, as in a layers panel.
- Each row has a header with:
  - the eye (on/off);
  - the name (double-click to rename);
  - the opacity, when it isn't 100 %;
  - a grip to drag the row up or down to reorder (or ↑ / ↓ on the grip).
- The clip shows the blend (Repl / Add) and "Inv" for an inverted mask; an
  off layer is struck through with a dashed clip.
- Clips sit on their layer's row.
- With a part selected, rows that don't touch it are dimmed.

### Editing actions (complete set)

| Action | How |
|---|---|
| Create | Drag across bars on the ruler or the pitch map, then Add transform; or T at the playhead; or "+" on the Transforms header. A new layer goes on top. |
| Select | Click a clip or a row header. Esc goes back to Display. |
| Move / stretch | Drag the body or the edges, snapped to bars. ← / → move by a bar; Shift+← / → change the length. |
| Fades | Drag the fade handles at a clip's top corners, or type beats in the panel. |
| Reorder | Drag the row grip; ⌘] / ⌘[ bring forward or send back; the panel's Forward and Back buttons. |
| Duplicate | ⌘D: a copy right after the clip, one layer up. |
| Copy / paste | ⌘C, then ⌘V pastes at the playhead's bar. |
| Split | ⌘K at the playhead's nearest bar line, inside the clip: two layers with the same settings (S and H keep their meanings). |
| On / off | The eye on the row, the panel's On switch, or Edit → Turn transform off. |
| Opacity | A slider in the panel. |
| Invert mask | A checkbox under "Applies to". |
| Delete | Delete or Backspace on a focused clip, the panel's trash button, or Edit → Delete transform. |
| Loop it | "Play this passage" (loops the clip's bars). |
| Undo | A new layer and its first edits are one undo step until it is deselected. Every drag is one step, and ⌘Z during a drag cancels the drag. |

### Fixes from the ADR 0030 report
1. Creating a transform is one undo step until it is deselected (above).
2. Labels take the glow's per-frame color (`composed.colors`), so "color
   follows pitch" shows in the labels too. (The parts list's dots still show
   the base color.)
3. ⌘Z during a drag: the drag is cancelled (its edits are undone) and the
   pointer is released, instead of each later move becoming its own step.
4. Esc while picking a pull point only cancels the pick. One Esc handler
   (`useEditorCommands`) goes: a drag in progress → picking → a maximized
   panel → the selected part → back to Display. Text fields, menus and
   dialogs keep their own Esc.
5. ⌘C, ⌘V, ⌘D, ⌘K, ⌘[ and ⌘] act only with a layer selected; otherwise, while
   typing, or with text selected, they stay the browser's.

### Not in this work
**Effects** stay hidden. The team's `feat/motif-detection` branch defines
them: an effects library, effect clips and motif particles. Building a second
version here would conflict with it, so the Effects track waits for that
branch to merge.
