---
paths:
  - "src/lib/visualizer/**"
  - "src/components/visualizer/**"
  - "src/components/customize/**"
  - "src/components/preview/**"
  - "src/lib/audio/**"
---
# The visualizer

Three things, and only three, are on screen in the MVP:

1. **Whether a part is playing**
2. **Its written dynamic** → depth of color, on a fixed ladder pp → fff
   (the stage is paper and a glow is ink: louder is deeper and more
   saturated, pp a faint wash; ADR 0048. The code still calls it `level`
   and "brightness" in places: read that as depth)
3. **Its section** → hue

Pitch, articulation, ramps, look-ahead rings, gradients, and custom mappings
are later phase. If you find yourself encoding a fourth thing, stop.

**Amended by ADR 0030 (owner-approved):** a color group's rule may let hue,
saturation or depth follow pitch, part or dynamic, transforms change
them over a passage, and movement may pull parts toward a point. The default
stays color = group (section), depth = written dynamic. Any rule that
changes what color or depth means gets a legend line on the stage and in
the video, and remapped parts' labels drop the dynamic. Transforms apply on
layers in stack order, in time within a layer (ADR 0033); a layer that is
off or at 0 % is skipped. A pull drifts a part toward its point as strongly
as it sounds, the halo trailing, like the library's harmony links. A
varying hue may be set by its two end colors, blended in OKLCH (ADR 0034);
palettes are quick picks only, never a new encoding.

Exception, in scope since 2026-12-07: **effects the user places** (motif rings
and particles, effect clips; ADRs 0035–0037; spotlight, rhythm line and the
pitch trail, ADR 0038; doubling bands, ADR 0041). They draw around the glows and never change a glow's
depth, hue, size or position. The pitch trail is the one place pitch
shows; pitch on the glows themselves stays later phase. New effect types go
through the effect registry (`src/lib/effects/registry.ts`). On the WebGL
stage (ADR 0039) effects are a 2D overlay drawn by `drawEffects`, placed from
the composed frame (so they follow pulls and transforms) and multiplied onto
the paper (`EFFECTS_BLEND`), so effects are ink too; the spotlight is a WebGL
shade pass that greys the paper around its holes, never a glow, plus a thin
warm wash on the paper under each spotlit part (also under the glows).

How the paper stage works (ADR 0048): the WebGL scene buffer holds
absorbance, not light. Colors go in through `inkOf` (`glow/webgl.ts`), passes
add, and the finish pass lays the sum on the paper (paper × e^−ink, with the
shoulder `INK_LIMIT`). A resting part keeps a hairline ring at its seat.
Names, dynamics and leader lines use `labelInk(color)`, the part's color
darkened until it reads on paper. Preview, Customize and the MP4 share all
of it.

- Start from a **labeled orchestra seating layout**. Every part is independently
  selectable and movable; positions and colors are saved in the project file.
- About **8–10 distinct hues** is the practical maximum. With 64 parts, use
  tints within a section plus labels, not more hues.
- Show part names and the current dynamic beside each glow so a first-time
  listener can name what's playing.
- Many loud parts must still read as separate sections: overlapping ink
  darkens, so keep halos small enough that neighbors don't merge into mud.
- A near-white part color barely marks the paper; `inkOf` keeps a small
  floor, and palettes should offer colors that read on paper.
- Respect a **reduced-motion** toggle: fades become instant switches.
- Performance budget: 64 parts at 60 fps in preview and at export resolution.
  Measure before and after any rendering change.
- Rendering is WebGL2 behind `GlowRenderer` (ADR 0039), with a Canvas 2D
  overlay for effects, guides and labels. Keep rendering behind that one
  interface so it can be swapped.
