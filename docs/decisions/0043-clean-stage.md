# 0043. A cleaner stage: no dynamics ladder, no conductor mark, grid as an editing aid

Date: 2026-12-12
Status: accepted

## Context
Owner, 2026-12-12, looking at the stage: "remove the softest to loudest key.
the conductor circle. and make the grid a toggle for visual aid only".

The stage had three fixed overlays:
- the pp → fff "Softest to loudest" ladder in the top-left corner (Customize
  and the sign-in demo, with a "Dynamics legend" toggle in the editor; always
  in exported video);
- a conductor point and "Conductor" caption at bottom center (everywhere,
  video too; the rhythm line faded it out while it showed);
- the seating-plan arcs and spokes (on by default, with a "Seating guide"
  toggle in Customize; always on in Preview and in video).

All three took space from the glows and read as chrome, not music. This
overrides two older rules: the design spec's pp → fff brightness legend, and
"every color encoding has a visible legend" (`.claude/rules/ui.md`) where it
concerned brightness.

## Decision
- The pp → fff ladder is gone from the stage and from video, and so is the
  editor's "Dynamics legend" toggle. Brightness is still the written dynamic;
  each label still shows the dynamic as a marking, which is now how the stage
  explains brightness. Off the stage, the Preview side panel and the help
  dialog keep their `DynamicLegend`.
- The conductor point and caption are gone everywhere. `CONDUCTOR` stays as the
  center of the seating geometry.
- The seating grid is an editing aid: off by default, shown only in Customize
  while "Seating guide" (View menu or the Stage section) is on. Preview, the
  setup Arrangement and video never draw it.
- What stays: the section color key in video when labels are off, rule lines
  for rules that change what color or brightness means (ADR 0030), and the
  motif and effect keys.

## Consequences
- A first-time viewer no longer sees a brightness key on the stage. If the
  user study (MS2 plan) shows people can't read brightness, bring back a small
  key, perhaps as an export option.
- `EffectSprites.conductorFade` is still computed by the rhythm line but has
  no visible use. Drop it when the rhythm line is next changed.
- The editor's `showSeating` isn't saved; each session starts with the grid off.
