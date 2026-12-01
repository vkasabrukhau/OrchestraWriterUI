# 0027. Motif detection on the info map

Date: 2026-11-19
Status: proposed

## Context
Staff feedback 5 asked for motif highlighting: show a recurring theme as it
moves between instruments. `SPEC.md` lists it as later phase and
`MS2-PROGRESS.md` as optional advanced feature 1, so pulling it into the
final needs the team's agreement (and a `STATE.md` change in the merging
PR). The visualization is being redesigned at the same time, so detection
has to produce data the renderer can read later, without touching the
renderer now.

The question was how to find motifs: a fixed algorithm or a machine-learning
model, and, if a model, where labelled training data would come from (we
have none).

## Decision
A fixed, deterministic algorithm on the info map, with no ML. The input is
symbolic (exact pitch, onset, duration, part for every note), so finding
motifs is pattern matching, not perception. The engine lives in
`src/shared/motifs/` (isomorphic, like the parser) and runs in a Web Worker
(`src/lib/motifs/`).

- **Representation.** Each part's staff becomes one melodic line (top note
  per onset; grace notes and unpitched percussion left out; sounding pitch),
  split at rests over 3 s. Each step between notes is a token: the interval
  and the snapped log2 ratio of neighbouring onset gaps. Matching on
  intervals and ratios makes it invariant to transposition and tempo
  (augmentation and diminution match).
- **Query by example** (`findSimilar`). The user selects a passage, and an
  approximate string search (edit distance with a free start) finds similar
  passages in every part. A semitone off costs 0.25, so sequences and tonal
  answers still match; a contour change costs a full step. Patterns
  shorter than 6 steps get a proportionally smaller error budget.
- **Automatic suggestions** (`discoverMotifs`). Exact n-grams of at least 5
  notes are grown into maximal repeats that start at 3 or more distinct
  times (doublings count once). Scale runs, periodic figures, back-and-forth
  accompaniment and fragments of a better-ranked pattern are dropped. The
  rest are ranked by interval/rhythm entropy × length × statements × part
  spread, expanded with the fuzzy search, and capped at 8 suggestions.
- **The user decides.** Suggestions start `suggested`. Keep sets
  `accepted`; delete sets `rejected`. Rejected motifs stay in the map, so
  a re-run (`rediscover`) doesn't suggest them again. User-made motifs start
  accepted, and their matches start as suggestions to keep or reject.
- **Contract for the renderer.** `MotifMap` (`src/shared/motifs/types.ts`).
  Each occurrence has its part, staff, note indices, score-time span, bars,
  transposition, similarity, and a statement id shared by doublings.
  `activeOccurrences` is what the stage should draw. Times are score
  seconds, mapped through the sync function like notes. The look is the
  visual redesign's call, but it must not use brightness or section color,
  which stay reserved for written dynamics and sections.

Training data is not needed. Accuracy is checked against an evaluation
fixture (`fixtures/motifs/tchaikovsky-6-mvt1.json`): the Allegro theme
(bar 19 and the development fugato) and the second theme (bars 89 and 305)
are found, and the bassoon's opening cell finds the Allegro theme. On that
score (17 parts, 354 bars, about 18,700 notes), discovery takes about 0.1 s.

## Consequences
Results are explainable ("same intervals, 5 semitones up, 90% similar"),
reproducible, and testable without a model or a dataset. Weaknesses: the
top-note line misses a motif in an inner voice of a chorded staff; a lower
voice moving under a held note can make the line jump; pure-rhythm motifs on
unpitched percussion are not searched; and the ranking is a heuristic.
Revisit with point-set methods (SIA/SIATEC) if inner voices matter. If the
ranking needs learning, each Keep or Delete a user makes is a free label;
log them first. Public benchmarks (JKU Patterns Development Database,
MTC-ANN) can extend the evaluation once their licenses are checked.

## Saving and editing (added 2026-11-19)
- **Storage.** A `motifs` JSONB column on `app.projects`
  (migration `20261119_01_project_motifs.sql`), written whole by
  `PUT /api/projects/:id/motifs` through the shared validator
  (`parseMotifMap`), cleared with sync and display when the score is
  replaced. The client store autosaves it like display (500 ms debounce,
  keepalive on page close when small enough). Motif edits are not part of
  display undo; deleted motifs stay in the map and can be restored.
- **Project file** version 2 carries `motifs`; v1 files migrate to none. On
  open, occurrences are reconciled with the new parse (`reconcileMotifs`).
- **Editing lives on Customize**, not Sync: Sync appears only with a
  recording, motifs come from the score alone, and choosing what to
  highlight is a display decision. The properties panel gets a Motifs tab
  (`components/customize/MotifsPanel.tsx`): Find motifs (worker), match
  closeness, Find similar from a part and bar range, the motif list with
  Keep / Delete / Rename, passages to listen to or reject, and deleted
  motifs to restore. The part lanes outline the open motif's passages in
  ink (dashed while suggested), scroll to its first passage, and have a
  select tool that picks a bar range by dragging across a lane.
- **The stage does not show motifs yet**; that is the visual redesign's
  call (read `activeOccurrences`).
