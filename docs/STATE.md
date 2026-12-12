# Project state

Edited only on `main` (or in the PR that merges). Everything Claude needs to
know about *where we are* lives here; *what we're building* lives in `docs/spec/`.

Last updated: 2026-12-12 (`feat/redesign-with-walkthroughs`, PR #25: the spotlight walkthrough, top-down Editor panel, text on screen, transform labels, Smooth-only sync and the clean stage, ADRs 0049–0055, merged onto the redesign, not deployed until it merges; before that PRs #21 and #22: one light design language, "Paper and ink", and the stage as ink on paper, ADR 0048; before that `chore/repo-audit-cleanup`: repository audit and cleanup, ADRs 0043–0046, not deployed until it merges; before that PR #17, Next.js 16.5.1, PR #18, a shorter MP4 export in CI, PR #14, the effects stack, and PR #12, the marker guide)

## Status by requirement

| # | Requirement | Status | Branch / owner | Notes |
|---|---|---|---|---|
| 1 | Upload score (MusicXML) + optional MP3 | in review | feat/backend-integration | Presigned S3 uploads; server parse-score job with the shared parser (`src/shared/score`); `.mxl` supported |
| 2 | Sync score and audio (auto + manual, confidence) | in review | feat/redline-sync | Integrated tempo from original search, ported to the Web Worker (ADR 0014) and brought to parity with its Python reference (ADR 0024), chroma DTW fallback (ADR 0009); note-level markers, pending until a recompute (ADR 0018), fixed anchors inside the aligners (ADR 0021) that re-time only the stretch they reach (ADR 0024); range recomputes (ADR 0019); on real recordings 288/290 (Tchaikovsky 6) and 393/426 (Romeo and Juliet) consensus bars within 100 ms; Smooth only (ADR 0052): no aligner choice, the first sync starts by itself, and the Redline code (ADR 0026) is unreachable from the interface; a spotlight walkthrough (ADR 0054) replaces the marker guide (ADR 0042); confidence is a heuristic, uncalibrated |
| 3 | Information map | in review | feat/backend-integration | Parser + 20 quirk fixtures; stored as `info-map-<job>.json` in S3; types in `src/shared/info-map.ts` |
| 4 | Customize display (one style, colors, positions, 64 parts) | in review | feat/customize-redesign, feat/motif-detection | Desktop-style editor (ADR 0022): menu bar, tool bar, undo/redo, part lanes; settings autosave to `projects.display`; 64 parts at 60 fps on a fast machine. Effects in scope (2026-12-07): motif rings and particles (ADR 0035) as effect clips on the timeline (ADR 0036), found with quick insert (E) and the Effects library (ADR 0037); spotlight, rhythm line and pitch trail clips (ADR 0038, project file v3). Top-down Editor panel with one place per control (ADR 0053), no style chooser (ADR 0055), text on screen (ADR 0051), transform labels (ADR 0050), a spotlight walkthrough on a first visit (ADR 0054) |
| 5 | Generate the visual | in review | feat/backend-integration, feat/light-design-language | WebGL2 glow renderer (ADR 0039) with a Canvas 2D overlay; labels drawn on canvas for export. The stage is paper and the glows are ink: depth of color = written dynamic (ADR 0048). Clean stage (ADR 0049): no pp → fff ladder and no conductor mark on the stage or in video |
| 6 | Export (project file, MP4) | in review | feat/backend-integration | Browser WebCodecs + mp4-muxer (ADR 0010); history in `app.exports` |
| 7 | Playback (controls, measure highlight, click-to-play) | in review | feat/redline-sync | Recordings play from their decoded audio (ADR 0025), Web Audio synth when there is no recording |
| 8 | Local saving (manual project file) | in review | feat/backend-integration | `.ovproj` zip (ADR 0012); open re-creates the project on the server |

Accounts (Better Auth, ADR 0007), library, programs, profile, settings,
activity and usage are backed by Postgres on the same branch.

Status values: not started · in progress · in review · done · blocked

## Screens

| Screen | Status | Notes |
|---|---|---|
| Sign in / Sign up | wired | email + password; Google when configured |
| Library, Programs, Profile, Settings | wired | real data; decluttered; a temporary sample project (Tchaikovsky 6 · Hallé) is added to every library unless `SAMPLE_PROJECT=off` (which also removes the Import card and the `sample-files` route, ADR 0046); it opens on Sync |
| Import | wired | real uploads, parse job, open `.ovproj`; temporary "Use sample files" |
| Sync | wired | workspace with resizable panes (ADR 0017): engraved score with confidence per bar (ADR 0015), joint playback with piano roll and waveform (ADR 0020), markers and measures sidebar; nudge default, ms advanced; spotlight walkthrough on a first visit, replayed from the ? button (ADR 0054) |
| Customize | wired | Editor chrome (ADR 0022); narrow layouts collapse the menus and steps |
| Preview | wired | real audio, collapsible panels; engraved score panel (OSMD, ADR 0015), schematic fallback |
| Export | wired | project file + MP4, history |

## Open questions (need a human decision)

1. ~~Rendering library for export~~ – Canvas 2D in the browser (ADR 0010); PixiJS/Three still possible behind `GlowRenderer`.
2. ~~Alignment method~~ – chroma DTW in the browser (ADR 0009); Sync Toolbox server-side is the upgrade path.
3. ~~Visual direction~~ – one light language, "Paper and ink" (ADR 0048, supersedes 0005). The dark theme is removed from the interface; the stored `theme` preference is kept but not applied.
4. **Audience** – new listeners following a symphony vs musicians maximizing prep time; needs confirmation.
5. ~~MP4 export~~ – in-browser WebCodecs (ADR 0010).
6. ~~Transcription pipeline~~ – removed from the code (ADR 0043). **Still to do by hand:** drop its unused tables (SQL in ADR 0043; destructive, and `dev:aws` shares the production database) and delete its idle AWS resources (`infra/README.md`).
7. ~~Hosting the Next.js image~~ – App Runner, deployed from `main` by `deploy.yml` (first green deploy 2026-11-16); since ADR 0045 only after the CI workflow passes.
10. **Sample project and Redline experiment** – the sample project is on by default and marked temporary; the Redline choice is gone from the interface (ADR 0052) but its code is still in the repository. The Hallé recording is a commercial release and the redline source license is unconfirmed: remove or switch off before an official launch (README checklist, ADR 0026).
11. **Old info maps** – scores imported before `feat/redline-sync` keep the old score clock until re-imported. Re-parse on load when `timing.expression` is missing?
8. **Password reset** – needs an email provider (Better Auth `sendResetPassword`); until then a lost password loses the account.
12. ~~Marker guide strictness~~ – the marker guide is removed; the spotlight walkthrough (ADR 0054) can always be skipped and never blocks a step.
13. ~~Open work outside `main`~~ – PR #5 (audio-to-score transcription, experimental) was closed without merging on 2026-12-12; its branch `sulaiman/audio-to-score` builds on files ADR 0043 removed (`src/server/pipeline/`). Motif detection and the effects stack merged with PR #14.
9. **Storage quotas** – uploads are capped per file (50 MB score, 500 MB recording, 2 GB export; enforced by a signed size since ADR 0046) but there is no per-user quota, no limit on the number of projects, and no lifecycle rule for abandoned uploads yet.
14. **Security follow-ups** – from the 2026-12-11 review, listed in ADR 0046: the score parse still runs on the server's one thread (a worker with a memory limit and a timeout is the fix); no rate limit outside `/api/auth/*`; no email verification; no script Content-Security-Policy. (The Next.js upgrade to 16.5.1 merged with PR #17.)
15. **Repository settings** – `main` is not protected, the `production` environment has no branch rule, and secret scanning and Dependabot alerts are off (ADR 0045). Needs a repository admin.
16. **Test-only code in the effects stack** – `sectionTints`, `segmentAt`, `stackRows`, `visibleMotifs` and the `PALETTES` re-export are used only by tests. Wire them up or remove them with their tests.
17. **A dark ("night") stage for video** – ADR 0048 removes the dark theme, so every MP4 now has a paper background. Bringing a dark stage back is a second finish pass plus a display setting, and needs its own decision.
18. ~~ADR number 0043 is used twice~~ – renumbered in PR #25: the stage safe area record is 0047 and the walkthrough branch's records are 0049–0055.
19. **No dynamics legend in the video** – the clean stage (ADR 0049) removes the pp → fff ladder, so an MP4 no longer says what depth of color means; Preview keeps the legend beside the stage. The rule is that every color encoding has a visible legend: bring a small ladder back to the video, or accept the markings on the labels as the explanation?

## Known breakage

- The screen-by-screen pass of ADR 0048 was cut short. Not restyled yet:
  Settings (serif headings, a card title per group), and in the Customize
  Editor panel the Stage section, the Part view, the Effects and Motifs
  sections and every effect clip view. Those files, the effect registry's
  descriptions and two stage legend notes still say "brightness", "bright",
  "dim" or "lights up" about the dynamic. The restyled screens were checked
  at 1440×900 only, not at narrow widths.
- A near-white part color is faint on the paper stage, and very dense loud
  passages darken toward a neutral color where they used to pile up light
  (ADR 0048).
- When the Bravura font fails to load from its CDN, dynamic markings show as
  empty boxes, not the Lora fallback the stylesheet comment promises (seen
  once in local screenshots).
- MP4 export needs WebCodecs: Chrome/Edge (AAC audio), Safari 26+ (AAC);
  Firefox has no AAC encoder, so exports there are video-only with a warning.
  Safari and Firefox have not been exercised yet.
- Alignment confidence thresholds were tuned on synthetic audio only. Accuracy
  on real recordings is measured against a consensus of two methods, not
  hand-annotated truth (ADR 0024).
- In "parts" label mode with 64 parts, 32 labels per side overlap (about
  17 px apart); a compact "name + dynamic" label for crowded columns is the
  follow-up.
- While playing, Preview re-renders React work every frame: with 64 parts at
  4× CPU throttle it runs about 10 fps (Customize 18). Needs a perf pass.
- The WebGL stage is slow without a GPU (CI, some VMs). Measured with Chrome
  on software GL (SwiftShader), 1280×720, 14 parts, a 41 ms frame: rendering
  is 36 ms, of which the orb pass is about 68% (24 ms), the background pass
  14%, the half-float clear 9% and the finish pass 8%; copying the frame into
  the 2D canvas is only 2 ms. A CI runner is about 7× slower than that, so a full MP4 of the 129 s demo
  recording takes ~18 min there. E2E renders a short piece to the end
  (`export-mp4.spec.ts`) and the recording workflow only starts and cancels an
  export on CI (`E2E_FULL_MP4=1` runs it in full). Speeding up the orb shader
  (per-pixel `atan`, `exp` and `pow` over quads 5.4 halo radii wide, uniform-only
  `sin` terms computed per pixel) would help real low-end machines too.
- Marker details in the Sync sidebar are 300 px wide in a narrower column and
  are clipped on the right (seen at 1440 px).
- `next build` logs a `BetterAuthError: Invalid base URL` when
  `BETTER_AUTH_URL` is not set at build time; the build still succeeds.
- Sample projects created before `feat/marker-guide` stay at Customize; new
  ones open on Sync.
- Better Auth's production rate limit trusts a client-supplied
  `x-forwarded-for`; set `advanced.ipAddress` for the App Runner proxy (what
  App Runner forwards has not been checked).
- `docs/backend/architecture.drawio` and its PNG still show the removed
  transcription pipeline.

## Later-phase backlog (not in scope)

Account-free mode and public share pages (ADR 0013) · Other score/audio formats (incl. extracting audio from MP4) · custom mappings
and gradients · pitch on the glows (the Pitch trail effect is in scope, ADR 0038), articulation, ramps, look-ahead ring · browser
auto-restore · audio-based instrument
identification (see `docs/research/sync-and-instrument-identification.md`).
