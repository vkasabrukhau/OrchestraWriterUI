# 0043. A safe stage area for seats, and compact labels when columns crowd

Date: 2026-12-12
Status: proposed

## Context
A stress test of Customize (generated scores with 1–64 parts, long and
non-Latin part names, narrow docks) found that the stage broke "no training
needed" and "clear when busy" well before 64 parts:

- **Seats off the stage.** `polarToStage` clamped each seat to 0.03–0.97 on
  its own, so the outer arcs were cut off at the edges. The "Other" arc
  (radius 0.66, angles −1.4 to −0.9) landed at x ≈ −0.15, so every Other part
  stacked in one half-clipped column on the left edge. Percussion overshot
  the top and sides. Several arrangement presets reached the same radii.
  Drags used a different clamp (`clampPosition`), so a default seat could sit
  where a drag could never put it.
- **Labels collide.** A side column only shrinks its gaps. Once they fell
  below the 34 px block (name over dynamic glyph), each glyph drew over the
  next name. In "Every part" mode this happened with the 14-part demo on the
  Customize stage, not only at 64 parts as STATE.md's known-breakage list
  said.
- **Names overflow or break.** Names were never shortened: a 100-character
  name ran across the stage and over glows. Letter-spacing and uppercase
  split the joined letters of Arabic names.
- **The legend covers glows.** The Customize legend has a fixed pixel size.
  On the small Customize stage it covered about half the width and a third of
  the height, over the woodwind and percussion seats.

The core rule is unchanged: light = written dynamic, color = section. This
ADR is only about where seats and labels go.

## Decision
One safe area for seats, and a compact label form that columns switch to
when they crowd.

- **`STAGE_SAFE`** (`src/lib/visualizer/seating.ts`): `{left .05, top .13,
  right .95, bottom .9}` in stage units.
  - The top edge clears the export legend's footprint.
  - The side margins keep a full-size glow core inside the frame.
- **Seat fitting:**
  - Every default seat and every arrangement preset goes through
    `fitToStage`. It scales the whole layout toward the conductor, fits it
    into `STAGE_SAFE`, then shifts it. The shape is kept, not cut at the
    edges, and a layout that already fits is returned unchanged.
  - `clampPosition` (drags, nudges, Position fields) uses the same rect
    through `clampToStage`.
- **Arc retuning:** the radii are retuned so the full symphony fits without
  scaling: Strings 0.3, Woodwinds 0.395, Brass 0.475, Percussion 0.554, and
  Other 0.395 beside the strings. The guide arcs use the same radii, so seats
  sit on them.
- **Compact labels** (`placeLabels` in `src/lib/visualizer/labels.ts`):
  - When a side column's spacing would fall below about one block height,
    the column goes compact: name and dynamic glyph on one line (glyph in a
    fixed slot after the name), 16 px tall, with at least 22 px between
    labels.
  - The canvas (MP4) and DOM (Customize, Preview) renderers draw the same
    form.
  - Side columns start below the percussion top band.
- **Label width:** capped at `min(150 px, 22% of stage width)`. Longer names
  end in an ellipsis. The layout's width estimate uses the same cap, so
  placement and drawing agree.
- **Joining scripts** (Arabic, Hebrew, Syriac, Thaana, N'Ko): drawn without
  tracking or uppercase, with `dir="auto"` in the DOM.
- **Legend size:** the Customize legend scales with stage width
  (`max(0.4, width / 1280)`), so it covers the same share of the stage as in
  the video.

## Consequences
- Every part is fully on stage in every preset. Section shapes survive a
  crowded score, and default seats and drags agree on where a glow may go.
- Crowded columns stay readable without hiding parts or switching label mode
  behind the user's back.
- Positions saved before this keep their old seats. Only new projects, a
  re-picked arrangement, or "Reset all positions" use the new seating.
- 64-part frame rate fell about 10% in headless, software-rendered Chromium
  (paused 51 → 46 fps, playing 33 → 31). A bisect puts all of it in the
  seating: every glow is now drawn fully on the canvas, where before some
  fell off it. A real GPU should show less. This belongs to the perf pass
  STATE.md already lists.
- Still open:
  - On the smallest stages (64 labels on a stage about 262 px tall), even
    compact labels can't fit.
  - Side columns can sit over glows near the stage edges.
  - Revisit with a section-label fallback or a dark halo behind label text.
