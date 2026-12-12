# 0053. The Editor panel reads top-down, one place per control

Date: 2026-12-12
Status: accepted (reorders the Display view of ADR 0029, 0030, 0039)

## Context
Owner, 2026-12-12: "no redundancy and editing to be top down (start from top
and go down)". The Display view had grown to seven sections with overlaps:
Parts and Color groups both edited membership; reduced motion sat in Stage,
Motifs and the View menu; showing effects was split over Effects, Motifs and
Stage; the motif mode lived under Effects; positions were split between the
tool bar (Arrangement) and the Stage section.

## Decision
The Display view has five sections, in working order:
1. **Parts & positions**: the Parts list (the one place for membership:
   move, new group, drag), then Positions: seating guide, lock, Arrangement
   (moved from the tool bar), reset all positions.
2. **Colors**: each group's color rule, with Palettes as a subsection.
3. **Look**: glow size, labels, movement, reduced motion (its one place in
   the panel).
4. **Effects**: Motifs (find and keep) as a subsection first, then when they
   show, add an effect, the clips, and one "Show on the stage" list with a
   master "Show effects" switch.
5. **Text on screen** (ADR 0051), the finishing touch before Preview.

Removed: the group view's member editor (it names the parts and links to the
Parts list), "Show motifs" and reduced motion in the Motifs panel, the tool
bar's Arrangement button. The ⋯ menu keeps every command with its shortcut.
The Timeline is unchanged: it holds changes over time.

## Consequences
- Opening a subsection (Palettes, Motifs) opens its section too.
- Preview keeps its own quick switches (labels, reduced motion, motifs, Text)
  because it has no Editor panel.
