# Final report: Orchestra Visualizer

**Team:** Megala Sivasankar · Lucas Sasaya · Valiantsin (Val) Kasabrukhau ·
Xuerui (Sherry) He · Zehavi Rodriguez · Stella Wang · Sulaiman Khydyr uulu

**Period covered:** Milestone 2 (2026-11-16) to the final submission
(2026-12-12). The full specification is in [SPEC.md](SPEC.md); setup, run and
test instructions are in [README.md](README.md). Earlier reports:
[MS1-PROGRESS.md](MS1-PROGRESS.md), [MS2-PROGRESS.md](MS2-PROGRESS.md).

## 1. The system

### Motivation

An orchestra is up to a hundred people on stage, and a recording flattens them
into one sound. A listener who doesn't read scores often can't tell whether the
melody is in the clarinets or the violas, or which section just came in. A
musician preparing for rehearsal has the opposite problem: the information is in
the score, but finding "who plays this passage, and how loud is it written" takes
time. Both need the score's information shown in time with the music.

### What it does

Orchestra Visualizer is a web app that shows each part of the orchestra on a
labeled seating plan while a recording plays. The stage is paper and each part
that plays is a pool of ink: **the depth of its color shows the dynamic written
in the score (pp is a faint wash, fff the full color) and its hue shows the
section**, so a quiet written passage never looks loud just because the
recording is.

A user works through five steps:

1. **Import** a MusicXML score and, optionally, an MP3 of a performance. The
   server parses the score into an *information map*: every note of every part
   with its time, pitch, written dynamic and articulation.
2. **Sync** (only with a recording). An automatic aligner starts by itself,
   times every bar against the recording and rates its confidence. The user
   checks the result on an engraved score and a piano roll over the waveform,
   and corrects it by placing markers on notes; each recompute treats the
   markers as fixed anchors. On a first visit, a short spotlight walkthrough
   lights up the main features one at a time (Customize has one too).
3. **Customize** the display: pick a seating arrangement, move and recolor
   parts, hide parts, group colors, add timeline transforms (optionally with a
   text label placed on the stage), place effects such as motif rings, a
   spotlight, a rhythm line, a pitch trail or bands between doubled parts, and
   choose which text appears in the video. Motifs can be found automatically.
4. **Preview** the result with audio (the recording, or audio synthesized from
   the score).
5. **Export** an MP4 with audio, rendered in the browser, or a `.ovproj`
   project file that reopens the whole project.

Projects are stored per account on the server, so work comes back across
sessions and devices.

### Intended use cases

- A **concert-goer or student** follows a symphony and can say which section
  is playing, and when a theme comes back, without reading music.
- A **conductor or player** checks who plays a passage and at what written
  dynamic before rehearsal, and jumps to any bar by clicking it.
- A **teacher or pre-concert speaker** exports a video of a movement with the
  motifs highlighted for a class or a talk.

### How it is built

One Next.js 16 application (TypeScript, React 19) with an HTTP API (Hono) in
the same process, Postgres for accounts and project data, and S3 for files.
Score parsing runs on the server with a parser shared with the browser.
Everything that needs the decoded audio or the renderer runs in the browser:
alignment and motif search in Web Workers, a WebGL 2 stage that lays the
parts down as ink on paper, and MP4 encoding with WebCodecs. It deploys to AWS App Runner with Aurora PostgreSQL and S3,
from `main`, only after the CI suite passes. Architecture details and the
interfaces between components are in SPEC.md §5.

## 2. Response to the Milestone 2 feedback

**1. Validate the matching more strongly; say what the "two methods" are;
hand-label varied passages.**

- **The two methods.** On Tchaikovsky 6/I (Hallé, 354 bars) the reference is
  where the Python pipeline from Score Sync Lab (the research prototype our
  default aligner was ported from) and Sync Toolbox's MrMsDTW with DLNCO onset
  features agree within 150 ms: 290 bars. On a live *Romeo and Juliet* (held
  out; the Python pipeline crashes on that score) it is MrMsDTW and our port of
  the Redline aligner: 426 bars. Our default aligner gets 288/290 and 393/426
  of those bars within 100 ms (ADR 0024; `scripts/eval-real.ts`). We now state
  this in SPEC.md §9.
- **What this misses.** Consensus bars are, by construction, the bars that
  are easy for two methods. The bars where they disagree (64 in Tchaikovsky)
  are exactly the hard ones, and they have no truth at all.
- **Hand labeling: not done.** We did not hand-label passages, so confidence
  is still uncalibrated and we cannot yet say whether "Next uncertain" lands
  on the wrong bars. What we did instead on the matching side was make
  correction easier and more likely: the Sync page is the sample project's
  first screen, the first sync starts by itself with one aligner and no
  choice to make (ADR 0052), and a spotlight walkthrough shows a first-time
  user the confidence map, where to add a marker and how to apply it
  (ADR 0054, which replaced a text-heavy seven-step marker guide, ADR 0042).
  See §5 for why this slipped and §6 for the plan.

**2. Run the with/without study and choose an audience. Not done.** We did
not run the study, so the audience question (SPEC.md §10) is still open. The
time went into the visualization framework (point 3), which the study needs
in order to compare anything beyond the default glow. We did write down the
full journey from sign-in to export and what is intuitive, fixed or open at
each step (`docs/plan/user-journey.md`), which is the script we would use for
the study's tasks. The final redesign makes one question for the study
sharper: the stage no longer carries a pp → fff key (ADR 0049), so whether a
first-time viewer reads depth of color as loudness from the dynamic markings
on the labels alone is now an assumption to test.

**3. Make the musical-to-visual mapping declarative and extensible, and show
two genuinely different views. Partly done.**

What changed since MS2:

- **Color is now rules, not code** (ADR 0030). Parts belong to color groups.
  Each group has a rule per channel (hue, saturation, brightness), and each
  channel follows `none | pitch | instrument | dynamic`, with ranges set by two
  end colors and palettes (ADR 0034). "Pitch → hue" or "instrument →
  saturation" is a setting, saved in the project file.
- **Changes over time are data.** A timeline transform says "from bar A to
  bar B, for these sections, groups or parts, change color, movement or size,
  added on top of or replacing what is below", on stacked layers with opacity
  (ADRs 0030, 0032, 0033).
- **Effects are a registry.** An effect is a typed clip in the project file
  plus a registered entry with a pure per-frame model and a draw function
  (ADRs 0036–0039). The timeline, quick insert, effects library, legend and
  MP4 export pick up a new effect from the registry with no changes of their
  own. We used it to add five effects: note rings, spotlight, rhythm line,
  pitch trail (pitch → offset from the glow) and doubling bands.

- **What the video says is data too.** Which text appears on the stage and in
  the MP4 (color key, transform notes, effects key, caption, bar number) and
  its wording are display settings saved with the project (ADR 0051), and a
  transform can carry a label the user writes, styles and places (ADR 0050).

What is still missing: the vocabulary is closed. A user picks from fixed
features and fixed channels; they cannot write an arbitrary rule such as
"pitch → height" for the glows themselves, and we did not ship a second view
with a different layout. We removed the placeholder "Abstract" style card
(ADR 0055) instead of showing a choice that did nothing. The final redesign
did change the whole look of the stage, from light on a dark stage to ink on
paper (ADR 0048), by changing the color conversion and the renderer's last
pass only, but that is the same view restyled, not a genuinely different one.
The effects show that the pipeline accepts new mappings cheaply, but an
effect is still code. §5 explains the choice.

**4. Motifs and source separation; transcription optional.**

- **Motifs: done.** A deterministic engine (ADR 0035) finds recurring motifs
  by interval and rhythm, so transposed, augmented and diminished statements
  match, and finds passages similar to one the user selects. The user keeps
  or rejects each suggestion; kept motifs show as rings on the stage and in
  the MP4. On Tchaikovsky 6/I it finds the Allegro theme (including the
  development fugato) and the second theme, and the bassoon's opening cell
  finds the Allegro theme.
- **Source separation: not tried.** Two cheaper instrument cues made accuracy
  worse at MS2 (ADR 0024), and without hand-labeled truth we couldn't have
  shown that separation helps.
- **Transcription: dropped** (ADR 0043). It had no UI, ran a placeholder
  model, and cost an AWS client in every process, two dependencies and three
  route groups. We removed it from the code, and the branch's PR (#5) was
  closed without merging.

**5. Storage and authentication policy before opening the app.**

- **Policy:** the hosted app is for the team and invited testers until the
  remaining gaps below are closed. The sample project, whose recording is a
  commercial release, is switched off with one setting (`SAMPLE_PROJECT=off`)
  before any wider opening.
- **Done** (ADR 0046, from a security review on 2026-12-11): upload sizes are
  signed into each presigned URL and checked again on registration (50 MB
  score, 500 MB recording, 2 GB export); at most three parse jobs per account;
  a parser upgrade that removes a slow-input attack; an open redirect closed;
  security headers on every response; deploys wait for CI (ADR 0045).
- **Still open** (STATE.md questions 8, 9, 14, 15): no per-user quota, no
  rate limit outside sign-in, no email verification or password reset, and
  `main` is not a protected branch.

## 3. Progress since Milestone 2

Merged to `main`:

| PR | What |
|---|---|
| #10 | **Sync accuracy work** (`feat/redline-sync`): aligner parity with the Python reference, parser fixes for `<offset>` and mixed meter, a 10 Hz refinement, DTW jumps for repeats and cuts, markers whose effect stays local, playback from the decoded audio (exact after a seek), the Redline aligner as an experiment (later taken out of the interface, PR #25), and the Tchaikovsky 6 sample project (ADRs 0024–0026). |
| #12 | **Marker guide**: a seven-step walkthrough on the user's own project and a reference dialog; the sample project opens on Sync (ADR 0042). Replaced by the spotlight walkthrough in PR #25. |
| #14 | **Customize and the visualization, rebuilt** (one integration of three branches): a setup flow with nine seating presets (ADRs 0027, 0029); the **Orchestra Glow** WebGL 2 renderer for the stage, Preview and the MP4 (ADR 0028); a dock of movable, resizable panels (ADR 0031); color groups, timeline transforms on layers and a drifting pull (ADRs 0030, 0032, 0033); color ranges and palettes (ADR 0034); **motif detection** (ADR 0035); **effect clips**, the effects library and quick insert, spotlight, rhythm line, pitch trail, doubling bands, hiding effects by type (ADRs 0036–0041); project file version 4. |
| #16 | **Repository audit**: the transcription pipeline and the in-memory mock API removed, deploys gated on CI, upload and parse limits, unused code and duplicate tests removed (ADRs 0043–0046). |
| #17, #18, #19 | Next.js 16.5.1 (security advisories); a shorter MP4 export in CI, with the WebGL stage profiled on software GL; the Docker image build fixed and built on every PR. |
| #21, #22 | **"Paper and ink"**, one light design language (ADR 0048): every screen restyled with one heading, less text and tactile controls; the stage became paper and the glows ink, so the written dynamic shows as depth of color; the dark theme removed. Merged with **`fix/customize-stress`** (ADR 0047): a stress test of Customize with 1–64 parts, long and non-Latin names and narrow panels, which fits every seat inside the stage, switches crowded label columns to compact one-line labels, and fixes a dozen interaction bugs. Also the architecture diagrams for the presentation. |
| #25 | **Redesign with walkthroughs**: spotlight walkthroughs on Sync and Customize replace the marker guide (ADR 0054); Sync always uses Smooth and the first sync starts by itself (ADR 0052); the Editor panel reads top-down with one place per control (ADR 0053); no style chooser (ADR 0055); text on screen as a saved display setting (ADR 0051); transform labels (ADR 0050); a clean stage with no dynamics ladder or conductor mark and the seating grid as an editing aid (ADR 0049). |

Quality: **894 unit and component tests in 91 files** (466 at MS2), 7 API
suites, 17 Playwright specs (new since MS2: effect clips, motifs, palettes,
glow visualizer, MP4 export to the end, walkthrough, stage text, transform
label), and **55 ADRs** (23 at MS2). Every branch has a handoff log in
`docs/handoffs/`.

## 4. Contributions in this period

> **TODO (team):** each person, please check your row. Rows marked
> *(from git)* were drafted from the repository history; work outside the repo
> (Figma, meetings, testing, research) isn't in git.

| Teammate | Contributions since MS2 |
|---|---|
| Megala Sivasankar | Helped overhaul the UI, worked with Stella on design and developed a Logo for the app, helped create the new user workflow and learner workflow. Tested different styles and UI structures for optimal understandability. Worked with Lucas to implement stylistic changes and new UI.  |
| Lucas Sasaya | Rebuilt Customize: the setup flow and arrangement presets, the parts list and Editor panel (ADRs 0027, 0029); ported the Orchestra Glow visualizer to WebGL 2 and made it the one renderer for the stage, Preview and MP4 (ADR 0028); the dock of movable panels (ADR 0031); color groups, timeline transforms, layers and the drifting pull (ADRs 0030, 0032, 0033); color ranges and palettes (ADR 0034). Wrote the user-journey map and the Customize plans, and finished the Redline sync work that merged in PR #10. Cleaned up walkthrough for new user experience. |
| Valiantsin (Val) Kasabrukhau | - UI refactor to new UI<br>- Cutting and refactoring testing suite and stale code and features from the code base<br>- Refactoring architecture to produce a slimmer task to decrease loading times for user experience<br>- Redesigning new user onboarding and user flow |
| Xuerui (Sherry) He | Built motif detection and its particle and ring visuals (ADR 0035); effect clips, the effects library and quick insert, and the spotlight, rhythm line and pitch trail effects (ADRs 0036–0038); merged the WebGL stage with the effects (ADR 0039); hiding effects by type (ADR 0040); doubling bands (ADR 0041). Stress-tested Customize and fixed visual and interaction bugs (`fix/customize-stress`). Prepared the MS2 and final submissions. |
| Zehavi Rodriguez | Further developed the Visualization and worked with Lucas and meg to put some final touches on the app, also worked on the walk through portion of the UI, and workshopped different designs and UI styles with Stella and Megala. Did crash testing of the app with different music files. |
| Stella Wang | Designed specs for a UI overhaul restyling the app. Prototyped and iterated mock walkthroughs of all web pages with new improved icons, font, layout, and text. |
| Sulaiman Khydyr uulu | Worked with Val to crash test the app, finalized the back end and fixed a ton of bugs ranging from small to big. Created diagrams for presentation and worked to merge all branches |

## 5. Status of planned features

Legend: **Done** = implemented and integrated on `main`, with tests.
**Not validated** = implemented, but not merged or not checked where it
matters. **Partial** = some of it is built. **Not done** = not implemented.

### Basic features (the eight requirements and the MS2 must-haves)

| Feature | Status | Notes |
|---|---|---|
| R1 Upload score and optional MP3 | Done | `.musicxml`, `.xml`, `.mxl`; signed size limits |
| R2 Sync: automatic alignment, confidence, markers | Done | Smooth aligner with a chroma DTW fallback behind `runSync`, starting by itself; markers as anchors; range recomputes; spotlight walkthrough |
| R3 Information map | Done | Shared parser, quirk fixtures |
| R4 Customize (one style, colors, positions, 64 parts) | Done | Plus groups, transforms with labels, palettes, effects, text on screen, walkthrough |
| R5 Generate the visual (Preview) | Done | Same renderer as the MP4 |
| R6 Export project file and MP4 | Done in Chrome and Edge | Safari and Firefox not validated; Firefox is video only |
| R7 Playback | Done | Decoded-audio playback; synthesizer without a recording |
| R8 Saving (project file) and accounts | Done | `.ovproj` version 4, server-side projects |
| Merge the sync accuracy work (MS2 must-have 1) | Done | PR #10; re-parsing old info maps is still open (STATE.md question 11) |
| Ground truth and confidence calibration (must-have 2) | Not done | See below |
| User study and audience choice (must-have 3) | Not done | See below |
| Visual mapping rules (must-have 4) | Partial | Rules for color, transforms and effects; no open rule language, no second view |
| Finish MS1 leftovers (must-have 5) | Partial | Compact labels for crowded columns: done (ADR 0047). Preview performance pass, Safari/Firefox checks, proxy-aware rate limiter, storage quota: not done |
| Decide on transcription (must-have 6) | Done | Dropped (ADR 0043) |

### Advanced features (MS2 optional list)

| Feature | Status | Notes |
|---|---|---|
| Motif highlighting, manual and automatic | Done | Validated on one piece (Tchaikovsky 6/I) only |
| More mapping rules (pitch, articulation, user rule sets) | Partial | Pitch → hue/saturation/brightness and pitch trail; articulation reaches the glow through the renderer; rule sets are saved per project, not shareable |
| Source-separation experiment | Not done | |
| Rigid sync method; markers for Redline | Not done | Redline was taken out of the interface instead (ADR 0052), so markers for it are moot; "rigid" is named in the code but not built |
| Password reset | Not done | Needs an email provider |
| Public share pages, Sibelius/PDF input, YouTube | Not done | Later phase |

Also **not validated**:

- ADR 0028 lets the recording's overall loudness drive the stage's backdrop
  and swells, which stretches our first design principle; it is merged but
  awaits the team's sign-off.
- The "Paper and ink" redesign (ADR 0048, still "proposed") is merged, but
  its screen-by-screen pass was cut short: Settings and some Customize Editor
  views (the Part view, effect clip views) keep older styling, and some of
  their text still says "brightness". The restyled screens were checked at
  1440×900 only.
- The clean stage (ADR 0049) removed the pp → fff key from the stage and the
  video; nobody has checked yet that viewers read depth of color without it.
- The Redline code is still in the repository, unreachable from the
  interface, with an unconfirmed source license.

### Why some features were not finished

- **Hand-labeled truth and calibration.** Labeling is slow and needs care:
  someone has to listen bar by bar to an 18-minute movement and mark where
  each downbeat is heard, and the bars worth labeling are the ambiguous ones
  (pauses, rubato, soft entrances), where even a careful listener hesitates.
  We underestimated this and kept postponing it behind feature work that was
  visibly unfinished. We chose to ship a working correction loop (markers as
  anchors, local recomputes and a walkthrough that shows them) over a
  better-measured aligner, on the reasoning that a user can fix a wrong bar
  but can't use a confusing editor.
- **User study.** It needs a deployed build of the final visualization,
  recruited participants from two audiences and a fair "without" condition.
  The effects stack merged on 2026-12-11, one day before the deadline, and the
  stage's whole look changed on 2026-12-12 (light on dark became ink on
  paper). We did not want to study a visualization that was about to change,
  which left no time to run sessions.
- **An open rule language and a second view.** Feedback 3 asked for a
  framework rather than hard-coded options, and we agree, but the renderer we
  adopted (Orchestra Glow) computes its scene from fixed musical features, so
  routing an arbitrary feature to an arbitrary channel means reworking the
  scene evaluator, not just the UI. We built the extensible parts where they
  were cheap (color rules, transforms, the effect registry) and left the
  general rule language and a non-seating view for future work.
- **Performance and cross-browser checks.** The WebGL stage is fast on a GPU
  and very slow without one, which also made CI exports slow; we profiled it
  (STATE.md "Known breakage") but did not optimize the shader. Safari and
  Firefox stayed behind Chrome and Edge, where MP4 export with audio works.

## 6. Future work

### Directions

1. **Validation.** Hand-label about 50 bars each of three varied recordings
   (a repeat, a long pause, a rubato passage), report timing error and the
   precision and recall of "Next uncertain", and recalibrate confidence.
   `scripts/eval-real.ts` already accepts any reference table.
2. **The study.** Run the with/without tasks (name the section, follow
   entrances, recognize a returning theme, rehearsal questions, fix a sync)
   with both audiences, and choose the primary audience from the results.
   Also test whether depth of color reads as loudness without an on-stage key
   (ADR 0049), and whether video viewers want a dark "night" stage back.
3. **A real mapping language.** Expose the scene's features (pitch, dynamic,
   articulation, section, motif membership) and channels (depth of color, hue,
   size, position, motion) as a typed rule list read by the evaluator, and
   build a second view (a scrolling piano roll, reusing the Sync roll's
   model) from the same info map to prove it.
4. **Source separation** for the stretches where aligners disagree, adopted
   only if it moves the hand-labeled numbers.
5. **Wider input**: other score formats and audio formats; sharing pages.

### Deployment and maintenance plan

- **Today:** pushes to `main` run the full CI suite and then deploy one Docker
  image to AWS App Runner (1 vCPU / 2 GB) with Aurora PostgreSQL and S3;
  migrations run on boot; the deploy fails if App Runner rolls back.
- **Before opening beyond invited testers:** protect `main` and add a branch
  rule to the `production` environment; turn on secret scanning and
  Dependabot; add a per-user storage quota and an S3 lifecycle rule for
  abandoned uploads; rate-limit every route with the App Runner client IP;
  add email verification and password reset (needs an email provider); move
  the score parse into a worker with memory and time limits; switch off the
  sample project, and delete the unreachable Redline code (or confirm its
  license).
- **Cost and scale:** heavy work (alignment, motif search, rendering, MP4
  encoding) runs on the user's machine, so the server mainly handles metadata
  and presigned URLs and one App Runner instance goes a long way. Storage is
  the cost that grows, hence the quota.
- **Maintenance:** dependencies are pinned by the lockfile and upgraded in
  small PRs (as with Next.js 16.5.1); the drop of the transcription tables and
  idle AWS resources is a one-time manual task listed in ADR 0043.

### Expected challenges

- **Rights.** Recordings and many scores are copyrighted. Public sharing needs
  a policy on what users may upload and publish.
- **Browser features.** The app depends on WebGL 2 and WebCodecs; Firefox has
  no AAC encoder and low-end machines without a GPU render slowly.
- **Scaling the editor.** Every new effect adds settings; keeping Customize
  learnable for a first-time listener (principle 2) gets harder.
- **Accuracy on hard recordings**: live concerts, cuts, repeats and very soft
  passages remain where the aligner needs the user.
- **Ink on paper with many parts.** A near-white part color is faint on paper,
  and dense loud tuttis of different sections darken toward a neutral color.
  At 64 parts that may read as mud; lowering the glows' halo is the first
  lever (ADR 0048).

### What the design does to anticipate change

- **Narrow interfaces.** The UI calls one sync function (`runSync`) and never
  knows which aligner ran (ADR 0019), so a better method, or a server-side
  one, drops in; taking Redline out of the interface (ADR 0052) changed no
  screen that reads sync results. The stage sits behind one evaluator and
  renderer, already swapped once from Canvas 2D to WebGL without touching the
  screens, and the move from light on dark to ink on paper (ADR 0048)
  changed the color conversion and the final pass, not the scene evaluator.
- **One data model.** Every consumer reads the info map, never MusicXML, so a
  Sibelius or PDF importer only has to produce an info map. Clips,
  transforms and motifs are stored in score time, so re-aligning never moves
  them off the music.
- **Registries and tagged unions.** Effects are registry entries and a tagged
  union of clip types, so a new effect is one new entry, model and draw
  function.
- **Versioned, strictly parsed files.** The project file carries a version
  with migrations (now 4); one strict parser per shape serves the server, the
  file loader and the client, and an older app says "made in a newer version"
  instead of failing. New settings such as text on screen and transform labels
  were added as optional fields, so they needed no new version and an older
  reader simply drops them.
- **Shared code.** The parser, contracts and motif engine live in
  `src/shared`, so work can move between the browser and the server.
- **Decisions are written down.** 55 ADRs and per-branch handoff logs let a
  new contributor, or an AI coding agent, see why the code is the way it is.
