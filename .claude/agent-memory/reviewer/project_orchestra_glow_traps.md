---
name: orchestra-glow-traps
description: 2026-12-07 feat/orchestra-glow reviews (ADR 0028) — URL-keyed feature cache, evict in finally, export GL leak, lost-context mount, drag drift, sticky error, principle-1 sign-off, verified margins
metadata:
  type: project
---
Findings from the 2026-12-07 timing/state review of `feat/orchestra-glow` (WebGL2 port of the Orchestra Glow library, ADR 0028 "proposed"):

- **Presigned URLs are not recording identity.** `useGlowSources` keyed its feature state on `projectId|audioUrl`; the URL rotates on `refresh()` (audio-error recovery in `usePlaybackEngine`), which drops to neutral drive for a frame, rebuilds the track and aborts/restarts an unfinished analysis. Key on the URL without its query string, or on a recording id.
- **Cache-generation bumps belong in `finally`.** `addSampleFiles` bumps the audio generation after `pollRemoteJob`; if polling throws, a decode of the old recording started mid-copy can still publish.
- **ADR 0028 knowingly breaks principle 1** (RMS drives brightness) and adds later-phase encodings (pitch, articulation). The owner authorized it, but merging to main needs team sign-off on `visualizer.md`, principle 1 and the MVP table (see [[owner-intent-priority]]).
- **From a parallel rendering review the same day.** Its file was overwritten by accident, and only these headlines survive from its index line: an export WebGL context leak before the `try`; mounting on a lost context; a held drag drifting twice; a sticky renderer error. Re-check `mp4.ts` and `Stage.tsx` for these.
- **Verified correct, don't re-derive:** block margins in `track.ts` (LEFT 260 / RIGHT 120 cover the amp→volume chain of 11+38 and amp→tint of 11+84; the halo EMA residual is e^-8), reflection at t=0, Preview/export alignment parity (store and export both run `normalizeMarkers`, and `VideoCard` calls `saveNow` before export).

**Why:** These patterns come back whenever a cache is keyed by URL or a job mutates server-side state while the client polls.

**How to apply:** In any new cache or hook keyed on `audioUrl`, or any evict/bump after an await, check for this first. Related: [[recurring-review-findings]], [[sync-data-conventions]].
