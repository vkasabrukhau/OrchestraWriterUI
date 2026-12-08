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

**Transform layers review (2026-12-08, 31f8f78..df1385a, ADR 0032):** traps to re-check:
- `startGestureDrag` calls `beginGesture` *before* `beginDrag`, and `beginDrag` cancels a stale drag, whose cancel runs `cancelGesture` on the *new* gesture. Any drag left registered (its element unmounted mid-drag, e.g. Alt+2 hides the Timeline) then makes the next drag flood history, and a lone Esc reverts every edit made since to the stale gesture's base.
- Layer "session" closes from store subscriptions in `CustomizeEditor`; `selectClip` does `select(null)` then `setContext`, so creating a layer while a part is selected ends the session at once.
- passThrough ⌘[ / ⌘] fall through to browser Back/Forward when the selected layer is already bottom/top.
- `sanitizeDisplayExtras` now only rewrites an *array* `transforms`; a non-array value passes through (used to be deleted) and crashes `displayRules`.
- `useProjectTiming()` returns a fresh object each render; using it as a memo dep rebuilds commands every render.
