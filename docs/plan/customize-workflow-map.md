# Customize: workflow and functionality map

As built on `feat/orchestra-glow` (2026-12-07), from the code and a live walk
in Chromium. Source of the design: ADR 0027, `docs/plan/customize-revamp.md`.
Requirement 4 (MVP): one style; adjustable colors and positions; choose which
sections and parts are displayed and where; every part independently
selectable and movable; up to 64 parts; start from a labeled seating layout;
brightness = written dynamic; hiding a part changes the visual, not the audio.

## 0. Entry

| How the person arrives | What opens |
|---|---|
| Sync → Continue to Customize, Import (score only) → Continue | first visit: setup; later: editor |
| Step bar "Customize", Preview → Edit display | same rule (`display.layout.confirmed`) |
| Project made before ADR 0027 (no `layout`) | editor directly |
| Score replaced on Import | display re-seeded, setup runs again |

The phase is mirrored in the URL hash (`#style`, `#arrangement`) with
replaceState, so browser Back leaves Customize rather than stepping back.

## 1. Setup, screen 1: style chooser (`setup/StyleChooser.tsx`)

- No workflow header, no tool bar, no visible heading (sr-only "Choose a
  style"), no explanatory text (owner spec).
- Two cards: **Abstract** (aria-disabled, 50 % opacity, click does nothing,
  still focusable) and **Standard** (autofocus; click → Arrangement).
- Arrow keys move focus between the cards.
- No way out except the browser (no Back to Sync/Import, no header).

## 2. Setup, screen 2: Arrangement (`setup/ArrangementSetup.tsx`)

- No header; sr-only heading "Choose an arrangement".
- **Preset row** (radiogroup): Chamber orchestra, Symphony orchestra, String
  orchestra, Chamber group, Small ensemble, Wind symphony, Brass ensemble,
  Percussion ensemble. The suggested one (from `detectArrangement`) is first
  and marked with a 6 px dot (aria-label "(suggested)"), no visible word.
  Picking a preset re-seats every part immediately.
- **Parts list** (left, 220 px): parts grouped by section with a color dot.
  Clicking toggles selection (highlights the glow). No visibility, no colors
  here ("Colors can't be changed here").
- **Stage**: every part lit at 0.55 (previewAll), labels "every part", no
  legend; click selects, drag moves. Nothing says the glows are draggable
  except the stage's aria-label.
- **Back** (ghost, bottom left): cancels the gesture (positions restored),
  returns to the style chooser (first visit) or the editor (from the editor).
- **Confirm** (bottom right): one undo step; sets `layout.confirmed`; opens
  the editor. From the editor, presets include "Original seating".

## 3. Editor (`editor/CustomizeEditor.tsx`)

Layout (lg+): workflow header → tool bar → [Viewer over Timeline | Editor
panel]. Splitters resize the Editor panel width and Timeline height (sizes in
`ov:editor-layout:v2`). Narrow: stacked.

### 3a. Tool bar (`components/editor/EditorChrome.tsx`)
| Control | Does |
|---|---|
| Undo / Redo (icons, ⌘Z / ⇧⌘Z) | project history (positions, colors, visibility, sections, glow size, labels…) |
| Arrangement | reopens setup screen 2 from the editor |
| `⋯` | every command, in submenus: File, Edit, View, Playback, Parts, Help |
| Continue to Preview | sets stage, navigates |

`⋯` contents (the only place for most of them):
- **File**: New project, Open project file… (⌘O), Save (⌘S), Rename project…,
  Export… (⇧⌘E), Back to library.
- **Edit**: Undo, Redo, Deselect (Esc), Reset selected part, Reset all
  positions, Reset all colors.
- **View**: Editor panel (⌥1), Timeline (⌥2), **Part labels**, **Label by**
  (Sections / Every part), **Seating guide**, **Dynamics legend**, **Lock
  layout** (L), Full screen stage (F), Theme (Light/Dark), **Reduced motion**.
- **Playback**: Play/Pause (Space), Go to start (Home), ±5 s (⇧←/⇧→),
  Go to bar… (⌘G), Loop, Speed (1×, 0.75×, 0.5×), Mute (M).
- **Parts**: Hide/Show selected part (H), Solo selected part (S), **Show all
  parts**, **Show sections** (checkbox per section), Move selected to
  section, Use section color.
- **Help**: Keyboard shortcuts (?), How the display works.

### 3b. Viewer (`editor/Viewer.tsx`)
- Render scale Full / ½ / ¼ (per browser; full screen always full), Full
  screen (F).
- **Stage**: paused → every visible part lit at 0.55 (so you can see what you
  arrange); playing → real activity. Click a glow selects it (switches the
  Editor panel to that part); click empty space deselects; drag moves (one
  undo step); arrow keys nudge when the stage is focused (⇧ = ×5; the panel's % fields step ×10). Lock
  layout disables dragging.
- **Hidden parts are not drawn**, so they can't be clicked or selected.
- Overlays: labels (sections or every part), seating arcs, conductor, pp→fff
  legend (top-left).
- **Transport** (`EditorTransport`): skip back, play, skip forward, loop,
  time, waveform scrubber, bar N / M, speed, mute, source ("Uploaded
  recording" / "Generated from score").

### 3c. Timeline (`timeline/Timeline.tsx`)
- Zoom −/+ (and ⌘/Ctrl + wheel), bar ruler (click seeks), pitch map (notes
  colored by section, read-only), playhead.
- **Main** track: one bar for the whole piece; click → Editor panel shows Main.
- **Transforms +** / **Effects +**: add clips at the playhead; clips can be
  selected, moved, resized, deleted. **Scaffold**: they are view state only,
  not saved, and change nothing on the stage (ADR 0027). Their Editor panel
  context shows only disabled controls.

### 3d. Editor panel (`editor/EditorPanel.tsx`)
Header: title + kind ("Main · Whole piece", "<part> · Part", "Transform",
"Effect"), ← Back to Main when not on Main.

**Main context** (nothing selected), collapsible sections:
- **Basic**
  - Colors: one swatch per section present (live, native color picker).
  - Shape: "Glow" (disabled select). Size: slider 60–140 % (live).
  - Color components: Hue = Section, Brightness = Dynamics, Saturation =
    Fixed, each with a Range slider — **all disabled** (later phase).
- **Movement**: Shake, Shake with, Pull toward, Strength, Together — **all
  disabled** (later phase).
- **Effects**: "No effects yet."

**Part context** (a glow clicked):
- Visible (eye icon button), Section (select), Color (swatch + hex, Reset when
  custom), Position X / Y (%; ↑/↓ step 1, ⇧ 10).
- No name of the dynamic now, no solo, no way to pick a *different* part
  except on the stage.

## 4. Where things are vs where a first-time user looks

| Task (MVP) | Where it is today | Steps |
|---|---|---|
| Change a section color | Main → Basic → Colors | 1 |
| Change one part's color | click glow → Color | 2 |
| Move a part | drag glow | 1 |
| Hide a part | click glow → eye, or H | 2 |
| **Show a hidden part again** | ⋯ → Parts → Show all (re-shows *every* part) | 3, and loses other hiding |
| Hide/show a whole section | ⋯ → Parts → Show sections → ✓ | 4 |
| Find a part by name (e.g. "Harp") | no list; hunt for its glow / label | — |
| Labels on/off, by section or part | ⋯ → View → … | 3–4 |
| Reset positions / colors | ⋯ → Edit → … | 3 |
| Change glow size | Main → Basic → Size | 1 |
| Pick a different seating preset | Arrangement (leaves the editor) | 2+ |

## 5. Problems found (ranked)

1. **No parts list in the editor.** Requirement 4 and the spec's Customize
   screen ("instrument list left") expect one; ADR 0027 retired it on purpose,
   so restoring it is an owner decision (ADR 0029). Without it: hidden parts are
   unreachable one by one, parts can't be found by name, section visibility is
   four clicks deep in a menu, and 64-part scores are unmanageable.
2. **Common MVP toggles are buried in `⋯`**: labels, label mode, seating
   guide, legend, show sections, show all, resets.
3. **Later-phase controls dominate the panel**: of ~20 controls on Main, 13
   are disabled (Shape, 3 mappings × 2, Movement × 5) plus an empty Effects
   section; the Timeline offers working "+" buttons that create clips which do
   nothing and vanish on reload.
4. **Panel naming is editor jargon**: "Main · Whole piece", "Basic", "Color
   components".
5. **Setup has no words**: Abstract looks clickable, the suggested preset is a
   dot, nothing says glows can be dragged, no visible way back.
6. **Part context lacks context**: no current dynamic or playing state, no
   "show only this part" (solo exists only as S / menu).
7. **Render scale** "Full / ½ / ¼" has no explanation.

## 6. Found by the reviewers (not in the first pass)

- No keyboard or screen-reader way to select a part; arrows with nothing
  selected seek playback.
- Reset (all / selected part) used the default seating, not the chosen preset.
- Solo is saved (it reaches the video) and ending it re-showed every part.
- A click with 1 px of jitter moved a part and added an undo step; right-click
  dragged; overlapping glows left the farther one unreachable.
- Part labels are saved; seating guide, legend and lock are editor-only, and
  the menu didn't say so.
- Shortcut hints contradicted the keys (Back 5 s "←"; dialog "Skip 30 s").
- Color swatches had no visible focus; a "disabled" swatch still worked.

## 7. What changed (ADR 0029, commits 54fe30d..a382c4e)

| Task | Before | After |
|---|---|---|
| Show a hidden part again | ⋯ → Parts → Show all (re-shows every part) | Parts list: its eye button, 1 click |
| Hide / show a section | ⋯ → Parts → Show sections → ✓ | Parts list: the section's eye, 1 click |
| Find a part by name | hunt on the stage | Parts list search (over 12 parts) |
| Select a part by keyboard | impossible | Parts list (Tab), or `[` `]` on the stage |
| Labels on/off, by section or part | ⋯ → View → … | Stage → Labels: Off / Sections / Every part |
| Seating guide, legend, lock | ⋯ → View | Stage → "Only while editing" switches |
| Reset positions / colors | ⋯ → Edit | under Stage / Colors, and still in ⋯ |
| Solo | S or ⋯, no sign on screen, ending it lost hides | "Show only this part"; a notice on the Viewer; ending restores |
| Later-phase controls | 13 disabled controls, clip tracks that did nothing | hidden (`SHOW_LATER_PHASE`) |
| Setup | no words | "Coming later", "Suggested", one caption line |
