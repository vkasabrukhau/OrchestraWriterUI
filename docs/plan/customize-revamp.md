# Customize revamp plan

Branch: `customize-revamp` (from `main` at 05c0395). Owner's brief: setup
popup → arrangement → editor (Viewer, Editor panel, Timeline). Priorities, in
order: the owner's intent, then usability, layout and features. The look is
simple, clean and effective, with no padding, filler text or decoration.

Build order:
1. **Scaffold:** layout and navigation only (this plan, §6).
2. Features, one at a time (§7).

## 1. Flow

```
Sync (or Import) ──▶ Customize
                      │ layout.confirmed === false ─▶ [A] Style chooser ─▶ [B] Arrangement ─▶ [C] Editor
                      │ confirmed, or no layout ───────────────────────────────────────────▶ [C] Editor
[B] Back ─▶ [A]          [C] "Arrangement" button ─▶ [B] (Back from there returns to [C])
[C] Continue ─▶ Preview  (Preview → Customize opens [C] directly)
```

- **First visit only.** A new project's display is always filled in: the
  server does it when it parses the score (`defaultDisplaySettings` in
  `src/server/services/display-defaults.ts`), and the client falls back to
  `defaultDisplay`. So "new" can't mean "no display". Instead, both defaults
  (and the mock API) now seed
  `layout: { style: "standard", preset: detectArrangement(...), confirmed: false }`.
  - `confirmed: false` shows [A].
  - Confirm sets it to `true`.
  - **A missing `layout` means the project predates this branch.** It opens
    straight in [C], keeping its positions and colors.
  - Arrangement can be reopened from the Editor. Re-running setup on every
    visit would cost returning users two clicks each time.
- **One route** (`/projects/[id]/customize`). The phase comes from
  `display.layout` plus local state. While setup is open, the URL hash
  (`#style`, `#arrangement`) is written with `history.replaceState`, so a
  refresh returns to the same phase without adding history entries. The
  browser's Back button then leaves Customize instead of bouncing between [A]
  and [B].

## 2. Screens

### [A] Style chooser
The owner's words: a white popup with no special formatting or words.

- One white rounded rectangle, centered over the empty editor window.
  - The backdrop is the page's paper color with no dimmed editor behind it.
  - There is no title, hint or close button.
- It holds two equal rectangles side by side:
  - **Abstract** and **Standard**: one plain label each, and nothing else
    outside the cards.
  - Each card is a 16:9 preview area with a looping sample visual that plays
    on hover and on keyboard focus. In the scaffold these are placeholders:
    a still frame that animates with a CSS pulse.
- **Abstract** is shown, muted and disabled (`aria-disabled`), with no
  tooltip or extra words. Its hover preview still plays.
- **Standard:** clicking it goes to [B]. Keys: arrows move between the cards,
  Enter picks one.
- Below `sm` the cards stack.
- **No other UI.** In [A] and [B] both the workflow header and the editor
  tool bar (ADR 0023) are **not rendered**, as the owner asked. This is not
  a CSS hide: not rendering `EditorChrome` also unmounts
  `useEditorShortcuts`, so Ctrl+Z can't break [B]'s gesture. To leave: the
  browser's Back button, plus [B]'s Back button. Autosave still runs.
- **How the hiding works:** `WorkflowNav` and `EditorChrome` render outside
  `ProjectLoader`, but the phase depends on `display.layout`, which only
  loads inside it.
  - `WorkflowFrame` reads the phase from the `customize-ui` store, which is
    set once the display has loaded.
  - On `/customize` it renders neither the header nor the tool bar until
    the phase is known, then shows them only in [C]. The header never
    flashes and then disappears.

### [B] Arrangement
One window, the same white rounded rectangle, at nearly the full editor area.
Three regions, plus a footer row.

- **Top bar** (one thin row; preset selection only):
  - Preset chips in a single row that scrolls sideways on narrow screens.
  - The detected preset comes first and is marked with a small dot. There is
    no text label.
  - Presets:
    - Symphony orchestra
    - Chamber orchestra
    - String orchestra
    - String quartet / chamber group
    - Small mixed ensemble
    - Wind symphony
    - Brass ensemble
    - Percussion ensemble
    - Original seating (the score's current positions)
  - Clicking a chip re-seats **the score's actual parts** live, using that
    preset's template.
- **Left column, instruments:**
  - Each row is the part name plus a color dot. The dot uses the section's
    default color for now, which works as a temporary color key.
  - Parts are grouped by section with a thin divider; there are no headers
    beyond the section name.
  - Clicking a row highlights that part on the stage.
  - Colors **can't** be edited here.
  - The list has no visibility toggle. That lives in the Editor's Part
    context.
- **Main area, stage:**
  - The real `Stage` is used, with every part lit at a middle level (paused
    mode), on the dark stage frame.
  - Drag a glow to move it. Arrow keys nudge the selected part.
  - Clicking the active chip again restores its preset after a drag. There
    is no "modified" mark and no "Custom" chip; `layout.preset` keeps the
    last preset clicked.
  - The "Original seating" chip shows only when [B] is opened from [C],
    where it holds the positions [B] was opened with. On a new project it
    would be the same as the detected preset.
- **Footer row:** **Back** at the bottom left goes to [A], and **Confirm**
  at the bottom right saves `layout` and goes to [C]. Nothing else is in the
  footer.
- **Edits and undo:** the store has a single module-level `gesture`
  (`src/lib/store/project.ts`), so [B] owns that gesture for as long as it
  is open.
  - [B]'s Stage is **not** given the per-drag `onMoveStart`/`onMoveEnd`
    handlers. Those would end [B]'s gesture at the first drag.
  - [B] calls `beginGesture` when it opens, then `endGesture` on Confirm,
    which records **one** undo step.
  - A new `cancelGesture()` in the store, used by Back, restores the
    snapshot taken when [B] opened and drops the recorded undo entry.
    Back leaves no no-op step behind.
  - `confirmed: true` is written **outside** the undo history (after
    `endGesture`, with a non-recording edit), and the phase is latched once
    per visit. An undo in [C] therefore never sends the user back to [A].
  - A unit test covers all of this: one step on Confirm, nothing on Back,
    drags with preset clicks in between, and undo after Confirm keeping
    `confirmed`.
- **Narrow screens** (below `lg`): top bar, then stage, then a collapsible
  instrument list, then the footer.

### [C] Editor
It fills the existing editor window from ADR 0023, with the tool bar on top.

```
┌ tool bar: undo redo · Arrangement ··························· ⋯ · Continue to Preview ┐
├──────────────────────────────────────────────────────────┬─────────────────────────┤
│ VIEWER                                                    │ EDITOR (panel)          │
│  stage 16:9, fit · render scale ▾ · fullscreen            │  ▸ Basic                │
│                                                           │  ▸ Movement             │
│  transport: play · time · bar N/M                         │  ▸ Effects              │
├══════════════════════════════════════════════════════════ │                         │
│ TIMELINE                                                  │  (context: Global /     │
│  ruler (bars + time) · zoom                               │   Part / Transform /    │
│  pitch map (piano roll)                                   │   Effect)               │
│  ─ Main         [████████████ whole piece ███████████]    │                         │
│  ─ Transforms   [ T1 ]   [  T2   ]                        │                         │
│                       [ T3 ]                              │                         │
│  ─ Effects        ◆      ◆                                │                         │
└──────────────────────────────────────────────────────────┴─────────────────────────┘
```

- **Tool bar** (slimmed down from ADR 0023):
  - Undo/redo.
  - **Arrangement**, which reopens [B].
  - **Continue to Preview**.
  - The menu bar is dropped, and the project name is removed (renaming moves
    into the `⋯` overflow menu at the end of the bar). Every command keeps
    its keyboard shortcut and stays reachable through that menu.
- **Viewer** (like Premiere's program monitor):
  - The stage is fit to 16:9.
  - The header strip shows a **render scale** (Full, ½, ¼), which lowers the
    canvas resolution while editing. Export always renders at full scale.
  - Also in the strip: fullscreen and the legend toggle.
  - Click a glow to select it, drag to move it, nudge it with the arrows.
  - Selecting a part switches the Editor panel to the **Part** context.
  - The transport (`EditorTransport`) sits under the stage, as in Premiere.
- **Editor panel** (right, full height, resizable like ADR 0023):
  - One vertical panel of collapsible sections, styled like the Sync
    sidebar: uppercase headers and disclosure triangles. Alt-click opens only
    one section.
  - Its header row names the **context**:
    - **Global:** the default, which edits the Main track.
    - **Part:** a selected part.
    - **Transform:** a selected transform clip.
    - **Effect:** a selected effect.
  - Every context other than Global shows a back arrow to Global.
  - Contexts:
    - **Global / Transform:**
      - **Basic:**
        - Section colors.
        - **Shape**: glow size (`glowScale`, live; moves here from the
          retired Inspector). Shape type is a disabled placeholder.
        - Hue, brightness and saturation. Each has a "correlates with"
          selector (pitch, instrument, dynamics, section) and a range.
      - **Movement:**
        - Shake amount.
        - "Shake with" source.
        - Pull toward a point (picked on the viewer) with a strength.
        - Togetherness.
      - **Effects:** a placeholder.
    - **Part:** name, section, color, visible, position (x, y).
    - **Effect:** a placeholder.
- **Timeline** (bottom, under the Viewer, beside the Editor panel, height
  resizable):
  - The **ruler** shows bars and time. Zoom works with Ctrl/⌘ and the scroll
    wheel. The playhead follows playback, and clicking the ruler seeks.
  - The **pitch map** is the piano roll from Sync, read-only here. It works
    for score-only projects too, which have no sync and no waveform; it then
    uses score time and draws no waveform.
  - **Time base:** clip start and end are stored in **score time**, as score
    seconds (the info map's clock), with bars shown on the ruler. A transform stays on its
    passage when the recording is re-aligned. The ruler and the playhead
    convert with `useProjectTiming`.
  - Tracks:
    - **Main:** one clip spanning the whole piece. Selecting it sets the
      Editor panel to Global.
    - **Transforms:** a "+" adds a clip at the playhead. Drag its body to
      move it and drag its edges to stretch it. Overlapping clips stack into
      sub-rows. Each clip has a **Stack** or **Override** mode badge.
      Selecting a clip sets the Editor panel to that transform.
    - **Effects:** a "+" adds a point clip (diamond) at the playhead.
      Selecting one opens the Effect context.
- **Narrow screens** (below `lg`): Viewer, then Timeline, then the Editor
  panel, stacked. The panel becomes a bottom sheet.

## 3. Scope (CLAUDE.md "later phase" rule)

The owner asked for these. The project scope (ADR 0001, `.claude/rules/visualizer.md`)
marks them as later phase:

| Item | Scope today | Plan |
|---|---|---|
| Hue/brightness/saturation tied to pitch etc., with ranges | later phase (custom mappings, gradients, pitch) | Laid out in the scaffold. Defaults stay hue = section and brightness = dynamic, and saturation stays fixed. Wiring the other options needs an ADR plus a STATE.md change on `main`, because it breaks "brightness = written dynamic". |
| Movement | later phase (beyond "one style"; ramps) | Laid out; controls disabled until the ADR |
| Transformations | later phase (mappings over time) | Track and clips laid out; editing a transform's settings waits for the ADR |
| Effects | later phase | Placeholder track and section |
| Abstract style | later phase (second style) | Disabled card |

Everything in the MVP stays as it is: section colors, positions, visibility,
the labeled seating plan, brightness from the written dynamic, and 64 parts.
Disabled controls show plainly as disabled, with no "later phase" banners.

## 4. Data

`DisplaySettings` gains one optional field in the scaffold:

```ts
layout?: { style: "standard" | "abstract"; preset: ArrangementPresetId; confirmed: boolean };
```

- It is optional, so old project files and `projects.display` rows still
  parse. A missing field means an older project, which opens in [C] (§1).
  New projects get `confirmed: false` from `defaultDisplaySettings` (server),
  `defaultDisplay` (client) and the mock API.
- **Replacing the score** re-seeds the whole display (`parse-score.ts`), so
  `confirmed` goes back to `false` and setup runs again for the new parts.
  This is intended.
- **Server validation:** `parseDisplay` (`src/server/routes/projects.ts`)
  checks `layout` when it is present:
  - `style` is one of the allowed values;
  - `preset` is a known id;
  - `confirmed` is a boolean.

  Today the function checks the known fields but passes unknown ones,
  such as `layout`, through unchecked. An API test
  covers both a valid and an invalid `layout`.
- `PROJECT_FILE_VERSION` stays at 1, because the change is purely additive
  and optional. The `.ovproj` reader passes the field through, and a test
  covers both old and new files.
- **Later phases** add:
  - `mapping` (hue/brightness/saturation sources and ranges);
  - `movement`;
  - `transforms: { id, start, end, mode: "stack" | "override", settings }[]`;
  - `effects: { id, at, kind, settings }[]`.

  They will get a schema review and probably a version bump in the feature
  ADR.
- **Render scale** is a per-browser preference, not project state. It is
  stored with the panel sizes (`ov:editor-layout:v2`).

## 5. Reuse and change

| Piece | Action |
|---|---|
| `WorkflowFrame` / `EditorChrome` | Hide the header and the tool bar in [A] and [B], using the phase from `customize-ui` (§2[A]). Slim the tool bar for [C]: drop the menu bar, add the overflow menu and the "Arrangement" button. |
| `src/lib/editor/commands.ts` | Keep the commands and their shortcuts. Repoint `view.instruments`, `view.properties` and `view.lanes` (Alt+1/2/3) at the retired panels' replacements: Alt+1 the Editor panel, Alt+2 the Timeline, and remove Alt+3. Update the `EditorPanel` type, the `editor-layout` keys, `EditorDialogs` (the shortcut list) and `useEditorShortcuts.test.tsx`. |
| `CustomizePage.tsx` | Becomes the phase switch: `StyleChooser`, `ArrangementSetup` or `CustomizeEditor`. |
| `Stage` | Reused in [B] and in the Viewer. Gains a `renderScale` prop (the canvas backing store ×scale). |
| `InstrumentsPanel`, `Inspector` | Retired from the layout. Part rows are reused in [B]'s list, and part fields in the Part context. Section colors move to Basic. |
| `PartLanes` | Replaced by the Timeline. |
| `seating.ts` | Gains `ARRANGEMENT_PRESETS` (one template function per preset over the real instruments) and `detectArrangement(instruments)`. `defaultPositions` becomes the "Symphony orchestra" template. |
| `PianoRoll` | It reads `useSyncUi`, `useSyncActions`, the marker commands, and `useProject(s => s.sync)!`. Split it into a pure `PianoRollCanvas` that takes the alignment data plus an optional waveform and its peak data, and uses score time when there is no recording, and Sync's wrapper (markers, selection). The Timeline uses the canvas alone. |
| `SidebarSection` | Generalized to take its open state from a prop or store, so the Editor panel and the Sync sidebar share it. |
| `editor-layout` store | v2: editor panel width, timeline height and render scale. The v1 keys are dropped and the defaults are used. |
| New stores | `customize-ui` (phase, context, selected clip, timeline zoom). The scaffold's clips are local and unsaved until the feature phase. |

New components, under `src/components/customize/`:
- `setup/StyleChooser.tsx`
- `setup/ArrangementSetup.tsx` (with `PresetBar` and `ArrangementList`)
- `editor/Viewer.tsx`
- `editor/EditorPanel.tsx` (with `sections/Basic.tsx`, `Movement.tsx` and
  `Effects.tsx`, and `contexts/PartContext.tsx`)
- `timeline/Timeline.tsx` (with `Ruler`, `PitchMap`, `TrackMain`,
  `TrackTransforms` and `TrackEffects`)

## 6. Phase 1: scaffold (layout and navigation)

Done means:
1. A new project's Customize shows [A]. Standard goes to [B] and Abstract is
   disabled. [B] Back returns to [A]. Confirm saves `layout` and shows [C].
   A reload stays on the same phase.
2. An existing project opens in [C]. The Arrangement button opens [B]. Back
   or Confirm returns to [C].
3. Presets in [B] re-seat the real parts. `detectArrangement` is unit-tested
   on made-up instrument lists for each preset (quartet, string orchestra,
   wind band, brass, percussion, small mixed ensemble, chamber orchestra,
   full symphony). Tchaikovsky 6 in `fixtures/` gives Symphony orchestra.
   A drag leaves the chip unmarked; clicking the active chip restores its
   preset. Back undoes all of [B]; Confirm adds one undo step.
4. [C] has the Viewer, the Editor panel and the Timeline at their final
   positions:
   - all splitters work;
   - render scale works;
   - selecting a part opens the Part context;
   - the timeline shows the ruler, the playhead, a read-only pitch map, Main,
     and add/move/stretch/select for Transform and Effect clips (local
     state);
   - selecting a clip switches the panel's context;
   - a score-only project (no recording) shows the Timeline and pitch map
     without errors.
   Basic, Movement and Effects show their final control layout. Only the
   MVP controls are live: section colors, and the Part context fields.
5. Undo/redo, the shortcuts, Continue to Preview, autosave and `.ovproj`
   round trips keep working.
6. Tests are written with each commit, not saved for the end:
   - unit tests for `detectArrangement`, the presets, the phase choice from
     `display.layout`, and old/new project-file parsing;
   - an API test for `layout` validation;
   - e2e `customize-setup.spec.ts` for the flow in points 1–2 and the
     Preview → Customize round trip;
   - a `passCustomizeSetup(page)` helper in `tests/e2e/helpers.ts`. These
     specs pass through Customize and will now hit [A], so each one uses the
     helper:
     - `workflow-score-only`
     - `workflow-recording`
     - `open-project`
     - `sync-workspace`
     - `api-isolation`
     - `customize-editor` (also rewritten for the new layout)

   Lint, typecheck and all tests pass.
7. ADR 0027 (customize setup flow and editor layout, written first) records:
   - the slimmed tool bar;
   - retiring Instruments, Inspector and PartLanes;
   - first-visit-only setup;
   - `display.layout`;
   - the placeholders for later-phase items.

   It supersedes the layout parts of ADRs 0022 and 0023.

Commits are small, one step each, in this order. Each commit brings its own
tests.
0. ADR 0027, so the supersession of ADRs 0022 and 0023 is on record before
   the code changes.
1. Data, server validation, the presets plus `detectArrangement`.
2. Phase switch plus [A], hidden chrome, and the e2e helper.
3. [B], including `cancelGesture`.
4. [C] layout shell.
5. Viewer.
6. Editor panel.
7. The `PianoRoll` split.
8. Timeline.
9. Tool bar, plus the command and shortcut repointing.
10. A `/handoff` entry. Edit the STATE.md row 4 note only in the merging
    PR, per the convention.

## 7. Phase 2+: features (after the scaffold review)

1. Presets: tune the templates against real scores (64 parts, clear at a
   glance).
2. Hover sample visuals for [A] (short pre-rendered loops of the Standard
   look).
3. Persist transforms and effects (`display.transforms` / `effects`), with
   undo/redo.
4. After the ADR and STATE.md decision: mapping (hue, brightness,
   saturation), movement, and how transforms stack or override.
5. Effects library.
6. Performance: render scale plus the Preview per-frame re-render noted in
   STATE.md.

## 8. Open questions for the owner

1. Should the workflow header *come back* during [A] and [B]? The plan hides
   it, as the brief asks. The cost: leaving setup takes the browser's Back
   button or [B]'s Back button.
2. Should setup show on the first visit only, with Arrangement reachable from
   the Editor? The plan says yes.
3. Brightness tied to something other than the dynamic breaks the product's
   core rule. Should that go to the team as an ADR before phase 2?
