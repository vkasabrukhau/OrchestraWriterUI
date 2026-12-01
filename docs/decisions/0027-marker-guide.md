# 0027. A marker guide on the Sync page, as part of project setup

Date: 2026-12-01
Status: proposed (replaces the "How to sync" popover of 0017)

## Context
Owner, 2026-12-01: "work on a fuller marker guide on how to place them and make
that a critical part of a project set up as well as the sample project, this is
something the user needs to be walked through thoroughly".

Before this, the only guidance was a five-line popover behind a help button. It
said which controls exist, not how to judge: which note to mark, how many
markers a passage needs, how far one reaches, when to stop. There was no
onboarding of any kind after sign-up.

A first-run guide is not in the MVP scope table (ADR 0001). The owner asked for
it, so it is in scope for Sync only. It adds no new sync behaviour: every claim
in it restates ADR 0018, 0021 or 0024.

## Decision
- **One text, shown two ways** (`src/components/sync/guide/content.ts`):
  - a **walkthrough** of seven steps, done on the user's own project: find a
    bar, listen, choose the note, add the marker, move it, recompute, check;
  - a **reference** dialog with the same steps, their "good to know" lists and
    the keys, opened from the help button in the sidebar and from the empty
    Markers list.
- **The walkthrough ticks steps off by watching the page**, not by trusting the
  user: the selection, playback, `sync.manual` and the pending list. Each step
  has a `done` predicate over a snapshot. A step can always be skipped.
- **It lives in the Sync sidebar's sticky header.** A floating card would cover
  the score or the piano roll, which the user needs for the steps. The sidebar
  stays open while it runs, and the part of the workspace a step is about is
  outlined.
- **It is part of setup.** The first time a user reaches the Sync workspace an
  intro dialog opens by itself: start the walkthrough, "Not now", or "Don't
  show again". "Not now" lasts until the page is reloaded; the intro returns on
  the next visit until the user finishes or dismisses it for good. The waiting
  screen before the first sync says the check is coming.
- **Done is remembered on the profile**: `preferences.markerGuideDone`
  (default false), so it follows the user across devices and projects. It is
  per user, not per project: the full walkthrough on every project would be
  noise, and the reference is one click away.
- **The sample project opens on Sync** (stage `sync`, was `customize`), so a new
  user's first project starts with the walkthrough on a real recording. Its
  sync is still the finished one, without markers.
- It does not block "Continue to Customize". A user with a good sync has
  nothing to mark.

## Consequences
- Existing users see the intro once on their next visit to Sync, because the
  preference defaults to false.
- Sample projects created before this change stay at Customize.
- The copy must follow the sync rules. When pending markers, recompute ranges
  or marker reach change, `content.ts` changes with them.
- The walkthrough leaves a real marker on the user's project. The last step
  says how to delete it.
- End-to-end tests start past the guide (`setMarkerGuideDone` in
  `tests/e2e/helpers.ts`); `marker-guide.spec.ts` covers the guide itself.
- To revisit: a guide for Customize; showing the walkthrough's practice bar on
  the sample project instead of leaving the choice to the user; whether
  "Continue to Customize" should wait for the guide.
