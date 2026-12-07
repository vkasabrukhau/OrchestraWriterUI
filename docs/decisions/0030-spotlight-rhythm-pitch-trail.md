# 0030. Spotlight, rhythm line and pitch trail effect clips

Date: 2026-12-07
Status: proposed

## Context
After reviewing the mockups (`docs/mockups/effect-mockups.html`), the team
chose three more effect types to build next to note rings (ADR 0028), found
through the registry, quick insert and library (ADR 0029):

- **Spotlight:** "listen to the horns here".
- **Rhythm line:** the rhythm actually played, with a sense of the meter.
- **Pitch trail:** the shape of a melody.

Constraints:
- No effect may change a glow's brightness, hue, size or position.
- Preview and the MP4 export must draw the same frame.
- The budget is 64 parts at 60 fps.

Scope: the pitch trail shows pitch, which was later phase. On 2026-12-07 the
user moved **the Pitch trail effect** into scope. Pitch on the glows
themselves stays later phase.

## Decision
- **One clip type per effect, as a tagged union.** `EffectClip` is
  `NoteRingsClip | SpotlightClip | RhythmLineClip | PitchTrailClip`, told
  apart by `effect`. All share a base: id, name, enabled, start, end, parts
  and the two fades. Each type adds its own settings:
  - note rings: unchanged, so stored clips keep their shape;
  - spotlight: `darkness`, `feather`;
  - rhythm line: `accent` (beat strength or even), `hideResting`, and always
    `parts: []`;
  - pitch trail: `angle` (the drift direction); `head` (the default distance
    and direction from the glow); `heads` (per-part dragged offsets, relative
    to the glow so they follow the part); `length`; `range` (the part's own
    range, or C2–C7).

  `parseEffectClips` checks each type's fields and clamps them.
  `PROJECT_FILE_VERSION` goes to 3 with an identity migration, so an older
  app reports "made in a newer version" instead of "invalid clips".
- **Drawing** (`src/lib/visualizer/effect-layers.ts`): built once from the
  clips, then sampled per frame by pure functions of the score time.
  - **Spotlight:** a dark layer drawn after the seating and *before* the glow
    composite, with feathered openings at the chosen parts. The glows draw
    on top unchanged.
  - **Rhythm line:** 76 points along the bottom, cycling through the
    sections present. A note start of any visible part lights its own
    section's points under its seat.
    - Beat strength (downbeat, mid-bar, other beats, off-beats) sets how
      wide the flash spreads, never how bright it is, so it can't be read
      as loudness.
    - "Hide resting particles" leaves only the lit points.
    - While the line shows, it takes the conductor point's place (dot and
      caption fade out).
  - **Pitch trail:** particles leave each part's head and drift along
    `angle`. Their offset across the drift follows the note: higher notes
    sit 90° counterclockwise of the drift, so "up" when the trail runs
    right.
    - The top line is used, unpitched notes are skipped, and pitch glides
      into each new note.
    - A shared cap of 900 particles keeps the 64-part budget.
    - Reduced motion shows one marker at the current pitch.
  - The stage key gets a row per pitch trail with a low→high arrow.
- **Overlap:** clips of one type follow "later wins" with the cross-fade
  from ADR 0028. Trails stack per part; the spotlight and rhythm line stack
  stage-wide. Clips of different types layer.
- **Editing:** each type has its own settings section.
  - Spotlight: parts, darkness, feather.
  - Rhythm line: accent, hide resting.
  - Pitch trail: parts, direction (slider plus four buttons), trail length,
    pitch range, default head distance and direction, "Reset dragged heads".
  - With a pitch trail selected, Customize shows a handle per part head.
    Drag it, or use the arrow keys, to place it anywhere.

## Consequences
- New types only add code: a union member, a registry entry, a renderer in
  `effect-layers.ts`, a settings section.
- Effect clips now draw more than motif rings. The "Kept motifs / Effect
  clips" switch and `display.showMotifs` still gate all of them.
- Not yet measured: a tutti rhythm line plus many trails at 64 parts and
  4× CPU throttle, and the MP4 export against Preview.
- Revisit: whether the trail's high side should follow the drift direction
  (today) or always point up on screen; whether a rhythm line should allow
  choosing parts.
