# Plan: color groups, transforms on the timeline, movement

**Status.** Revised draft for the owner, 2026-12-07. It was checked against the
code by a planner and for usability by a reviewer. No code gets written until
the owner approves this plan and ADR 0030.

## 0. What the owner asked for, and decided

**What the owner asked for:**
- **The timeline is the main editing surface.** Transforms are made and edited
  there.
- **Flexible color groups replace "by section, or random tints".** A group is
  a set of instruments with *related* color properties. Their colors don't
  have to be identical.
- **Color follows the original plan.** Hue, saturation and brightness can vary
  with pitch, instrument or dynamic, within a range
  (`docs/plan/customize-revamp.md`, Editor → Basic). "Varies by" is the plain
  rename of that plan's "correlates with".
- **Pull toward a focal point.**

**Decisions (2026-12-07):**
1. Write the plan first, then build in phases.
2. Each part is in **exactly one** color group.
3. Brightness can follow pitch or instrument too. The default stays the
   written dynamic.
4. Pull toward a point is available for the **whole piece** and **inside
   transforms**.

**About the Orchestra Glow library.** It has no focal-point motion. Its only
movement is:
- linked parts drifting 2.5 % closer when they attack together;
- a few pixels of sway and lift.

Both are ported. The pull is new behavior from the owner's plan.

**Deferred.** These are not built and not invented:
- the **Effects** track (nobody has defined what an effect does);
- the Abstract style;
- shape type;
- "Shake with" (the source that drives shaking);
- "section" as a "varies by" option.

## 1. Words

| Word | Meaning |
|---|---|
| Section | The orchestral family (Strings…). It drives seating, labels and the glow's articulation family (ADR 0028), not color. |
| Color group | A named set of parts with one color rule. Each part is in exactly one group. |
| Color rule | Three rows (hue, saturation, brightness). Each row has a base value, what it varies by (nothing, pitch, instrument, dynamic) and a range. |
| Transform | A clip on the Transforms track. It changes color, movement or size for chosen parts over a bar range, with fades. |
| Pull | Moving parts part-way toward a point on the stage. |

## 2. Color groups

### 2.1 Behavior

**Defaults.**
- A project starts with one group per section that has parts.
- Each group has the section's color and a flat rule (hue "varies by: none").
  This reproduces the committed look, where each section has one color.
- Old projects with no `groups` field derive these same defaults.
- Once `groups` is saved, it becomes the **only** source of base colors, and
  `sectionColors` only seeds new projects.

**Making a group: the main path.**
1. Select parts in the Parts list. Checkboxes appear in "Select" mode;
   Shift-click picks a range, and each section has its own checkbox.
2. Click **"Make a color group"**.
3. Name it. The group gets the next free hue from the palette (one not used
   by another group) and a spread of ±30°.

A toast then names where the parts came from, for example "Violin I, Flute
moved from Strings, Woodwinds". In the Melody example (3 parts) that's about
6 clicks.

**Other ways to change membership:**
- "New group" (empty), then "Add parts…" (a checklist with search and
  section checkboxes).
- The Part view's "Color group" select.

There is no stage-click membership mode.

**Deleting a group.** Its parts return to the group made for their section
(`ColorGroup.section` records that origin, so renaming a group doesn't break
it). If that group is gone, it is recreated.

**The rule.** It has three rows:
- **Hue:**
  - a base swatch;
  - varies by None · Pitch · Instrument · Dynamic;
  - a spread of ±0–60°. Over 60° is allowed behind "More", with a warning
    when the range reaches another group's base hue (to keep sections clear
    when the stage is busy).
- **Saturation:** a base, a varies-by, and from/to.
- **Brightness:**
  - Varies by Dynamic (the default, pp → fff) · Pitch · Instrument · None
    (fixed).
  - from < to is enforced, so fff is never dimmer than pp.
- **What the drivers mean:**
  - **Pitch:** the part's smoothed sounding pitch, low → high, across the
    *group's* range. A bass and a piccolo in one group don't both read as
    "high". Unpitched parts use the middle of the range.
  - **Instrument:** spread across the group's parts in score order. Hidden
    members count too, so hiding a part never recolors the others.
  - **Dynamic:** the smoothed written dynamic, so colors glide instead of
    snapping.
- **Not playing stays at rest whatever brightness follows.** The light always
  shows *whether* a part plays.

**A preview strip** under the rule shows the resulting colors from low to
high, or across the members.

**Per-part color** overrides the group's base hue for that part. The
variations still apply. "Use the group color again" removes it.

### 2.2 Honesty: legends and labels

There is one legend line per non-default encoding, **from groups and from
active transforms**. Examples:
- "Melody: color = pitch, low → high", with its strip;
- "Brass (bars 12–20): brightness = fixed".

There are two legends: the on-stage DOM `LadderDots` and the canvas
`drawLegend` used in the video. Both change.
- **Labels:** for parts whose brightness isn't following the dynamic right
  now, labels drop the dynamic glyph.
- **Every place that shows a part's color uses the frame's actual color:**
  labels, the parts lists, Preview, PianoRoll, the Timeline pitch map, export.
  One `partBaseColor` helper replaces direct `sectionColors` reads, and the
  composed frame carries per-frame colors.

### 2.3 UI
- **Panel → Colors becomes "Color groups":**
  - rows show strip · name · part count; a click opens the **Group**
    context, which has a back arrow;
  - "New group";
  - "Reset all colors", which restores the section groups.
- **Group context:**
  - name;
  - members as chips ("+N" past 8), plus "Add parts…";
  - the rule rows with the strip;
  - "Delete group".
- **Part context:**
  - "Color group" select, then the override;
  - "Transforms on this part: T1 · bars 12–20", where each one is a link to
    its clip.
- **Parts list:** each row gets a small swatch of its current color, plus the
  Select mode.

### 2.4 Rendering (`glow/track.ts`, `glow/compose.ts`)

**New per-frame fields in the track.** These are deterministic under seek:
- `pitch`: Gaussian-smoothed raw MIDI;
- `dyn`: smoothed Σ(dyn·gate)/Σgate;
- `ampU` and `volU`: amplitude and volume through the same pipeline with the
  dynamic set to 1, so the recording's level stays in them.

`FIELDS` goes 14 → 17, about 1 MB per 4 s block at 64 parts.

**Colors.**
- Constant colors (varies by none or by instrument) are resolved in
  `displayLayer`.
- Pitch- and dynamic-driven colors are computed per orb per frame in OKLCH.
  They are emitted in the same encoding the renderer takes today, sRGB/255,
  so nothing shifts.

**Brightness not following the dynamic.**
- Target level L ∈ [0.21, 1] (the library's dynamic scale, mapped from the
  rule's from/to).
- Formulas:
  - `a = L·ampU`
  - `opacity = clamp(0.1 + 0.9a, 0.1, 1)`
  - `vol = L·volU`
- Halo, radius and link opacity are recomputed from those.
- **The default rule skips this path**, so untouched projects are identical:
  checked by comparing `composeFrame` output, since there is no WebGL in node.

### 2.5 Exactly what stays the same
- Seats, labels by section, articulation family.
- Every project nobody edits.

## 3. Transforms on the timeline

### 3.1 The flow
1. **Mark the passage.**
   - Drag across the ruler or the pitch map. After 4 px it becomes a range,
     so a click still seeks. The range snaps to bars and shows as a shaded
     band, with an **"Add transform"** chip at its end.
   - Or press **"+"** on the track, or **T**, for a 4-bar clip at the
     playhead.
   - The empty track says: "Drag across bars on the ruler to change a
     passage, or press T."
   - On narrow or touch screens, "+" plus the bar fields is the main path.
2. **The clip appears selected.**
   - The panel shows the **Transform** context.
   - The playhead moves into the clip (its start plus fade-in) if it was
     outside, so changes show at once. Paused Customize shows transforms
     too.
3. **Applies to:** All parts (default) · Sections · Color groups · Parts
   (the checklist).
4. **What changes.** It's three sections, each with a "Change …" switch, so a
   transform does only what is switched on:
   - **Color:** the rule rows; each row can be "as is".
   - **Movement:** pull toward a point (no targets of its own: it uses
     Applies to), shake amount, togetherness.
   - **Size:** a multiplier.

   With nothing switched on, it says: "Nothing changes yet. Turn on Color,
   Movement or Size." With every target deleted, it says: "Applies to no
   parts."
5. **Time.**
   - "From bar 12 to bar 20" as fields.
   - Fade in and fade out, in beats (stored as score seconds).
   - **Combine: Add to · Replace**, with one sentence of help:
     - **Add to:** color rows shift the value below (hue ±°, saturation and
       brightness ± points), size multiplies, a pull applies after the ones
       below.
     - **Replace:** the rows it changes replace the value below for its
       parts. Rows it doesn't change pass through.
6. **Watch.** "Play this passage" loops from one bar before the clip to its
   end.
7. **Adjust.**
   - On the timeline: drag the body or the edges (snap to bars). Overlaps go
     to sub-rows.
   - When a part is selected, its clips are highlighted and the others
     dimmed.
   - Keyboard: clips are focusable; ←/→ moves a clip by a bar, Shift+←/→
     stretches it, Delete removes it.
   - The panel has **Rename** and **Delete transform**.

### 3.2 Undo
- Creating a transform, up to the first time it is deselected, is **one**
  step, "Add transform".
- Each drag or slider is one step: drags use gestures, sliders merge by
  `tf:<id>:<field>`.
- If undo removes the selected clip or group, the panel falls back to
  Display.

### 3.3 Order and time
- Clips apply by start time, then by row.
- Clip times and fades are stored in **score seconds**, so a clip stays on its
  passage when the recording is re-aligned.
- `composeFrame` gets `scoreTime`; Stage and MP4 export both already compute
  it.
- Envelope: `e = clamp((ts−start)/fadeIn)·clamp((end−ts)/fadeOut)`, 0
  outside the clip. Clips are filtered by time before evaluation.

### 3.4 Saved
- Transforms live in `display.transforms`, which is saved, undoable, in
  `.ovproj` and in the video.
- The local scaffold in `customize-ui` (and its reset in `latch`) goes.
- At most **64 transforms**. Clip edits save immediately rather than relying
  on the tab-close save, because browsers cap that request at 64 KB.

## 4. Movement

**Whole piece: Display → Stage → Movement.**
- **Shake amount**, 0–200 %: the library's motion, where 100 % is today's.
- **Togetherness**, 0–200 %: link drift.
- **Pull toward a point**, set in one of three ways:
  - "Pick a point" (crosshair; Esc cancels);
  - x/y fields;
  - "Center".
  The point shows as a draggable ⌖ marker.
  - **Strength** 0–100 %, 50 % by default. At 100 % a part moves 60 % of the
    way, so parts never overlap and sections stay readable.
  - "Only some parts…" opens Applies to; the default is All.

**In a transform:** the same controls, scaled by the envelope.

**How the pull works:**
- It runs inside `composeFrame` on the base seats, after seat layout and
  before motion and link drift.
- Pulls apply in order: `base += k·e·(P − base)`.
- Halo and links use the pulled base. Pull travel has no halo lag, which is
  deterministic by construction.
- **Dragging a pulled glow** moves its seat by the inverse,
  `seat = (pointer − k·P)/(1 − k)`, so the glow stays under the pointer.
  A faint ghost ring shows the seat while dragging.
- **Reduced motion:** shake, togetherness and fades are off, and a pull jumps
  instead of easing.
- Labels and hit testing already follow the drawn positions.

## 5. Data (optional additions to `DisplaySettings`)

```ts
groups?: ColorGroup[];
groupOf?: Record<string, string>;            // part → group; missing → its section's group
movement?: { shake: number; together: number; pull: Pull | null; pullTargets?: Target };
transforms?: Transform[];                    // ≤ 64

interface ColorGroup { id: string; name: string; section?: Section; rule: ColorRule }
type By = "none" | "pitch" | "instrument" | "dynamic";
interface ColorRule {
  hue: { base: string; by: By; spread: number };          // ±degrees
  saturation: { base: number; by: By; from: number; to: number };
  brightness: { by: By; from: number; to: number };       // default by "dynamic", 0.21→1
}
interface Pull { x: number; y: number; strength: number }
type Target = { kind: "all" } | { kind: "sections"; ids: Section[] } | { kind: "groups"; ids: string[] } | { kind: "parts"; ids: string[] };
interface Transform {
  id: string; name: string; start: number; end: number; fadeIn: number; fadeOut: number;   // score seconds
  combine: "add" | "replace"; targets: Target;
  color?: Partial<ColorRule>; movement?: Partial<{ shake: number; together: number; pull: Pull | null }>; size?: number;
}
```

**Parsing.**
- One strict `parseDisplay` in `src/shared` (like `parseSyncState`) is used
  by the server route, the mock API and `.ovproj` import.
- Unknown keys are dropped.
- Ranges are checked.
- Unknown part or group ids are ignored when reading, so they survive a
  score replacement.
- `.ovproj` stays at version 1.

## 6. Phases

Each phase is committed in small steps, with unit tests, e2e tests and an
independent review.

**Phase 0: prerequisites.**
- The owner restores the 5 uncommitted palette files. The default look is
  then the committed one: one color per section.
- ADR 0030, amending ADR 0028, `visualizer.md` and the `ui.md` legend rule.
- `SHOW_LATER_PHASE` split into per-feature flags.
- The scope table in CLAUDE.md and STATE.md changes only on `main` at merge.

**Phase 1: data.**
- 1a. Types, `parseDisplay` and `resolveGroups`. Test: unit tests.
- 1b. `parseDisplay` in the server, mock and `.ovproj`. Test: API tests and
  an `.ovproj` round trip.
- 1c. `partBaseColor` and every caller. Test: `composeFrame` output
  unchanged for old displays.

**Phase 2: color groups.**
- 2a. Track fields. Test: seek and continuous playback agree; old fields
  unchanged.
- 2b. Rule evaluation, brightness, per-frame colors. Test: unit tests, and
  the default stays identical.
- 2c. Panel: Color groups, Group context, Select mode, the Part's group
  select. Test: e2e.
- 2d. Both legends, label glyphs, color in lists and Preview. Test: unit
  tests and e2e.

**Phase 3: transforms.**
- 3a. Data, undo, context fallback; remove the scaffold. Test: unit tests.
- 3b. Envelope and combine; `scoreTime` through Stage and export. Test: unit
  tests.
- 3c. Range drag, Transform context, loop, empty states, keyboard. Test: e2e
  for §3.1.

**Phase 4: movement.**
- 4a. Pull and the inverse drag. Test: unit tests.
- 4b. Movement panel, pick mode, marker, reduced motion. Test: e2e.

**Phase 5: export parity.** For each feature, the export path and the Stage
path give the same frame at the same t.

## 7. Open questions for the owner
1. **The core rule.** Brightness by pitch, instrument or fixed makes
   "brightness = written dynamic" false for those parts. The plan keeps "not
   playing = dark", adds a legend line, and drops the dynamic glyph from the
   label. Is that enough for the team?
2. **Labels in "Sections" mode.** Should they keep grouping by section (plan),
   or group by color group?
3. **Snap transforms to bars (plan) or beats?**
4. **Pull limit.** The plan caps travel at 60 % so parts never overlap. Keep
   the cap?
