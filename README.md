# Orchestra Visualizer

**Team:** Megala Sivasankar · Lucas Sasaya · Valiantsin (Val) Kasabrukhau ·
Xuerui (Sherry) He · Zehavi Rodriguez · Stella Wang · Sulaiman Khydyr uulu

A web app that shows which parts of an orchestra are playing, and how loud the
score says they are, while a recording plays. You upload a MusicXML score and,
if you have one, an MP3 of a performance. The app lines the score up with the
recording, lights up each part on a labeled orchestra seating plan, and lets
you export the result as a project file or an MP4 with audio.

The rule behind the display: **the light shows the written dynamic in the
score, not the loudness of the recording.** The stage is paper and each part is
a pool of ink: the depth of its color is the dynamic (pp to fff) and its hue is
the section (strings, woodwinds, brass, percussion). We built
it for listeners who don't read scores, so they can follow a symphony, and for
musicians who need to learn quickly who plays what before a rehearsal.

The workflow is **Import → Sync → Customize → Preview → Export**. Sync only
appears when you upload a recording; without one, the app plays audio it
synthesizes from the score. On Sync, an automatic aligner times every bar
against the recording and rates its confidence; you correct it by placing
markers on notes in the engraved score or the piano roll, and each recompute
uses your markers as fixed anchors.

- [SPEC.md](SPEC.md): specification, acceptance criteria and system architecture
- [FINAL.md](FINAL.md): final report (status of every feature, future work)
- [MS2-PROGRESS.md](MS2-PROGRESS.md): Milestone 2 report
- [MS1-PROGRESS.md](MS1-PROGRESS.md): Milestone 1 report

## Set up

Requirements: **Node.js 24** (the version CI uses), npm, and Docker (for
Postgres and a local S3).

```bash
git clone https://github.com/vkasabrukhau/OrchestraWriterUI.git
cd OrchestraWriterUI
npm ci                            # installs exactly the locked versions
npx playwright install chromium   # only needed for the end-to-end tests
```

Use `npm ci` (or `npm install` after every pull) so `node_modules` matches
`package-lock.json`: one unit test holds the MusicXML parser to a time budget
that only `fast-xml-parser` 5.12.1 or later meets.

You don't need a `.env` file to run locally, because every setting has a local
default. `.env.example` lists the variables used in production.

### External services and assets

| Dependency | Needed for | Locally | In production |
|---|---|---|---|
| PostgreSQL 17 | accounts, projects, sync, display, jobs, exports | `docker compose` on port 5433 | Aurora PostgreSQL (`DB_*`, IAM auth through `@aws-sdk/rds-signer`) |
| S3-compatible storage | scores, recordings, info maps, exports (presigned URLs) | S3Mock on port 9090 | AWS S3 (`S3_AUDIO_BUCKET`, `AWS_REGION`) |
| Better Auth | sessions | `BETTER_AUTH_SECRET` has a dev default | set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` |
| Google OAuth | optional "Sign in with Google" | off | on when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set |
| jsDelivr CDN | the Bravura Text music font for dynamics (falls back to Lora italic offline) | internet | internet |
| Browser APIs | the stage needs WebGL 2 with `EXT_color_buffer_float`; MP4 export needs WebCodecs | Chrome or Edge | — |
| AWS App Runner, ECR, GitHub OIDC role | deploys from `main` | — | see `infra/README.md` |
| `ffmpeg` | only `scripts/eval-real.ts` (alignment evaluation) | optional | — |

There are no machine-learning models or downloaded datasets: the aligners and
the motif engine are deterministic signal processing and pattern matching in
TypeScript. Test data is in `fixtures/`: a demo score and a synthetic
recording, parser quirk scores, the motif evaluation table, and the sample
project (a Tchaikovsky 6 score and a commercial Hallé recording, for team
testing only; see below).

## Run

```bash
docker compose up -d      # Postgres 17 on localhost:5433, S3Mock on localhost:9090
npm run dev               # http://localhost:3000 (database migrations run on boot)
```

1. Sign up with any email and a password of 8 or more characters.
2. Your library starts with **Sample · Tchaikovsky 6 (Hallé)**: the first
   movement's score, the Hallé recording and a finished sync (no markers). It
   opens on Sync, where a new user gets the spotlight walkthrough (ADR 0054). It
   is the shared baseline for manual testing, created once per user the first time the library loads (deleting it does not bring
   it back), from `fixtures/sample/`. `SAMPLE_PROJECT=off` switches all of it
   off: no sample project in new libraries, no card on Import, and the
   `sample-files` route answers 404.
3. For a project of your own, click **New project** and drop
   `fixtures/scores/orchestra-demo.musicxml`. To try the Sync step, also drop
   `fixtures/audio/orchestra-demo.mp3`. To start a fresh project from the
   sample files instead, use **Use sample files** on the Import page.
4. On **Sync**, the first alignment starts by itself (ADR 0052). Click a bar or note
   in the score, or drag a handle in the piano roll, to place a marker; then
   **Recompute** to re-run alignment with it.
5. On **Customize**, a first visit opens Arrangement; confirm a seating, then
   drag glows, recolor parts and sections, hide parts, and
   undo/redo (`⌘Z` / `⇧⌘Z`).
6. Watch it in **Preview**, then export a `.ovproj` project file or an MP4
   from **Export**.

> **Temporary, remove before an official launch.** The sample project and the
> "Use sample files" option exist only for team testing. The recording is a
> commercial Hallé release and the score's license is unclear, so neither may
> ship. To remove: the `fixtures/sample/` folder (and its `COPY` line in the `Dockerfile`),
> `src/server/services/sample-project.ts`, the `ensureSampleProject` call and the
> `/:id/sample-files` route in `src/server/routes/projects.ts`, `api.addSampleFiles`
> (`src/lib/api/types.ts`, `http.ts`), the "Use the sample files" card in
> `src/components/import/ImportPage.tsx`, `env.sampleProject`, `SAMPLE_PROJECT` and
> `sampleEnabled` (`/api/config`, `src/lib/auth/session.ts`),
> `tests/api/sample-project.test.ts`, and add a migration that drops
> `app.sample_projects`.

The stage uses WebGL 2 and MP4 export uses WebCodecs, so use Chrome or Edge on
a machine with a GPU (without one, the stage is slow). Firefox exports video
without audio, and we haven't tested Safari yet.

To develop against the team's shared AWS database and bucket instead of
Docker, run `npm run aws:env` once (needs your own AWS credentials) and then
`npm run dev:aws`. See `infra/README.md`.

| Route | Screen |
|---|---|
| `/sign-in`, `/sign-up` | accounts (email and password; Google when configured) |
| `/library`, `/programs`, `/profile`, `/settings` | the user's home |
| `/projects/<id>/import` → `sync` → `customize` → `preview` → `export` | the workflow; Sync only with a recording |

Keyboard shortcuts on any playback screen: `Space` play/pause, `←`/`→` skip
5 s (`Shift` for 30 s), `M` mute, `Home` jump to the start. Customize also has
menu shortcuts (see **Help** in its menu bar).

## Test

```bash
npm run lint
npm run typecheck     # next typegen + tsc --noEmit
npm test              # unit and component tests (Vitest; 894 tests in 91 files)
npm run test:api      # API integration tests; needs `docker compose up -d`
npm run test:e2e      # Playwright end-to-end tests in Chromium; starts the dev server
npm run build         # production build
```

On every pull request, and before every deploy, CI
(`.github/workflows/ci.yml`) runs lint, typecheck, and the unit, API and
end-to-end tests on Node 24 (`.nvmrc`). Pull requests also build the Docker
image, so a Dockerfile that no longer builds is caught before the merge. On older Node versions the
jsdom component tests that read fixtures from disk fail to load.

Alignment accuracy has its own scripts, run with `npx tsx`:
`scripts/eval-align.ts` checks the aligner on the synthetic demo recording, and
`scripts/eval-real.ts` runs an aligner on a real score and recording and
compares it with a reference table (needs `ffmpeg`).

## Project layout

- `src/app/`: Next.js routes, split into the `(auth)`, `(app)` and
  `(workflow)` groups, plus `api/[[...route]]`, where the server is mounted.
- `src/server/`: the HTTP API (Hono, Better Auth, Postgres, S3). See
  `docs/backend/README.md` and `docs/backend/API.md`.
- `src/shared/`: code and types shared by server and browser, including the
  MusicXML parser, the information map, the project file, sync and API types.
- `src/lib/`: browser logic, including the API client, stores, the alignment
  worker (`align/`), audio engines, MP4 export and the visualizer.
- `src/components/`: UI components, with one folder per screen (`sync/`,
  `customize/`, `editor/`, …) and the shared primitives in `ui/`.
- `tests/`: unit, API and end-to-end tests.
- `fixtures/`: the demo score and recording, parser quirk fixtures
  (`npm run fixtures` regenerates the generated ones), and `sample/` (the
  library's sample project).
- `docs/`: the spec, design decisions (`decisions/`, ADRs 0001–0055), plans,
  research, backend docs and handoff notes (`handoffs/`, one per branch).
- `infra/`, `scripts/`: AWS resources and deploy scripts.

## Deploying

When code is pushed to `main`, `.github/workflows/deploy.yml` runs the CI
workflow and, only when it passes, builds the Docker image and deploys it to
AWS App Runner (Aurora Postgres and S3 behind it). The workflow fails if App
Runner rolls the deploy back. The one-time setup is `scripts/deploy-init.sh`;
the resources are listed in `infra/README.md`.
