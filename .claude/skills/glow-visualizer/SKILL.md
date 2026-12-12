---
name: glow-visualizer
description: How the orchestra glow visualizer encodes playing state, written dynamic, and section; the seating layout, label rules, the dynamics ladder (depth of color on the paper stage), fades, reduced motion, and the 64-part performance budget. Use when building or changing anything the viewer sees in Customize, Preview, or MP4 export.
---
# Glow visualizer

## Encoding (MVP, exactly three)
| Musical fact | Visual | Notes |
|---|---|---|
| Part is playing | glow visible | off when resting / hidden |
| Written dynamic | depth of color | ladder pp p mp mf f ff fff → 7 fixed steps; the stage is paper and a glow is ink, so louder is deeper and more saturated (ADR 0048) |
| Section | hue | strings, woodwinds, brass, percussion default hues; user-editable |

Everything else (pitch, articulation, ramps, look-ahead) is later phase.

Pending scope agreement (ADR 0035, `feat/motif-detection`): **motif rings
and particles** in a separate motif palette (`src/shared/motif-effects.ts`)
around a part's glow while it plays a kept motif, with a motif key under the
dynamics legend. The look follows the motif's character, never loudness.
They must never change depth, hue, size or position of the glow, and
particles dim inside other playing glows.

Effect clips (ADR 0036, same branch): with `display.motifMode: "clips"` the
same ring and particles show only inside effect clips, for the parts each
clip lists, phrase by phrase on any notes (no motif needed). Clips are bar +
beat spans with edge fades, a look and per-part overrides
(`src/shared/effect-clips.ts`, `src/lib/visualizer/effect-clips.ts`); the
later clip in the list wins where two overlap on a part, cross-fading over
its fade-in and fade-out (`ClipEnvelope.yieldTo`). The stage key lists
clips by name.

Adding an effect type (ADR 0037): add it to `EFFECT_TYPES`, give it one entry
in `src/lib/effects/registry.ts` (name, category, description, keywords,
target, default bars, `create`) and an icon in `EffectIcon`, then build its
renderer and settings. Quick insert (E), the Effects library and the track
drop all read the registry and call `insertEffect`. Only built effects go in
the registry. "Later wins" applies to clips of the same type on the same part;
clips of different types at the same time layer.

Spotlight, rhythm line and pitch trail (ADR 0038): `EffectClip` is a tagged
union on `effect`. Their drawing lives in `src/lib/visualizer/effect-layers.ts`
(`buildEffectLayers` once, then `spotlightAt`, `rhythmLineAt`, `pitchTrailsAt`
per frame, all pure functions of score time). `buildScene` takes them as
`effectLayers`, and the renderer draws the spotlight under the glow composite
and the particles over the motif particles. The rhythm line replaces the
conductor point (`conductorFade`); its beat accent widens flashes, never
brightens them. Pitch trails stay under a shared particle cap and get a key
row each.

## Layout
- Default: labeled orchestra seating plan, conductor at bottom center.
  Strings front, woodwinds behind, brass behind them, percussion at the back.
- Each part is a movable blob with a label (part name + current dynamic in
  Bravura). Labels sit beside the glow with a leader line; never on top of it.
- Positions and colors are user settings saved in the project file.

## Color
- 8–10 distinct hues max. Within a section use tints (lightness steps) and
  rely on labels. Generate palettes with Adobe Leonardo-style contrast steps
  so adjacent tints stay distinguishable on the paper stage.
- The ladder is applied as ink (absorbance), not alpha: the scene buffer
  adds absorbance and the finish pass lays it on the paper (paper × e^−ink),
  so overlapping glows darken like washes of watercolor and keep their
  outlines. A near-white color barely marks the paper.
- Labels, dynamics and leader lines use `labelInk(color)` so a pale part
  color still reads as text. Effects multiply onto the paper
  (`EFFECTS_BLEND`).

## Motion
- Fade in on note onset, fade out on release; short (≈100–250 ms). Tune with
  the Figma timing prototypes before hard-coding.
- Reduced motion: no fades, instant on/off.

## Performance
- Budget: 64 parts, 60 fps in Preview; export at chosen resolution/frame rate
  without dropping frames. Batch draws; avoid per-part filters when a shared
  blur pass works. Measure, then change.

## Rendering
WebGL2 behind `GlowRenderer` (`src/lib/visualizer/glow/`, ADR 0039), with a
Canvas 2D overlay for effects, guides and labels. Preview, Customize and the
MP4 export call the same code. The paper color comes from `--stage`
(`setPaper`).
