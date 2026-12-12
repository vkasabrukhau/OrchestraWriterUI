# 0033. Timeline tracks, and a pull that drifts

Date: 2026-12-08
Status: accepted (supersedes the layer model of 0032)

## Context
ADR 0032 made every transform its own layer, with one row each. The owner
corrected the model:
- The Timeline is one line for the whole piece. Editing it edits everything.
- Transforms are boxes spread across the Timeline on layers, and one layer
  holds several transforms.
- Effects, which are more local, sit above the layers.

The owner also said the pull toward a point didn't work like the Orchestra
Glow library's movement. Ours moved the seat a fixed share of the way for the
whole passage. In the library, parts sounding together drift toward each
other while they play, with the halo trailing.

## Decision
- **Tracks.** The Timeline, top to bottom, has:
  - room for effects (empty until `feat/motif-detection` merges);
  - the layers, top first;
  - the whole-piece track;
  - the pitch map.

  Selecting the whole piece is the Display view. A layer
  (`display.layers`, bottom to top) holds transforms that don't overlap
  (`transform.layer`). It owns on/off, opacity, name and order.
- **Evaluation.** Layers apply bottom to top, and inside a layer its
  transforms apply in time.
- **Placement.** A new transform goes on the chosen layer, or on the top
  layer, when that layer is free over those bars. Otherwise it goes on a new
  layer above. The store refuses an edit that would make transforms on one
  layer overlap. Transforms move between layers by dragging, by Alt+↑ / ↓,
  or with the Transform view's layer picker.
- **Pull.** A pull is a drift. Each frame a part moves toward the point by
  strength × its amplitude (at most 60 %). The halo follows the amplitude
  lagged the same way the halo lags (`F.ampLag`). A silent part sits on its
  seat. Paused Customize shows the pull at the paused level.

## Consequences
- Drafts saved with 0032 still open: their transforms go on one first layer,
  in time order, and per-transform on/off and opacity are dropped.
- Up to 16 layers and 64 transforms. A unit test holds 16 × 4 on 64 parts
  under 8 ms a frame.
- The pull now depends on the written dynamic through the amplitude, so pp
  parts move less than ff ones. That fits principle 1.
- Revisit when effects arrive. They need their own rows above the layers and
  their own rules for how they stack.
