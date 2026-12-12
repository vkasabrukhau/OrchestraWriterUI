# Orchestra Visualizer: specification

Last updated: 2026-12-12, final submission. This spec describes what is built
on `main` (through PR #25). Each requirement has acceptance criteria that can
be checked by hand in the running app or by the named automated tests. The
original requirement text is in `docs/spec/requirements.md` and
`docs/spec/design.md`; the reason behind each technical choice is in an ADR
in `docs/decisions/` (0001–0055), cited as "ADR nnnn".

## 1. Purpose

The app shows which parts of an orchestra are playing, and how loud the score
says they are, while a recording plays. A user uploads a MusicXML score and an
optional MP3, checks that the score is lined up with the recording, sets up the
display, previews it, and exports a project file or an MP4 with audio.

Intended users:

- **New listeners**, who want to follow a symphony without reading a score
  ("that's the oboe; now the whole brass section").
- **Musicians short on preparation time**, such as a conductor or a player who
  needs to know who plays what, and when, before rehearsal.
- **Educators and presenters**, who export a video of a piece for a class or a
  pre-concert talk.

Which of the first two is the primary audience is still open (§10).

### 1.1 Design principles

1. **Match the score.** A part's glow shows whether it plays and its
   *written* dynamic. A loud recording never makes a quiet written passage look
   loud.
2. **No training needed.** Plain part names and a legend, so a first-time
   listener can name the section that is playing.
3. **Clear when busy.** With many parts loud at once, sections still read as
   separate.

### 1.2 Visual encoding (default, before any user effect)

| What | Encoding |
|---|---|
| A part is playing | its glow is filled in, with attack and release envelopes; a resting part keeps an empty hairline ring at its seat |
| Written dynamic | depth of color on a fixed ladder pp, p, mp, mf, f, ff, fff: pp is a faint wash, fff the full color (sf/sfz/ppp map onto it; hairpins ramp between) |
| Section | hue: strings, woodwinds, brass, percussion, other; parts inside a section get tints of the section hue |
| Part name and current dynamic | a label beside the glow; the dynamic is set in the Bravura Text music font |

**Ink on paper** (ADR 0048). The stage is the page's own paper, in the app
and in the MP4, and each glow is ink. The renderer accumulates absorbance,
not light: each part's color is converted to ink (`inkOf` in
`src/lib/visualizer/glow/webgl.ts`) and the finish pass lays the sum on the
paper (paper × e^−ink, with a shoulder `INK_LIMIT`). Overlapping parts
multiply like watercolor washes, so the overlap is darker than either part
and both outlines stay readable (principle 3). A label's text and leader
line use the part's color darkened to about 4:1 contrast on paper
(`labelInk`), even where the glow itself is pale.

**A clean stage** (ADR 0049). The stage draws no fixed chrome: no pp → fff
ladder and no conductor mark, in the app or in video. The dynamic marking
beside each label explains the depth of color on the stage; Preview's side
panel and the help dialog keep a dynamics legend. The seating grid (arcs and
spokes) is an editing aid, off by default and drawn only in Customize.

The stage is the **Orchestra Glow** renderer (WebGL 2, ADR 0028), a port of a
colleague's Python visualizer. Besides the encoding above it draws note
articulation (attack shape, staccato, tremolo), sustain motion and links
between parts in harmony, and it takes one global input from the recording:
the overall RMS level drives the backdrop and ensemble "swells". Per-part
depth of color still comes from the written dynamic. This is a deliberate,
documented stretch of principle 1 (ADR 0028 is "proposed" until the team signs
it off).

User-placed **effects** (§3.4) add further channels on request: rings around
a motif, a spotlight, a rhythm line, a pitch trail, and bands between doubled
parts. Effects are ink too: their overlay multiplies onto the paper. No effect
may change a glow's depth of color or its section hue, which stay reserved for
dynamics and sections.

## 2. Scope

| Area | Built (MVP) | Later phase (not built) |
|---|---|---|
| Input | MusicXML (`.musicxml`, `.xml`, `.mxl`), optional MP3 | Sibelius, PDF, other audio formats, audio from video |
| Sync | automatic alignment, per-bar confidence, note-level markers as anchors, range recomputes, a spotlight walkthrough | hand-calibrated confidence, a "rigid" aligner |
| Display | one style on a paper stage, seating presets, colors and positions, up to 64 parts, color groups and timeline transforms, transform labels, five effect types, motif detection, text-on-screen settings, a spotlight walkthrough | the "Abstract" style, a second whole view, pitch on the glows, look-ahead ring |
| Playback | transport, current-bar highlight, click a bar or note to start, generated audio when there is no recording | — |
| Saving | `.ovproj` project file, server-side projects per account, MP4 export | account-free mode, public share pages, auto-restore |

## 3. Functional requirements and acceptance criteria

Each requirement lists what is built, then acceptance criteria (AC). "E2E" names
the Playwright spec in `tests/e2e/` that checks it; "API" a suite in
`tests/api/`; "Unit" a Vitest suite.

### R0. Accounts and library

Email and password sign-up (password of at least 8 characters), and Google
sign-in when `GOOGLE_CLIENT_ID` is set (Better Auth, ADR 0007). Each user has a
library of projects, concert **programs** (an ordered list of projects), a
profile with storage usage, and settings (reduced motion, labels, export
defaults, palettes). There is one light theme (ADR 0048); the stored `theme`
preference is kept for old profiles but not applied. Every row and S3 object is owned by one user.

- AC0.1 A new user can sign up, is signed in, and lands on an empty library
  (plus the sample project when `SAMPLE_PROJECT` is not `off`). *E2E auth,
  library-programs*
- AC0.2 A user can never read or change another user's project, job, export
  or program: such requests answer 404. *E2E api-isolation; API projects*
- AC0.3 Deleting the account deletes every row the user owns and every S3
  object under their prefix. *API profile*

### R1. Upload a score and an optional recording

The Import page has a score drop zone (required) and a recording drop zone
(optional), plus "Open project file" for `.ovproj`. Files go straight from the
browser to S3 through presigned PUTs whose size is signed into the URL
(ADR 0046). Registering a score starts a **parse-score job** on the server,
which runs the shared parser and writes the info map to S3; the page polls the
job and shows progress, warnings and errors.

- AC1.1 Dropping `fixtures/scores/orchestra-demo.musicxml` shows the title,
  part count and bar count once the job finishes. *E2E workflow-score-only*
- AC1.2 Without a recording, the page says playback will be generated from the
  score and "Continue" goes to Customize; with one, it goes to Sync.
  *E2E workflow-score-only, workflow-recording*
- AC1.3 Limits: score 50 MB (an `.mxl` entry may inflate to 50 MB), recording
  500 MB, export 2 GB. An object over its limit is rejected and deleted. An
  account may have three parse jobs in flight; the fourth answers 429.
  *API projects, parse-failures*
- AC1.4 A file that isn't MusicXML, or a score with no parts, fails the job
  with a readable message, and the project stays usable. *API parse-failures*
- AC1.5 A score with more than 64 parts fails with a message telling the
  user to combine or remove parts. *Unit `tests/unit/score/parse.test.ts`*

### R2. Sync score and recording

The Sync page (only when there is a recording) is a workspace of resizable
panes (ADR 0017): a **confidence map** (one cell per bar, red = uncertain,
with "Next uncertain"), the **engraved score** (OpenSheetMusicDisplay, ADR
0015), **joint playback** (a piano roll of the score at sounding pitch, colored
by section, over a zoomable waveform, ADR 0020) and a sidebar with Measures,
Markers and Sync settings.

On the first visit the sync starts by itself; there is no aligner choice and
no "Start sync" step (ADR 0052). Alignment goes through the single entry
point `runSync` (`src/lib/align/sync-function.ts`, ADR 0019) and runs in a
cancellable Web Worker:

- **Smooth**, the integrated tempo aligner (ADRs 0014, 0024), runs every
  sync, recompute and retry: chroma, expected vs heard loudness, attacks and
  ensemble rests; a whole-piece search at 2 Hz, a ±4 s corridor at 50 Hz and
  a 10 Hz refinement; one continuous tempo curve that only jumps at fermatas
  and rests; DTW jumps for repeated or cut passages.
- **Chroma DTW** (ADR 0009) is an internal fallback: if Smooth fails (not
  when it is cancelled), the user still gets a result, labeled "fallback
  aligner".
- **Redline** (ADR 0026), a port of a second reference aligner, is still in
  `src/lib/align/redline/` but cannot be reached from the interface; a project
  synced with it earlier still shows "Redline" as its method.

Corrections: a user places a **marker** on any note (in the score or by
dragging a note handle in the piano roll). A marker is **pending** until a
recompute (ADR 0018). A recompute runs on each pending bar ± 2, on a selected
range, or on the whole piece; inside the aligner every applied marker is a
**fixed anchor** that the search cannot cross and the tempo fit passes through
(ADR 0021), and its effect stays local to the stretch it reaches (ADR 0024).
Confidence always comes from the aligner, never from a marker.

A **spotlight walkthrough** (ADR 0054, `src/components/tour/`) replaces the
earlier marker guide. On a user's first visit to Sync (8 steps) and to
Customize (11 steps), the page fades toward paper and one feature at a time is
lit in a cut-out with a blue ring, with a small box beside it: a short title,
one or two sentences, key chips (for example `A` to add a marker, `R` to
recompute), Back, Next/Done and Skip. The lit feature stays usable; the rest
of the page can't be clicked. A step opens what it needs (a pane, a panel, an
Editor section) and is skipped when its feature isn't on the page. Finishing
or skipping saves `preferences.toursDone` on the account; a ? button in the
bottom-right corner replays it. Steps live in `src/components/tour/steps.ts`.

- AC2.1 On the first visit, the sync runs without any input, and then every bar has a time and a confidence of 0–100 %,
  shown as a colored cell; "Next uncertain" jumps to the next bar under the
  threshold. *E2E sync-workspace*
- AC2.2 Placing a marker draws it immediately, hatches its bar as pending and
  changes no timing until "Recompute". After the recompute the marker's note
  is at the marker's time and the marker becomes applied. *E2E sync-workspace;
  Unit `anchors.test.ts`, `merge.test.ts`*
- AC2.3 A range recompute changes timing only inside the range (plus its
  padding), and timing stays monotonic across the splice. *Unit
  `tests/unit/align/range.test.ts`*
- AC2.4 Accuracy on real recordings, measured by `scripts/eval-real.ts`
  against a consensus reference (§9): Tchaikovsky 6/I (Hallé) 288 of 290
  consensus bars within 100 ms; *Romeo and Juliet* (live) 393 of 426.
- AC2.5 The walkthrough opens by itself on the first visit to Sync and to
  Customize. While it runs, the lit feature works (Play plays) and the rest
  of the page can't be clicked. It steps with Next/Back (or ← → Enter), Esc
  skips it, and once finished or skipped it is saved in `toursDone` and does
  not open again after a reload. The ? button replays it. It is never a
  condition for "Continue". *E2E walkthrough*
- AC2.6 Sync state (aligner result, manual and applied markers) is saved with
  `PUT /api/projects/:id/sync` and comes back on reload. *API projects*

### R3. Information map

The MusicXML parser (`src/shared/score`, isomorphic, ADR 0008) turns the score
into the **info map** (`src/shared/info-map.ts`): per part, its name, section
and transposition, and a list of notes with score time, duration, pitch
(sounding), dynamic, style marking (staccato, slur, accent, marcato, tenuto,
…) and bar. It expands repeats, handles ties, `backup`/`forward`, `<offset>`,
tempo changes, mixed meter, grace notes and transposing instruments, and
classifies each part into a section. Every later step reads the info map,
never raw MusicXML.

- AC3.1 The parser handles its quirk fixtures (`fixtures/scores/quirks/`)
  and the Tchaikovsky 6 sample. *Unit `tests/unit/score/`*
- AC3.2 The same parser module runs on the server (parse job) and in the
  browser (`.ovproj` checks, tests) with identical output.
- AC3.3 A score that used to take seconds to parse (the slow-regex input from
  the 2026-12-11 security review) is rejected within 2 s. *Unit
  `parse.test.ts`* (needs `fast-xml-parser` 5.12.1 or later installed)

### R4. Customize the display

**Setup** (first visit, ADRs 0027, 0055): Customize opens on the
**Arrangement** screen (there is no style chooser) with seating presets (symphony
orchestra, chamber orchestra, string orchestra, chamber group, small ensemble,
wind symphony, brass ensemble, percussion ensemble, original seating), one of
which is suggested from the score's sections and part count. On a first visit
Back leaves Customize for the previous step. Every preset and default seat is
fitted inside a safe stage area (`STAGE_SAFE`, ADR 0047), keeping its shape,
and drags are clamped to the same area.

**Editor** (ADRs 0029–0034): a dock of five movable, resizable, minimizable
panels (Stage, Playback, Score, Timeline, Editor; ADR 0031). On the stage a
user drags glows to new seats, selects parts and hides them (hiding changes
the picture, never the audio). The Editor panel shows the selected part, the
selected clip, or the Display view. The Display view reads top-down, with one
place per control (ADR 0053):

1. **Parts & positions**: the parts list (the one place for group
   membership), then the seating guide, position lock, Arrangement and reset.
2. **Colors**: each group's color rule, with Palettes.
3. **Look**: glow size, labels, movement, reduced motion.
4. **Effects**: Motifs first, then adding effects, the clips, and one "Show
   on the stage" list with a master switch.
5. **Text on screen**: see below.

Labels: a part's name and current dynamic marking sit beside its glow. When a
side column crowds, it switches to a compact one-line form (name, then the
glyph in a fixed slot). Names are capped at `min(150 px, 22 %` of the stage
width`)` and end in an ellipsis; joining scripts (Arabic, Hebrew, …) are drawn
without tracking or uppercase (ADR 0047).

- **Color groups** (ADR 0030): parts belong to groups (by default one per
  section). Each group has a rule for hue, saturation and brightness, and each
  channel can vary by none, pitch, instrument or dynamic. The brightness
  channel (on paper: depth of color) varies by dynamic unless the user changes
  it; when they do, the legend adds a line for it and those labels drop the
  dynamic glyph. Hue ranges can be set by two end
  colors; palettes (five presets plus up to 24 of the user's own) apply in one
  step (ADR 0034).
- **Timeline transforms** (ADRs 0030, 0032, 0033): a transform covers a bar
  range and applies to all parts or to chosen sections, groups or parts. It
  changes color, movement (shake, a pull toward a point) or size, with fades,
  and is either added on top of or replaces what is below. Transforms live on
  layers with on/off, opacity and order.
- **Transform labels** (ADR 0050): a transform may carry a `label` (1–200
  characters, new lines allowed), anchored at a normalized stage point with
  left, center or right alignment, 12–96 px on a 1280-wide stage, Lora or
  Inter, bold, italic, a palette color and an optional box. It shows while its
  transform does and fades with it. One canvas function,
  `drawTransformLabels`, draws it on the stage and in the MP4. In Customize the
  selected transform's label has a dashed handle that can be dragged or moved
  with the arrow keys, plus nine preset spots.
- **Text on screen** (ADR 0051): `display.stageText` switches the color key
  (shown when labels are off), the transforms' automatic notes, the effects
  key, the caption (title · bar N of M) and the bar number, and sets the
  effects key's heading and the caption's title. Absent means shown with the
  default wording. Customize and Preview show the same text as the MP4; Export
  has no text switches of its own. Preview has a Text button with the same
  settings.
- **Effects** (ADRs 0036–0041): effect clips on the Timeline's Effects row,
  inserted with quick insert (`E`) or from the Effects library. Five types,
  from one registry (`src/lib/effects/registry.ts`):

  | Type | What it shows |
  |---|---|
  | Note rings | a ring and particles per phrase or motif occurrence |
  | Spotlight | darkens the stage except the chosen parts (never darkens a glow) |
  | Rhythm line | a row of points that flash on note starts; beat strength sets the spread, never the depth of color |
  | Pitch trail | particles that drift from a part, offset by pitch |
  | Doubling bands | ribbons between parts that play the same line (unison, octaves, or parallel) |

  Clips have a bar + beat start and end (so they stay on the music when the
  sync changes), parts, fades and per-type settings. Any type can be hidden
  without deleting its clips (ADR 0040).
- **Motifs** (ADR 0035): a deterministic engine (`src/shared/motifs/`, in a
  Web Worker) suggests up to 8 recurring motifs by transposition- and
  tempo-invariant interval and rhythm matching, and finds passages similar
  to one the user selects. The user keeps or rejects each suggestion; kept
  motifs are drawn as note rings where they play.
- Also: label mode (sections or parts), glow size, reduced motion, render
  scale, full screen, undo/redo (100 steps; a drag is one step), and settings
  that autosave to the server.
- The Customize walkthrough (11 steps) is described under R2.

- AC4.1 A new project's first visit opens on Arrangement (no style screen);
  confirming an arrangement opens the editor with every part seated inside the
  stage and labeled. *E2E customize-editor; Unit
  `tests/unit/visualizer/arrangements.test.ts`*
- AC4.2 Dragging a glow, recoloring a group and hiding a part change the
  stage at once, autosave, survive a reload, and each undo as one step.
  *E2E customize-editor; Unit `display-history.test.ts`*
- AC4.3 A hidden part is not drawn in Customize, Preview or the MP4, and is
  still heard. *E2E glow-visualizer*
- AC4.4 Inserting each effect type with `E` puts a clip at the playhead that
  draws on the stage and in the MP4; hiding its type removes it from the
  picture and keeps the clip. *E2E effect-clips*
- AC4.5 On the Tchaikovsky 6 fixture the motif engine finds the Allegro theme
  (bar 19 and the development fugato) and the second theme (bars 89 and 305),
  and the bassoon's opening cell finds the Allegro theme. *Unit
  `tests/unit/motifs/tchaikovsky.test.ts`; E2E motifs*
- AC4.6 Applying a palette sets the groups' colors in order as one undo step.
  *E2E palettes*
- AC4.7 64 parts play at 60 fps on a recent laptop with a GPU.
- AC4.8 Writing a transform label, styling it and dragging its handle moves
  it on the stage; it shows only while its transform does. *E2E
  transform-label; Unit `tests/unit/visualizer/transform-labels.test.ts`*
- AC4.9 Rewording the caption and switching off the bar number and the notes
  in Text on screen changes the Customize stage, and Preview shows and can
  change the same setting. *E2E stage-text*
- AC4.10 When two-line labels don't fit a side column (24 labels on a 720 px
  stage), the column switches to one-line compact labels with no overlaps; a
  long name is cut with an ellipsis at `min(150 px, 22 %` of the stage
  width`)`; Arabic names keep their letters joined. *Unit
  `tests/unit/visualizer/labels.test.ts`*

### R5. Generate the visual (Preview)

Preview plays the stage full size with the uploaded or generated audio, with
collapsible score and stage panels, and links back to **Edit display** and,
when there is a recording, **Edit sync**. It has quick switches for labels,
reduced motion, the effect types the project uses, and Text on screen, and a
dynamics legend beside the stage.

- AC5.1 Preview and the MP4 draw the same frame for the same time: one
  evaluator and renderer serve Customize, Preview and export. *E2E
  glow-visualizer, export-mp4*
- AC5.2 Seeking and continuous playback give identical stage values (the
  scene is evaluated on a fixed 60 Hz grid, ADR 0028). *Unit
  `tests/unit/visualizer/glow.test.ts`*

### R6. Export

The Export page saves a `.ovproj` project file, or renders an MP4 in the
browser: WebCodecs H.264 video and AAC audio, muxed by `mp4-muxer`
(ADR 0010), at 720p, 1080p or 4K and 30 or 60 fps, with the recording or the
generated audio. The video has the paper stage and the text set in Text on
screen. Exports show progress, can be cancelled and retried, upload to
S3 and appear in an export history.

- AC6.1 Exporting a short score-only piece produces a playable MP4 with an
  audio track, listed in the history with a working download link.
  *E2E export-mp4*
- AC6.2 A running export can be cancelled from its card, and a failed one
  retried.
- AC6.3 In a browser without an AAC encoder (Firefox), the export is video
  only and the page says so.

### R7. Playback

One transport clock serves every screen: play/pause, seek, skip, mute,
speed (recording only), the current bar highlighted in the score, and
shortcuts (`Space`, `←`/`→` 5 s, `Shift` 30 s, `M`, `Home`). Clicking a bar or
note starts playback there. A recording plays from its decoded PCM, so the
playhead is exact after a seek (ADR 0025). Without a recording, a Web Audio
synthesizer plays the info map.

- AC7.1 Clicking bar N in the score starts playback at bar N's synced time.
  *E2E score-navigation*
- AC7.2 The score can be browsed while playback continues elsewhere, and
  returns to following on request. *E2E score-navigation*

### R8. Saving and persistence

Projects live on the server per account (Postgres rows for metadata, sync,
display and motifs; S3 for files) and autosave. A `.ovproj` is a zip of
`project.json` (score, audio reference, markers, display settings including
transform labels and text on screen, effect clips; `PROJECT_FILE_VERSION` 4;
the newer fields are optional, and an older reader drops them) with the original score and audio
(ADR 0012). Opening one creates a new project and parses the score again.
Older file versions are migrated; a newer one is refused with "made in a
newer version".

- AC8.1 Save a project with markers, colors and effect clips to `.ovproj`,
  open it as a new project, and the sync, display and clips are the same.
  *E2E open-project; Unit `tests/unit/export/project-file.test.ts`*
- AC8.2 Invalid JSON, a damaged `project.json` shape, or a file from a newer
  app version is rejected with a message that says which. *Unit
  `project-file.test.ts`*

## 4. Data contracts (`src/shared`)

| Contract | File | Notes |
|---|---|---|
| Info map | `info-map.ts` | Parts, notes, bars, tempo map, `timing.expression` for hairpins |
| Sync state | `sync.ts` | `auto[]` per-bar results with confidence, `manual` and `applied` markers, the monotonic merge, strict validation |
| Display settings | `project-file.ts`, `display.ts` | Positions, colors, visibility, groups, transforms (with optional `label`), layers, effect clips, hidden effects, `stageText`; one strict `parseDisplay` used by the server and the file loader (a bad `stageText` is dropped, not fatal) |
| Effect clips | `effect-clips.ts` | A tagged union over the five effect types |
| Motif map | `motifs/types.ts` | Motifs, occurrences (part, notes, span, transposition, similarity), status suggested / accepted / rejected |
| Project file | `project-file.ts` | Version 4 with migrations from 1 |
| API DTOs | `api.ts` | Request and response types for every route |

All times in clips, transforms and motifs are **score time** (or bar + beat),
mapped to recording time through the sync, so re-aligning never moves them off
the music.

## 5. System architecture

One Next.js 16 application with two halves: the pages, and an HTTP API (Hono)
mounted at `/api` in the same process (ADR 0007). Postgres stores accounts and
project data; S3 stores files. Work that needs the decoded audio or the
renderer (alignment, motif search, MP4 export) runs in the browser; score
parsing runs on the server.

```
Browser (Next.js pages, React 19)                 Server (same Next.js process)
┌───────────────────────────────────────┐         ┌──────────────────────────────────┐
│ Screens ── zustand stores ── ApiClient│──HTTP──▶│ /api/* → Hono app (src/server)   │
│   Sync workspace, Customize dock      │         │   Better Auth   /api/auth/*      │
│ Score panel: OSMD (engraved MusicXML) │         │   routes → services → db/storage │
│ Stage: Orchestra Glow (WebGL 2), ink  │         │   parse-score job (shared parser)│
│   on paper + effects overlay (2D)     │         │   migrations on boot             │
│ Audio: decoded recording + Web Audio  │         └──────────┬───────────────┬───────┘
│   synth for score playback            │                    │ pg            │ AWS SDK
│ Workers: runSync (aligners, anchors), │                    ▼               ▼
│   motif engine                        │                 Postgres           S3
│ MP4 export: WebCodecs + mp4-muxer     │                    ▲               ▲
│ .ovproj pack/unpack (zip)             │──presigned PUT/GET─┼───────────────┘
└───────────────────────────────────────┘                    │
                                     production: AWS App Runner + Aurora PostgreSQL
```

### 5.1 Components

| Component | Where | Responsibility |
|---|---|---|
| Screens and UI | `src/app`, `src/components` | Routes in `(auth)`, `(app)`, `(workflow)`; Radix primitives, sonner, Lucide, Tailwind v4 tokens for one light theme (ADR 0048: paper surfaces, ink text, hue reserved for the music, confidence, errors and the blue `--mark`); Inter for the interface, Lora for the music's names, Bravura Text for dynamics |
| Walkthrough | `src/components/tour` | The spotlight overlay and its Sync and Customize steps (ADR 0054) |
| Client state | `src/lib/store` | zustand stores: project (info map, display with undo history, sync, autosave), playback clock, editor, preferences, session |
| API client | `src/lib/api` | Typed `ApiClient` with one HTTP implementation; long work is a job the UI polls |
| Shared contracts | `src/shared` | §4; the only code both halves import |
| Parser | `src/shared/score` | MusicXML → info map with `fast-xml-parser` and `fflate` |
| Aligners | `src/lib/align` | `runSync`, Smooth and the chroma DTW fallback (Redline code unreachable), anchors, range splicing |
| Motif engine | `src/shared/motifs`, `src/lib/motifs` | Discovery and similarity search, in a worker |
| Renderer | `src/lib/visualizer/glow`, `src/lib/visualizer` | Scene evaluator on a fixed grid, `compose` per frame (layout, colors, transforms), WebGL 2 passes ending in the ink-on-paper finish; seating and `STAGE_SAFE`, label placement, transform labels |
| Effects | `src/lib/effects`, `src/lib/visualizer/effect-*.ts` | Registry, search, pure per-frame models, a 2D overlay and a WebGL shade pass |
| Audio | `src/lib/audio` | Decoded recording playback, peak pyramid for the waveform, synthesizer (live and offline) |
| Export | `src/lib/export` | Frame loop, encoders, muxer, upload |
| HTTP API | `src/server` | Routes (validation) → services (logic) → db/storage; every query filtered by the signed-in user |

### 5.2 Interfaces that let parts change independently

- **`runSync(request) → SyncResult`** (ADR 0019): the UI never knows which
  aligner ran. A new method registers behind it (`src/lib/align/methods.ts`
  already names a "rigid" style for one); Redline was taken out of the UI
  (ADR 0052) without touching any screen that reads sync results.
- **Info map**: the parser's only output and every consumer's only input.
- **`GlowRenderer`** and the scene evaluator: the stage, Preview and export
  share one renderer; the Canvas 2D renderer was replaced by WebGL without
  touching the screens (ADR 0028).
- **Effect registry** (ADR 0037): an effect is a registry entry, a clip type
  in the shared union, a pure model and a draw function. The timeline, library,
  quick insert, legend and export pick it up from the registry.
- **`parseDisplay` / `parseEffectClips`**: one strict reader for the server,
  the file loader and the client, with clamping and versioned migrations.
- **`ApiClient`**: screens depend on the interface; tests stub it.

### 5.3 Key data flows

1. **Import.** `POST /api/uploads` → presigned PUT to S3 →
   `POST /api/projects/:id/score` → parse job → `info-map-<job>.json` in S3;
   the browser polls `GET /api/jobs/:id`.
2. **Sync.** The browser decodes the MP3, runs `runSync` in the worker and
   saves the result with `PUT /api/projects/:id/sync`. Every screen reads
   timing as the merge of the aligner's result and the applied markers.
3. **Customize, Preview.** Display edits autosave with
   `PUT /api/projects/:id/display`, motifs with `PUT …/motifs`. Each frame the
   renderer evaluates the scene at score time (recording time through the
   sync), composes it with the display settings and draws.
4. **Export.** The browser renders and encodes frame by frame, uploads to S3,
   and registers the export with `POST /api/projects/:id/exports`.

The full route list is in `docs/backend/API.md`.

## 6. Non-functional requirements

- **Browsers.** Chrome and Edge are the supported targets. The stage needs
  WebGL 2 with `EXT_color_buffer_float`; MP4 export needs WebCodecs.
- **Performance.** 64 parts at 60 fps on a recent laptop with a GPU.
  Alignment of an 18-minute movement runs in the worker without blocking the
  page.
- **Security.** HttpOnly session cookies; per-user filtering on every query;
  signed upload sizes; three parse jobs per account; security headers on every
  response; a same-origin check on redirects (ADR 0046).
- **Determinism.** The same project, time and settings draw the same frame in
  Customize, Preview and the MP4.

## 7. Deployment

`Dockerfile` builds a standalone Next.js image. A push to `main` runs
`.github/workflows/deploy.yml`, which first calls the CI workflow (lint,
typecheck, unit, API, build, e2e) and deploys only if it passes (ADR 0045):
the image goes to ECR and AWS App Runner (1 vCPU / 2 GB), with Aurora
PostgreSQL and S3 behind it. The workflow fails if App Runner rolls back.
Pull requests also build the image. Resources: `infra/README.md`.

## 8. Testing

| Suite | Command | Covers |
|---|---|---|
| Unit and component | `npm test` | 91 files, 894 tests (2026-12-12): parser, info map, sync merge, aligners, motifs, effects, renderer math, stores, project file |
| API | `npm run test:api` | Auth, projects, profile, programs, parse failures, sample project, against Docker Postgres and S3Mock |
| End to end | `npm run test:e2e` | 17 Playwright specs over the whole workflow in Chromium |
| Alignment evaluation | `npx tsx scripts/eval-align.ts`, `scripts/eval-real.ts` | Accuracy on synthetic and real recordings |

## 9. How alignment accuracy is measured

There is no hand-labeled truth yet. A bar counts as "truth" where two
independent methods agree within 150 ms (ADR 0024):

- Tchaikovsky 6/I: the Python reference pipeline from Score Sync Lab, and
  Sync Toolbox's MrMsDTW with DLNCO onset features (290 consensus bars of 354).
- *Romeo and Juliet* (live, held out): MrMsDTW and our Redline port (426 bars).
  Redline is no longer offered in the app (ADR 0052) but still serves as a
  reference method here.
- Repeat and cut tests: the Hallé recording edited with ffmpeg, the truth
  shifted by the edit.

## 10. Open questions and known limitations

- The primary audience (new listeners or musicians) is not confirmed; the
  user study that would settle it has not been run.
- ADR 0028 (recording RMS driving the backdrop and swells) awaits team
  sign-off against principle 1.
- Confidence is a heuristic, not calibrated against hand-labeled bars.
- Changing what a channel follows is declarative only inside color groups
  (none, pitch, instrument, dynamic); other mappings are code.
- On the smallest stages (64 labels on a stage about 262 px tall) even
  compact labels can't all fit, and side label columns can sit over glows
  near the stage edges (ADR 0047).
- The stage and the video have no pp → fff legend (ADR 0049); each label's
  dynamic marking is the only on-stage explanation of depth of color. Whether
  a small ladder should come back to the video is open.
- Every MP4 has the paper background; there is no dark ("night") stage
  (ADR 0048). A near-white part color is faint on paper, and dense loud
  tuttis of different sections darken toward a neutral color.
- The Paper and ink restyle is unfinished in a few places: Settings and some
  Customize Editor views (the Part view, effect clip views) keep older styling,
  and some of their text still says "brightness" about the dynamic.
- The walkthrough replaced the marker guide's depth (choosing a clear note,
  how far a marker reaches) with short boxes; that guidance is no longer in
  the app.
- Preview at 64 parts with 4× CPU throttle runs about 10 fps; the WebGL stage
  is slow without a GPU (CI exports a short piece for that reason).
- Safari and Firefox are not exercised.
- No password reset (needs an email provider), no email verification, no
  per-user storage quota, no rate limit outside `/api/auth/*`, and the sign-in
  rate limiter trusts `x-forwarded-for` behind App Runner.
- The sample project's recording is a commercial release and must be switched
  off (`SAMPLE_PROJECT=off`) before any public launch.
