# 0037. Finding and inserting effects: registry, quick insert, library

Date: 2026-12-07
Status: proposed

## Context
Effect clips (ADR 0036) have one type, note rings, and the only ways to add
one were drawing on the Effects row or "Add clip at playhead". More effect
types are planned (callouts, entrance ripples, spotlight, …), so users need
to find the effect they want quickly and put it on the timeline. A teammate
is building the real timeline, so this must not depend on it.

Scope: effects are in scope (decided 2026-12-07, with ADRs 0035 and 0036).

## Decision
- **One registry** (`src/lib/effects/registry.ts`): one entry per effect
  type with its name, category (Parts, Stage, Text), one-line description,
  search keywords, target (parts or the whole stage), default length in
  bars, and a `create` for a new clip. Only built effects are listed; no
  "coming soon" entries. Icons come from `EffectIcon`.
- **One command**: `insertEffect(type, { at } | { from, to }, parts?)` in
  `src/lib/store/effect-clips.ts`. A point snaps to its bar and covers the
  effect's default bars; a span is drawn. It turns clips mode on, selects
  the new clip and records the type as recently used. Drawing on the track
  makes the effect used last (the row label says which).
- **Two ways in**, sharing `searchEffects` (`src/lib/effects/search.ts`):
  - Quick insert: E, "Edit → Insert effect…", or the `+` on the Effects row
    opens a search combobox; Enter adds the effect at the playhead. If the
    part lanes are hidden the command shows them first (the open state lives
    in the editor store for that reason).
  - Effects library: the top of the Effects tab, by category, with search.
    Click a card to add it at the playhead, or drag it onto the Effects row
    to add it at that bar. It folds away while a clip is selected.
- **Recently used** effects (up to 5) are a profile preference
  (`preferences.recentEffects`), like the other preferences (requirement 8:
  no localStorage). Unknown types are dropped, not rejected, so an older
  server accepts a newer client.
- **Shared drag type** `application/x-ov-effect` with the effect type as
  data, so the team's timeline can accept the same drops.

## Consequences
New effects need one registry entry, an icon, a renderer and settings; the
pickers need no change. Search is a hand-written ranking (name prefix, word
prefix, keyword or category, description), so no dependency such as `cmdk`.

Clips at the same time: the data, `insertEffect` and the renderers allow
any number of clips over the same bars. The ADR 0036 rule "the later clip
wins on a part" must apply to clips of the same type only; different types
layer. On the Effects row, clips that overlap in time get their own
sub-row (see below).

Revisit:
- when the timeline lands: it calls `insertEffect` and accepts the drag type;
- favorites or saved looks, if the catalog grows enough to need them.
