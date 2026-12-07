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
2. **Its written dynamic** → brightness, on a fixed ladder pp → fff
3. **Its section** → hue

Pitch, articulation, ramps, look-ahead rings, gradients, and custom mappings
are later phase. If you find yourself encoding a fourth thing, stop.

Exception, in scope since 2026-12-07: **effects the user places** (motif rings
and particles, effect clips; ADRs 0027–0029; spotlight, rhythm line and the
pitch trail, ADR 0030). They draw around the glows and never change a glow's
brightness, hue, size or position. The pitch trail is the one place pitch
shows; pitch on the glows themselves stays later phase. New effect types go
through the effect registry (`src/lib/effects/registry.ts`).

- Start from a **labeled orchestra seating layout**. Every part is independently
  selectable and movable; positions and colors are saved in the project file.
- About **8–10 distinct hues** is the practical maximum. With 64 parts, use
  tints within a section plus labels, not more hues.
- Show part names and the current dynamic beside each glow so a first-time
  listener can name what's lit.
- Many bright parts must still read as separate sections: no bloom that
  merges neighbors.
- Respect a **reduced-motion** toggle: fades become instant switches.
- Performance budget: 64 parts at 60 fps in preview and at export resolution.
  Measure before and after any rendering change.
- Rendering library is not decided (PixiJS + pixi-filters is the suggestion).
  Keep rendering behind one interface so it can be swapped.
