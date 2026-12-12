# 0054. Spotlight walkthroughs on Sync and Customize; the marker guide goes

Date: 2026-12-12
Status: accepted (replaces ADR 0042's marker guide)

## Context
The marker guide (ADR 0042) taught Sync with long text: an intro dialog and
seven steps of paragraphs and tips. Owner, 2026-12-12: it "heavily relies on
text explanation"; instead "highlight the most important features on the sync
page and the customize page by using a text box that appears next to these
features in order and dims the rest of the background ... the option to
replay this ... a question mark in the corner". Then: "scrap the current
marker guide ... start on first visit." The box text was agreed step by step
with the owner.

## Decision
- One overlay, `src/components/tour/Tour.tsx`: the page fades toward paper; the step's
  feature is lit in a rounded cut-out with a ring in the functional blue
  `--mark` (restyled for Paper and ink, ADR 0048; first built as a dimmed
  page and a brass ring); a small box beside it
  (count, short title, one or two sentences, key chips) with Back, Next/Done
  and Skip walkthrough; ← → Enter Esc. The lit feature can be used while it
  runs (its keys go to the page while you work in it); the rest of the page
  can't be clicked. Each spot appears in place with a short fade, never
  sliding from the last one (owner: "less distracting movement").
- A box can tag things on the page: the roll's playhead ("Playhead"), and an
  example marker pin drawn on it. Drawings only. Boxes about the roll first
  move the playhead into the roll's view.
- Steps live in `src/components/tour/steps.ts`: Sync 8, Customize 11. A step
  opens what it needs first (a pane, a minimized panel, an Editor section,
  restored afterwards) and is skipped when its feature isn't on the page.
- It starts by itself on a user's first visit to each page;
  finishing or skipping saves `preferences.toursDone` on the account. A ? button
  in the bottom-right corner replays it; the last box points at that button.
- The marker guide, its help icon and `preferences.markerGuideDone` are
  removed. Its marker keys survive as key chips (A, R) in the boxes.

## Consequences
- What the guide taught in depth (choosing a clear note, how far a marker
  reaches, looping a passage) is no longer in the app. The Markers section's
  empty-state line still says how to place one and that recompute applies it.
- STATE.md open question 12 (guide strictness) no longer applies.
- New features worth a box get a step in `steps.ts` and a `data-tour` hook.
