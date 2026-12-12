---
name: project-file-format
description: Schema, versioning, and packaging rules for the importable Orchestra Visualizer project file that stores score, audio, alignment markers, and display settings. Use when saving, loading, migrating, or adding any new persisted state.
---
# Project file

## What it must contain
```
{
  "version": 2,
  "createdWith": "<app version>",
  "score":   { "filename": "...", "musicxml": "<inline or path in container>" },
  "audio":   { "source": "uploaded" | "generated", "filename": "...", "mp3": "<path>" | null },
  "infoMap": { ... },                    // optional cache; must be rebuildable from score
  "sync":    { "method": "...", "auto": [...], "manual": [...] },
  "display": { "visibleParts": [...], "positions": {...}, "colors": {...},
               "sections": {...}, "showLabels": true, "reducedMotion": false },
  "motifs":  { "version": 1, "params": {...}, "motifs": [...] } | null
}
```
`display` may also carry `showMotifs` and `motifEffects` (how motifs look on
the stage, `src/shared/motif-effects.ts`). Both are optional and absent means
the defaults, so they need no version bump; the server checks `motifEffects`
when the project is re-created. `motifMode` ("auto" | "clips") and
`effectClips` (ADR 0036, `src/shared/effect-clips.ts`) are optional the same
way and checked by `parseEffectClips` on the server and on open. `hiddenEffects`
(ADR 0040), a list of effect types not drawn, is optional too: strict on the
server, and on open unknown types are dropped (`parseHiddenEffects`).

Version history: 1 → 2 added `motifs` (ADR 0035; a v1 file migrates to
`motifs: null`). On open, motif occurrences are checked against the freshly
parsed info map (`reconcileMotifs`); passages that no longer match are
dropped with a warning.

## Packaging
- Use a zip container (`.ovproj`) with `project.json` plus the original
  `score.musicxml` and `audio.mp3`. Keeping originals means re-import always
  works, even if the info map format changes.
- Never store absolute local paths.

## Versioning
- Bump `version` whenever the shape changes. Keep `migrate(vN → vN+1)`
  functions; loading runs them in order. Unknown newer version → clear error.
- `infoMap` is a cache: if missing or stale, rebuild from `score`.

## Rules
- Any new user setting must be added here in the same PR, or it isn't a
  setting. The reviewer agent checks this.
- MVP has no auto-restore and no account. Don't write to localStorage.
