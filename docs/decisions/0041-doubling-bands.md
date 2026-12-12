# 0041. Doubling bands: link parts playing the same line

Date: 2026-12-08
Status: proposed

## Context
The team asked for a band, or another way to show a connection, between two
or more parts while they play the same thing: a flute doubling the first
violins an octave up, cellos and basses on the bass line, horns in thirds.
There were two questions: how to decide that parts play "the same thing",
and how to draw the connection without breaking the core rule (light =
written dynamic, color = section). User-placed effects are in scope
(ADRs 0035–0040).

## Decision
A fifth effect clip type, `doubling-bands`. Doublings are found from the
score inside the clip, and drawn as ribbons between the glows.

- **Detection** (`src/lib/visualizer/doublings.ts`) reads the info map and
  never the recording.
  - Each part is reduced to its top line, in sounding pitch (so a B♭
    clarinet matches the violins), with unpitched and grace notes left out.
  - Every pair of parts is walked note by note. Two notes match when they
    start within 20 ms and end within max(30 ms, 25%).
  - The pitches must relate:
    - by default, the same note or octaves apart;
    - with "Also parallel" on, a steady distance within ±1 semitone (so
      diatonic 3rds and 6ths pass), up to two octaves apart.
  - A run of matches ends where either part starts a note the other doesn't,
    or at a shared rest over 0.5 s.
  - A run counts only with at least `minNotes` matches (default 3) and two
    distinct pitches, so a shared chord stab is not a doubling.
  - Overlapping runs join parts into groups. Each group is drawn along the
    minimum spanning tree of seat distance over matched pairs only, so N
    parts get N−1 ribbons, and each ribbon is a real doubling.
  - Members can join and leave mid-group; ribbons that carry on keep their
    start.
- **Clip settings:**
  - parts (empty = every visible part);
  - match (unison & octaves, or also parallel);
  - shortest doubling (2–8 notes);
  - pulses.

  Project file version 4 (an identity migration) lets an older app say "made
  in a newer version".
- **Drawing** (`doubling-bands.ts`, `drawBand`) is a 2D overlay under rings
  and particles.
  - Each ribbon is a quadratic curve from one glow's rim to the other's,
    using the followed ring radius, so it never covers a core.
  - It bends away from seats of parts it doesn't join, and otherwise arcs
    gently.
  - Kinds: unison is a solid band, octaves two strands, parallel lines
    dashed.
  - Color is a gradient from one end's glow color to the other's, as drawn
    that frame (see "Color", below).
  - Opacity is fixed, never from the dynamic.
  - A bead runs along the ribbon on each shared note start, from the part
    that was there first.
  - Ribbons grow toward a joining part over 0.25 s and draw back when it
    leaves.
  - Overlapping band clips follow "later wins" per part; a ribbon takes the
    weaker of its two ends' envelopes.
  - Reduced motion: static ribbons, no pulses, hard cuts.
- **Key:** one row per clip and kind ("Strings · octaves"), with a neutral
  glyph that matches the ribbon's style.
- **Editor:** the clip's settings list the doublings found ("Bars 89–95 ·
  Vln I · Vc. · octaves"). Clicking one goes there, so an empty clip explains
  itself.

## Consequences
On Tchaikovsky 6/i (17 parts, about 18,700 notes), a whole-movement pass
takes about 45 ms; a clip scans only its own span. The results read
correctly:
- the second theme in violins and cellos in octaves (bar 89);
- the cello and bass line;
- the tutti at bars 74–76 split into four groups instead of one blob.

The ribbon adds a meaning ("these parts play the same line") but never
changes a glow's brightness, hue, size or position.

Not distinguished from the existing harmony links of the glow renderer
(neighboring string parts in harmonic agreement), except by look: those are
part of the glow in mixed section color, while bands are an overlay in a
palette color with a key row.

Weaknesses:
- the top line misses a doubling in an inner voice of a chorded staff;
- rhythm-only doublings on percussion are not found;
- a doubling broken by one ornament splits into two groups.

Revisit:
- allowing one unmatched ornament;
- an automatic "Find doublings" that suggests clips, like motif
  suggestions;
- measuring a tutti with 64 parts at 4× CPU throttle.

## Color and busy passages (added 2026-12-08)
In busy passages it was hard to tell which sections a band connects. A
mockup (`docs/mockups/doubling-bands-mockups.html`) compared four versions
on the real tutti at bars 74–79 of Tchaikovsky 6/i:
- A: as built;
- B: hubs and rim marks;
- C: B plus outlines, distinct colors, a named key and pulse thinning;
- D: filled bands under the glows.

It also had toggles for growth and color.

**Decision (user, 2026-12-08):** keep the layout as built (A), and color
each band as a gradient from one part's glow color to the other's, in place
of the motif palette. The clip's color setting is removed; it had not
shipped.

- Each end matches its own glow, so a flute–violin band reads as woodwinds
  to strings, and the band adds no hue of its own.
- Colors are the ones drawn that frame, so bands follow color groups and
  transforms.
- The key's band rows use a neutral glyph that shows only the kind (solid,
  two strands, dashed). The colors on stage are the parts' own, already in
  the legend.
- Scope: "color/saturation/brightness gradients" is later phase in the spec.
  That item is about mapping musical information to a glow's color. This
  gradient only joins two existing section colors and encodes nothing new.
  The user made the call on 2026-12-08.

Trade-offs accepted: groups made of the same sections look alike, and
groups playing at once are told apart only by their layout and line style.
Revisit with the mockup's hubs and rim marks (B) if busy passages stay hard
to read.
