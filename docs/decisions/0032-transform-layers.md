# 0032. Transforms are layers

Date: 2026-12-08
Status: accepted; its layer model is superseded by 0033 (layers are tracks that hold transforms)

## Context
ADR 0030 added transforms: clips over a passage that change color, size or
movement for some parts. They applied in start-time order and were stacked
into rows only to avoid overlap, so the user couldn't say which of two
overlapping transforms wins. The owner asked for transforms to "apply on top
of" each other, the way masks and adjustment layers work in image and video
editors, with a complete set of editing actions.

## Decision
Transforms are adjustment layers above the base (color groups and the
whole-piece movement). The saved array is the stack, bottom to top, and
each layer applies to the result of the layers below it. A layer has optional
`enabled` (false = off), `opacity` (0–1, multiplies the fade envelope) and
`invert` (the mask is every part except its targets). The reader writes
these fields only when they aren't the default, so older files are unchanged.
Ids must be unique, and an imported file drops a bad layer on its own.

The Timeline shows one row per layer, top layer first, with a header for
on/off, the name and the order. Editing covers:
- create, select, move and stretch, fades;
- reorder, duplicate, copy and paste, split;
- on/off, opacity, invert, delete.

A new layer and its first edits are one undo step until it is deselected. Esc
or ⌘Z cancels a drag in progress without leaving an undo step. One Esc
handler sets the order: drag, then picking, maximized panel, part, and back
to Display.

## Consequences
- A layer that is off, or at 0 %, does not exist for the renderer, so the
  untouched fast path returns when every layer is off.
- A unit test holds 64 layers on 64 parts under 8 ms per composed frame.
- Layer order has no migration: nothing with ADR 0030 transforms has been
  merged, so the array order of existing drafts becomes their stack order.
- The copy buffer is per tab, not the system clipboard. Paste falls back to
  all parts when the copied targets are gone.
- Effects (point events) are not part of this. The `feat/motif-detection`
  branch defines them, and the Effects track stays hidden until it merges.
- Revisit if layers need groups/folders, blend modes beyond Replace and Add,
  or keyframed opacity.
