# 0044. Transform labels: text the user writes and places on the stage

Date: 2026-12-12
Status: accepted

## Context
Owner, 2026-12-12, on the automatic notes that explain a transform: "if
anything make it possible to add a label to the transforms that can be
formated or placed somewhere on the screen".

The automatic notes (ADR 0030) are fixed text in a fixed corner. The owner
wants their own words, styled and placed where they choose, such as "Theme
returns" over the horns.

## Decision
- A transform may carry a `label` (`TransformLabel` in `src/shared/display.ts`):
  - text, 1–200 characters, new lines allowed;
  - an anchor x, y normalized to the stage, and an alignment (left, center,
    right) that says which edge the x is;
  - size in px on a 1280-wide stage (12–96), scaled with the stage;
  - serif (Lora) or sans (Inter), bold, italic, a color, and an optional dark
    box behind it.
- It shows while its transform does, fading with the transform's envelope
  (steps under reduced motion). A layer that is off hides its labels.
- One canvas function, `drawTransformLabels`, draws it on the stage's overlay
  canvas and in the MP4, so the two match.
- Customize: a Label section in the transform view (text, font, bold, italic,
  color from the palette, size, alignment, box, nine preset spots). The
  selected transform's label gets a dashed handle on the stage: drag it, or
  use the arrow keys.
- Optional in the project file. An older reader drops it.
- The automatic notes stay, and Export can switch them off (and the effects
  key) separately.

## Consequences
- A label is free text: it can say anything, including something the
  visual doesn't show. That's the user's call.
- Labels are drawn on canvas, so screen readers don't hear them on the stage.
  The transform's name and the panel are the accessible path.
- Not done: labels on effect clips or the whole piece, a font list beyond the
  app's two, and text outlines or shadows.
