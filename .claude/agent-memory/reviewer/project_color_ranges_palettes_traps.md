---
name: color-ranges-palettes-traps
description: 2026-12-08 review of ADR 0034 (hue ends, palettes in preferences) on feat/orchestra-glow — L/C blending hides brightness from the legend, achromatic ends, chroma ratchet, whole-prefs PUT
metadata:
  type: project
---
Review of 0c827a1..927b908 (ADR 0034: color range by two end colors, palettes in account preferences). Traps to re-check in follow-ups:

- **Ends blend lightness, not just hue.** `ruleLch` interpolates L and C between `low`/`high`, so a pitch-driven range changes glow brightness. `ruleNote` (display-rules.ts) still gates its legend line on `spread > 0`, so a same-hue dark→light range gets no legend line, and labels keep the dynamic glyph (`remapped` only tracks `level`). `ruleSummary` was updated, `ruleNote` wasn't: check that both stay in step.
- **Achromatic ends (white, black, gray) have a noise hue.** Interpolation then sweeps through unrelated hues: black→cyan passes purple, and the stored `base` midpoint turns purple-gray. Treat C < ~0.02 as "take the other end's hue".
- **`hueTurned` loses chroma with each step.** Each call gamut-maps the ends through `lchHex`. A base-picker drag (one call per input event) or an `applyPalette` turn cuts the chroma for good: vivid yellow ends turned to blue and back go from C 0.165 to 0.068. Turn from the gesture's starting row instead.
- **Gamut mapping only on hex.** The renderer clamps `ruleLch` output in `lchToRgb`, so the ADR's "lose chroma, not hue" claim isn't true on stage (about 6° drift on yellow→blue).
- **Preferences PUT sends every key** (`pickPreferences(get())`). A stale second tab changing the theme overwrites the palettes array. The server's `||` merge works with partial bodies, so send only the changed keys.
- Radix Popover Esc is safe only because the editor's window-capture handler skips focus inside `[role=dialog]`. The `onEscapeKeyDown` stopPropagation runs too late to matter, so don't rely on it.

**Why:** These are honesty holes in the core rule ([[color-groups-plan-traps]] legend gap again) and silent data loss.
**How to apply:** Re-check them when ADR 0034 follow-ups land. Related: [[orchestra-glow-traps]], [[recurring-review-findings]].
