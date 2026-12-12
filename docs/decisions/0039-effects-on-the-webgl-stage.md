# 0039. Effects on the WebGL stage

Date: 2026-12-08
Status: proposed (merging `feat/orchestra-glow` into `feat/motif-detection`)

## Context
`feat/motif-detection` built user-placed effects on the Canvas 2D renderer
and the ADR 0022 editor:
- motif rings and particles (ADR 0035);
- effect clips (ADR 0036) and the effect library (ADR 0037);
- spotlight, rhythm line and pitch trail clips (ADR 0038).

`feat/orchestra-glow` replaced both:
- a WebGL 2 port of Orchestra Glow (ADR 0028) took over the renderer, and
  `canvas2d.ts` is gone;
- the Customize dock (ADR 0031) with Timeline layers (ADR 0033) took over
  the editor. The part lanes and the Inspector are gone.

ADR 0033 left room for effects above the Timeline's layers. Both branches
had used ADR numbers 0027–0030; ours were renumbered to 0035–0038.

The owner chose a full integration: their renderer and editor as the base,
with the effects drawn as a 2D overlay rather than as a new WebGL pass.

## Decision

**The effect models stay pure and unchanged.** They are sampled at score
time.

**Placement** (`src/lib/visualizer/effects-frame.ts`): `effectSprites` places
the effects from the composed frame, not from the saved seats.
- Rings and particles sit where the glows are drawn, after pulls and
  transforms. Hidden parts drop out.
- Trails take the color drawn this frame.
- The ring radius is a stable 96 design px, scaled by the library's
  part-count factor and the glow size. It doesn't pulse with loudness.

**Drawing:**
- **Rings, particles, rhythm line and trails** are drawn with Canvas 2D by
  `drawEffects` (`effects-draw.ts`, moved from `canvas2d.ts`), additively.
  - Stage: a third canvas between the glow canvas and the guides, with
    `mix-blend-mode: plus-lighter`. Its size follows the render scale.
  - MP4 export: on the encode canvas, after the copied WebGL frame and
    before the guides, labels, legend and the motif key.
- **The spotlight** is a WebGL shade pass (`GlowFrame.shade`, `SHADE_FRAG`).
  - It runs after the background and before the links and orbs, with blend
    (0, 1 − α).
  - So it darkens the stage and never a glow, and brightness still follows
    the written dynamic. With no spotlight the pass is skipped.
- **The rhythm line fades the conductor mark** through
  `drawGuides({ conductorOpacity })`, and hides the conductor caption.

**UI:**
- The Timeline's effects area (`timeline/EffectsRows.tsx`), above the layers,
  has two rows:
  - the open motif's passages;
  - the effect clips (the old `EffectTrack`, on the Timeline's zoomable axis).
- A selected clip is the Editor panel's `effect` context. Selecting a clip
  clears the part selection, so the panel shows one thing.
- The Display view gains two sections:
  - **Effects:** the library, Automatic/Clips, the clip list;
  - **Motifs.**
- E (Insert effect) opens the Timeline panel and the quick-insert picker.
  Esc leaves an open clip, through the one Esc handler.
- "Find similar" takes its bars from the passage marked on the Timeline,
  instead of the part lanes' select tool.

**Persistence:** effect settings (`showMotifs`, `motifEffects`, `motifMode`,
`effectClips`) go through the shared strict `parseDisplay`, so the server,
the mock and `.ovproj` import keep them. Project file version stays 3.

## Consequences
- **Not tone mapped:** the overlay is not tone mapped with the glows. Strong
  effects over a loud tutti clip to white sooner than the glows do.
- **CPU cost:** particles are drawn on the main thread, up to about 1,600 a
  frame plus rings. This needs a 64-part profile against the 60 fps budget.
- **Browser support:** `plus-lighter` is supported in Chrome and Safari;
  Firefox is unverified, and export does not depend on it.
- **Swappable drawing:** `drawEffects` is the only thing to replace for a
  WebGL effects pass later. The models, store, UI and tests stay.
- **Trail handles:** they are placed from the saved seats, while trails are
  drawn from the drawn positions. Under a pull, the handles and the trail can
  part slightly.
- Revisit if the overlay misses the frame budget, or if an effect needs to
  sit under or between the orbs.
