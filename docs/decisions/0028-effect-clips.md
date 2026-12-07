# 0028. Effect clips: the motif visual as a timeline effect

Date: 2026-12-04
Status: proposed

## Context
The team liked the motif ring and particles (ADR 0027) but wanted users to
decide when they show, rather than every kept motif lighting up wherever it
plays. A teammate is building a timeline with effect clips, like a video
editor, which isn't ready yet. The effect had to become something a clip
turns on for a span of the score, applied to the parts the user picks, with
its own settings per clip and per part.

Scope: in scope (decided 2026-12-07), together with ADR 0027's stage
display. Per-clip settings come close to the later-phase "custom mappings";
those (rules from musical information to visual effects) stay later phase.

## Decision
- **Two modes** (`display.motifMode`). In `auto` (the default), kept motifs
  show wherever they play, exactly as in ADR 0027. In `clips`, the effect
  shows only inside effect clips.
- **A clip** (`display.effectClips`, `src/shared/effect-clips.ts`) has:
  - a type (`effect: "note-rings"`), so the timeline can host other effects
    later without a new storage format;
  - a name, shown in the stage key, and on/off (mute);
  - a start and end as bar + beat. These are score positions, so clips stay
    on the music when the sync changes;
  - its parts;
  - an edge fade in and fade out (0 s = hard cut; reduced motion always
    cuts);
  - phrasing: the rest that starts a new ring, and the most notes per ring;
  - fade over glows and meet on doublings;
  - a look: particles, color from the motif palette, burst or trail, ring,
    beam, reach, particle amount. Missing fields are Auto, picked from the
    notes' character;
  - per-part overrides. A missing field means "same as clip".
- **Any notes, no motif.** Inside a clip, each part's top line (all staves,
  unpitched notes included) is split into phrases at rests and every
  `maxNotes` notes. Each phrase becomes one ring with a segment per note.
  This builds the same `MotifRingIndex` the motif path builds
  (`src/lib/visualizer/effect-clips.ts`), so rings, particles, the key and
  MP4 export are shared. Phrases that start together across a clip's parts
  count as doublings.
- **Overlap**: the clip later in the list wins where two cover the same part
  at the same time, like a higher video track. Where the later clip is at
  full strength the earlier clip's notes are left out.
- **Cross-fade** (added 2026-12-07): over the later clip's fade-in, the
  earlier clip hands the part over instead of cutting out. Both keep the
  notes that start inside the fade, and the earlier clip's envelope on that
  part is multiplied by 1 − the later clip's edge envelope
  (`ClipEnvelope.yieldTo`), so the two always add up to full strength. The
  same happens in reverse over the later clip's fade-out. Only the parts
  both clips list hand over. A fade of 0 is a hard cut, as before, and
  reduced motion always cuts. The stage draws one ring per clip on a part, so
  both rings show while they cross-fade, the later one on top.
- **Edges**: an envelope on each ring multiplies the ring's opacity and its
  particles' alpha. It is a pure function of score time, so seeking and
  export stay exact.
- **Key**: one row per clip. A part override adds its own row only when it
  changes the color or particles, so every color on stage keeps a legend.
- **Placeholder UI** until the timeline lands:
  - an Effects row on the Customize part lanes: drag to draw, drag to move,
    drag edges to resize, snapping to beats; Delete removes and Cmd/Ctrl+D
    duplicates;
  - an Effects tab in the properties panel: the mode, the clip list, and the
    selected clip's settings.

  Both call the commands in `src/lib/store/effect-clips.ts`, which the real
  timeline can reuse. Clip edits go through `editDisplay`, so they have undo
  and autosave.
- **Storage**: optional fields in `DisplaySettings`. Project file version
  stays 2. `parseEffectClips` checks clips on the server and when a project
  file is opened. Parts the score no longer has are dropped on load.

## Consequences
The effect no longer depends on motif detection, so it works on any passage
the user picks. The ring now means "this part is playing inside an effect
the user placed", not "this part plays the motif", so clip names in the key
carry the meaning. Brightness, section color, size and seat stay untouched.

Many parts in one clip get busy. The 700-particle cap and "fade over glows"
keep the stage readable, and the particle-amount setting lets users thin it
further.

Revisit:
- when the team's timeline lands: replace the placeholder track, keep the
  data and commands;
- if clips should also be able to follow a motif's occurrences (a `source`
  field);
- if bars with their own time signature need beats from the score rather
  than the global signature.
