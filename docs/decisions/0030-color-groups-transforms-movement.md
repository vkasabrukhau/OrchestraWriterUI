# 0030. Color groups, timeline transforms and pull toward a point

Date: 2026-12-07
Status: accepted (the owner approved the plan on 2026-12-07); built on
`feat/orchestra-glow`. It amends ADR 0028, ADR 0029,
`.claude/rules/visualizer.md` and `.claude/rules/ui.md`. The scope table in
`CLAUDE.md` and `docs/STATE.md` change only on `main`, in the merging PR.

Not built yet: a new transform is not one undo step until it is deselected
(each edit is its own step; the panel has Delete transform). Effects stay
undefined and hidden.

## Context

The owner wants three things from the Customize editor:
- **The timeline is for editing.** Transforms are made and edited there.
- **Flexible color groups.** Instead of "by section, or random tints", a group
  of instruments shares related color properties. Their hue, saturation and
  brightness can follow pitch, instrument or dynamic, as the original revamp
  plan described.
- **Pull toward a point.** This applies to the whole piece and inside
  transforms.

These are later-phase items in CLAUDE.md: custom mappings, gradients, pitch
and mappings over time. ADR 0029 hid them behind `SHOW_LATER_PHASE` until an
ADR like this one.

The owner decided:
- each part is in exactly one group;
- brightness may follow something other than the written dynamic;
- pull is available both for the whole piece and in transforms.

## Decision

Build the design in the plan, in phases.

**Data.** New optional fields in `DisplaySettings`:
- `groups` and `groupOf`, with defaults derived from the sections, so an
  untouched project looks the same;
- `movement`;
- `transforms`, in score seconds, at most 64.

One strict `parseDisplay` in `src/shared` reads them for the server, the mock
and `.ovproj` files.

**Color.** A per-group rule sets hue, saturation and brightness. Each can vary
by none, pitch, instrument or dynamic, and is evaluated per frame from new
deterministic track fields.
- Brightness follows the written dynamic by default.
- When a group or transform changes that, three things hold:
  - a part that isn't playing still stays at rest;
  - the legend, both on the stage and in the video, adds a line for it;
  - those parts' labels drop the dynamic glyph.

**Transforms.**
- Made by dragging a bar range on the ruler, "+" or T.
- Each one applies to all parts, or to chosen sections, groups or parts.
- It can change color, movement or size, with fades.
- "Add to" applies on top of the clips below; "Replace" replaces what is
  below.

**Movement.**
- Shake amount and togetherness scale the library's motion.
- The pull moves base seats part way toward a point, at most 60 %. It is
  applied when the frame is composed, so seats are never changed and
  dragging stays exact.

**Out of scope:**
- The Effects track stays hidden and undefined.
- "Shake with" and "section" as a driver are deferred.

## Consequences

- **The core rule changes.** "Brightness = written dynamic" becomes the
  default, not an invariant. Where it doesn't hold, the legend says so.
  - `visualizer.md`, ADR 0028 and the CLAUDE.md scope table must change.
  - The scope table and STATE.md change only on `main`, at merge.
- **Every place that shows a part's color** reads one helper and the frame's
  per-part colors, instead of `sectionColors`.
- **`SHOW_LATER_PHASE` splits** into per-feature flags.
- **Revisit:**
  - if legends get crowded with exceptions;
  - if 64 transforms isn't enough;
  - when Effects get a definition.
