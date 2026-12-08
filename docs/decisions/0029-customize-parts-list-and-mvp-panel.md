# 0029. Customize: a parts list, and only what can change

Date: 2026-12-07
Status: proposed (amends ADR 0027)

## Context
The owner asked that every step of customizing be intuitive for a first-time
user. A walk of the editor (`docs/plan/customize-workflow-map.md`), a planner
and two reviewers found these problems:
- The editor had no parts list, since ADR 0027 retired it. As a result:
  - a hidden part could only come back through ⋯ → Parts → Show all, which
    also re-showed every other hidden part;
  - parts could not be found by name;
  - keyboard and screen-reader users could not select a part at all.
- Thirteen disabled later-phase controls outnumbered the live ones. The
  Timeline's "+" buttons made clips that did nothing and vanished on reload.
- Common display settings lived only in the ⋯ menu. These are labels and
  their mode, the seating guide, the legend and the reset commands.
- Reset all positions ignored the chosen arrangement. Ending a solo lost the
  parts the user had hidden before it.
- Setup gave no hint that Abstract is unavailable, which preset is
  suggested, or that glows can be dragged.

Requirement 4 asks that sections and parts be selectable, showable and movable
one by one, up to 64. The spec's Customize screen has an instrument list.

## Decision

**Editor panel, whole piece: "Display."** It has three sections:
- **Parts:**
  - every part, grouped by section;
  - a search field above 12 parts;
  - a show/hide button per part and per section;
  - a click selects a part, including a hidden one;
  - the current written dynamic while playing;
  - a "Show all" button.
- **Colors:**
  - a sentence stating the encoding;
  - the section swatches;
  - Reset all colors.
- **Stage:**
  - glow size, with its percentage;
  - Labels: Off / Sections / Every part, as one undo step;
  - Reduced motion;
  - controls that apply only while editing: Seating guide, Dynamics legend,
    Lock positions;
  - Reset all positions.

**Part view:**
- whether the part is playing, or that it is hidden;
- a Shown switch;
- "Show only this part";
- section, color and position.

**Later-phase controls are hidden, not shown disabled.** These are the
mappings, movement, effects and the Timeline's transform and effect tracks.
- Their code stays behind `SHOW_LATER_PHASE` (`src/lib/editor/later-phase.ts`).
- Turning any of them on still needs its own ADR and a STATE.md change.

**Stage interaction:**
- A press becomes a drag only after 4 px.
- Only the main button acts.
- Clicking a selected glow again steps to the next overlapping one.
- On the focused stage, `[` and `]` pick parts and the arrow keys move them,
  in setup too.
- The selection is announced to screen readers.
- The Viewer shows when positions are locked or one part is soloed.

**Store:**
- Reset goes back to the preset confirmed in setup.
- A solo remembers the parts shown before it and restores them when it ends.

**Setup:**
- Abstract says "Coming later".
- The suggested preset says "Suggested".
- One caption line explains the screen.
- Presets are a single Tab stop and arrow keys move between them.
- Section names are visible in the parts list.

These setup items are the smallest change to the owner's "no words" rule;
the owner can veto them.

## Consequences
- ADR 0027's retirement of the parts list is reversed. So is its "laid out but
  disabled" treatment of later-phase controls.
- Setup's no-words rule is relaxed to one caption line and two status words.
- `.claude/rules/ui.md`: the Editor panel's contents are Parts, Colors and
  Stage.
- The ⋯ menu keeps every command, so nothing that worked before is lost.
- Revisit:
  - when a later-phase feature is approved (flip its part of the flag);
  - if a 64-part list needs virtualization;
  - if the owner wants setup wordless again.
