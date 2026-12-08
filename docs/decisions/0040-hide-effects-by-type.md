# 0040. Hide effects by type

Date: 2026-12-08
Status: proposed

## Context
The only switch for effects was `display.showMotifs` ("Show motifs"), which
turns off every effect at once. Users want to hide one kind, such as the
spotlight, and keep the others, such as pitch trails, without deleting or
muting each clip.

## Decision
Add an optional saved display field `hiddenEffects?: EffectType[]`. A hidden
type is not drawn in Customize, Preview or the MP4, and its clips stay on the
timeline (dimmed, marked "Hidden"). Filtering happens once, where the effect
sources are built: `buildEffectFx` returns nothing when note rings are hidden
(kept motifs and note-rings clips alike), and `buildEffectLayers` drops hidden
clips before stacking. So the stage key, conductor fade, spotlight shade and
MP4 legend follow without changes of their own. `showMotifs: false` still
hides everything. Strict parsing in `readEffectExtras`; `.ovproj` import keeps
the known types and drops the rest. The project file stays v3.

Controls: a "Show on the stage" section with one switch per effect type in
Display → Effects, a notice with a "Show" button in a hidden clip's editor,
and, in Preview, switches for the types the project uses.

## Consequences
Hiding is per type, not per clip; muting a single clip remains `enabled`.
Because hidden clips are dropped before stacking, the result is the same as
deleting them, which is what a user would expect from hiding.
