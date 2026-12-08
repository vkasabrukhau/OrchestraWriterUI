# 0028. Orchestra Glow renderer: the library's scene in the browser

Date: 2026-12-07
Status: proposed

## Context
The owner asked to replace the Canvas 2D glow with a colleague's visualizer,
Orchestra Glow 0.1.0 (a Python package: `scene.py` turns score notes and the
recording's intensity into per-frame controls, `renderers.py`/`shaders.py`
draw them with OpenGL). The owner also asked for the recording's overall
RMS/intensity and ensemble swells to drive the visual alongside the score.
That goes beyond design principle 1 ("brightness = written dynamic, never the
recording") and beyond `.claude/rules/visualizer.md` (three encodings only;
pitch and articulation later phase; no bloom that merges neighbors): the
library also encodes pitch (core size), articulation (attack, legato,
staccato, pizzicato, tremolo), sustain/vibrato motion and harmony links.
No Python service, source separation or parser rewrite was allowed, and the
sync algorithm and saved alignments were to stay as they are.

## Decision
Port the library's scene formulas and its four shader passes to TypeScript
and WebGL 2 (`src/lib/visualizer/glow/`), and use the one evaluator and
renderer for Customize, Preview and MP4 export. Recording-wide intensity,
the ensemble backdrop and swells come from the decoded PCM (RMS only, no FFT).
Per-pitch spectral weighting is deferred: every note's spectral intensity is
1. That is a known fidelity compromise, not a library option.

- **Score contract.** The info map stays the input: individual polyphonic
  notes with merged ties, sounding pitch through `soundingTranspose` once,
  unpitched notes out of pitch/harmony. Recorded playback maps note
  endpoints through the applied alignment (`scoreToRecordingTime`);
  generated playback uses score time. Envelopes run on the transport clock;
  bar numbers and captions keep reading score time.
- **Family.** Envelopes use the family of the parsed `Instrument.section`,
  never the editable display section. Unknown/legacy sections fall back to
  the app's name keywords, then "other". This is the app's classifier, not
  the library's regex; they differ at the edges (harp, keyboards, mallets).
- **Determinism.** The scene is evaluated lazily on a fixed 60 Hz grid in
  4 s blocks with fixed margins (smoothing look-ahead/behind, a 2.5 s halo
  warm-up, an exact look-back for the carried pitch). Seeking and continuous
  playback give identical values; export frame rate does not change them.
- **Composition.** Layout, colors, visibility, size and reduced motion are
  applied per frame (`compose.ts`), so display edits never recompute the
  musical track. Size scales core, halo and ripple radii only. Reduced motion
  stops ornamental motion, deformation, halo lag, link drift, ripples, swells
  and shader oscillators, and keeps note and recording intensity. Paused
  Customize shows every visible part at 0.55 at its saved seat. Hidden parts
  keep their index, seed and the 64-part size factor; their links are not
  re-routed; with everything hidden the backdrop keeps the recording response
  in a neutral tint.
- **Audio drive.** Generated or absent audio is "neutral" (intensity 0.6, no
  swells); an uploaded silent recording is genuinely zero. Features are
  cached per decoded buffer and analysis version, never per export setting.
  Generated exports never analyze the synthesized audio.
- **Export.** The WebGL frame is copied synchronously into the existing 2D
  encode canvas; seating guides, labels, legend and caption are drawn over it.
- **Decoded audio publication.** A replacement recording's PCM stays private
  until the server registers it; a per-project generation keeps a download
  that started before a replacement or removal from publishing its decode.

## Consequences
- Matches `build_scene` to float precision on the library's own demo notes
  (every control, position, halo, tint, ripple, swell, link), except the
  library's reflected smoothing at the clip's end, which the app does not
  apply (its transport has no fixed clip end).
- Deferred spectral weighting changes amplitude-derived terms on the demo by
  about −8 % to +14 % per note (5th–95th percentile; mean +0.4 %): opacity,
  halo, core size, motion and tint follow. Revisit with an FFT feature pass
  if the difference matters to the owner.
- The visual now encodes more than "playing / dynamic / section", and
  brightness depends on the recording. `visualizer.md`, principle 1 and the
  MVP table need the team's sign-off; this ADR stays "proposed" until then.
- Requires WebGL 2 with `EXT_color_buffer_float` (current Chrome, Edge,
  Firefox, Safari 15+). Without it the stage shows an error; there is no
  fallback renderer.
- Library features the info map cannot feed: articulations collapse to one
  marking per note, legato marks only the slur's first note, sf/sfz/ppp map
  onto the app's seven-step ladder, and hairpins need `timing.expression`
  (absent in info maps saved before it existed).
