---
name: color-groups-plan-traps
description: 2026-12-07 UX review of docs/plan/color-groups-transforms-movement.md (ADR 0030) — legend misses transform brightness, stack≈override for color, "brass" target ambiguity, undo granularity
metadata:
  type: project
---
UX review of the color groups / transforms / movement plan (draft, 2026-12-07, feat/orchestra-glow). Traps to re-check when the code lands:

- **Legend honesty covers groups only.** A transform with a Brightness row also breaks "brightness = written dynamic" for a passage, and the plan adds no legend line for it. Labels show the dynamic glyph next to a glow whose brightness follows pitch.
- **Stack vs Override are the same for color** as written (both "blend by envelope"). They differ only for size and pull. Stack/Override came from the owner's revamp plan, so define it, don't cut it.
- **Targets: there is no "section" option.** "Brass" means a section to users. The default groups are named after sections but drift once parts are moved. Transform targets plus `Pull.targets` inside a transform is double targeting.
- **The data has no section origin on a group,** so "deleting returns parts to their section's group" is undefined after a rename.
- **Undo granularity:** making one transform is about 8 undo steps. ⌘Z doesn't "undo the transform". The Transform context has no Delete button (keyboard only).
- **Dropped from the owner's plan:** "Shake with" source and "section" as a correlates-with source. Flag such drops under [[owner-intent-priority]].
- **Pull and editing:** paused outside the clip shows plain seats, so editing a selected clip shows nothing. Dragging a pulled glow moves the hidden seat.

**Why:** These are the gaps in the first draft. Each one would ship either an honesty hole in the core rule or a confusing flow.
**How to apply:** Check them in the plan's next round and in the phase 2–4 code. Related: [[customize-revamp-traps]], [[orchestra-glow-traps]].
