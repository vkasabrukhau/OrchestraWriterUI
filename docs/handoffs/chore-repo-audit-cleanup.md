# Handoff log — chore/repo-audit-cleanup

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-12 — Repository audit: unused code, CI and deploy, API security

**Done**
- Unused code: the in-memory mock API (`src/lib/api/mock.ts`, `src/lib/mock`
  demo data), the transcription pipeline (`src/server/pipeline`, the
  `/api/files`, `/api/transcriptions` and `/api/sheets` routes and services,
  `Dockerfile.worker`, the Step Functions definition, the instruments seed),
  `GET /api/status`, and about 35 unused exports and orphan files across
  `src/`. Dependencies dropped: `@aws-sdk/client-sfn`, `midi-file`, `clsx`.
- Tests: removed cases that repeated another test or tested Radix instead of
  our code (`src/components/ui`, markers, display history, aligner, two e2e
  specs) and the duplicate `.mxl` demo fixture.
- CI and infrastructure: `deploy.yml` calls `ci.yml` and deploys only when it
  passes; `id-token: write` on the deploy job only; shared service
  definitions, time limits, S3Mock pinned by digest, `.nvmrc`,
  `.dockerignore`, compose ports on `127.0.0.1`, migrations table created
  under the lock, `/api/health/db` answers 503 after a failed migration,
  `scripts/deploy-init.sh` limits the deploy role to the `production`
  environment.
- Security: `bytes` and `projectId` required on `POST /api/uploads` and the
  size signed into the PUT; exports checked at registration; `.mxl` inflation
  capped at 50 MB; three parse jobs in flight per account (429);
  `SAMPLE_PROJECT=off` also removes the `sample-files` route and the Import
  card; `safeNext` closed against `/<tab>/host`; security response headers;
  `fast-xml-parser` 5.12.1, `hono` 4.13.24.
- Merged `main` (PR #14, the effects stack) and repeated the unused-code pass
  on it. `docs/STATE.md` updated in this PR.

**Decisions**
- 0043 remove the transcription pipeline (proposed).
- 0044 remove the mock API (proposed).
- 0045 a deploy waits for the tests (proposed).
- 0046 upload sizes are signed, parse jobs are capped per account (proposed).

**Open questions / blockers**
- `.env.example` was not read or edited (the project settings deny `.env*`
  to the agent). It may still list `PIPELINE_ENABLED`, `PIPELINE_MODE`,
  `STATE_MACHINE_ARN` and `NEXT_PUBLIC_API_MOCK`; remove them by hand.
- PR #5 (audio-to-score transcription) edits files ADR 0043 deletes. Rebase
  it onto the removal or close it.
- The pipeline's database tables and AWS resources still exist. Dropping
  them is destructive and manual (SQL in ADR 0043, list in
  `infra/README.md`); `dev:aws` shares the production database.
- GitHub settings need a repository admin: protect `main`, restrict the
  `production` environment to `main`, turn on secret scanning and Dependabot
  alerts.
- Security follow-ups not done here (ADR 0046, STATE question 14): parse on
  a worker thread, rate limit outside `/api/auth/*`, storage quota, email
  verification, the Next.js upgrade to 16.5.1, a script
  Content-Security-Policy.
- Left on purpose: the sample project, the Redline experiment and the Hallé
  recording (licence decision, STATE question 10); five test-only helpers in
  the effects stack (STATE question 16).
- `npm run build` stopped twice on its first attempt with the Next.js 16.4.3
  advisory notice (exit 1) and passed on retry.
- One `npm test` run early in the session ended with "Errors 1 error" beside
  all tests passing. It did not happen again in later runs and its cause was
  not found.

**Next steps**
1. Review the PR one commit at a time; each can be reverted on its own.
2. Watch the PR's CI run: it is the first real run of the rewritten
   `ci.yml` (reusable workflow, YAML anchors, digest-pinned S3Mock).
3. After the merge, watch the first push to `main`: it is the first run of
   `deploy.yml` calling `ci.yml`.
4. Run `scripts/smoke-test.sh` against the deployed site: real S3 is the
   only place the signed upload size is enforced.
5. Remove the stale lines from `.env.example`.
6. Decide PR #5, then drop the pipeline tables and AWS resources.
7. Apply the GitHub settings above.

**Verified by** (on the merged tree, local docker compose stack)
- `npm run lint`: clean.
- `npm run typecheck`: clean.
- `npm test`: 824 tests in 89 files pass.
- `npm run test:api`: 63 pass.
- `npm run build`: passes (on the second attempt, see above).
- `npm run test:e2e` in CI mode against `next start`: 22 pass in 5.6 minutes.
- The production Docker image was built and run against the local stack
  before `main` was merged in (`/api/health` and `/api/health/db` 200,
  `/sign-in` loads). Not rebuilt after the merge.
- Not verifiable locally: the workflow files (GitHub only), the signed
  Content-Length (S3Mock ignores signatures), the role trust in
  `scripts/deploy-init.sh` (AWS only).

---

## 2026-12-12 — After the PR opened: CI result, time limits, other PRs

**Done**
- PR #16 is open. Its first CI run passed: lint, typecheck and unit tests in
  1m53s, API tests in 1m50s, build and e2e in 19m18s (22 e2e tests, none
  retried). This is the first real run of the rewritten `ci.yml`.
- The e2e suite takes 17 minutes on GitHub's runners (5.6 locally), 12 of
  them in `workflow-recording.spec.ts`. The limits set earlier were sized for
  a 7-minute suite, so they are raised: Playwright `globalTimeout` 25 → 40
  minutes, the e2e job 30 → 45 minutes.

**Decisions**
- ADR 0045 now says a deploy waits about 20 minutes for CI, not 7.

**Open questions / blockers**
- PR #5 was closed without merging on 2026-12-12, after the entry above was
  written. That entry's notes about deciding PR #5 no longer apply.
- PR #17 (Next.js 16.5.1) is open against `main`. It edits `package.json`,
  `package-lock.json` and the same known-breakage line in `docs/STATE.md` as
  this branch. Whichever merges second needs `main` merged in first.
- Is a 20-minute wait before each deploy acceptable? If not, speed up
  `workflow-recording.spec.ts`, or let the deploy wait only for the lint,
  unit and API jobs.

**Next steps**
1. Same as the entry above, without the PR #5 step.
2. Merge PR #16 and PR #17 one after the other, updating the second from
   `main`.

**Verified by**
- GitHub Actions run 48934634192 on PR #16: all three jobs pass.
- After raising the limits: `npx eslint playwright.config.ts`,
  `npx tsc --noEmit`, and the workflow file parses (e2e job timeout 45,
  services shared with the API job). The PR's next CI run covers the rest.

---

## 2026-12-12 — `main` moved again: merge, and the image build

**Done**
- Merged `main` a second time: PR #17 (Next.js 16.5.1) and PR #18 (a short
  MP4 export in CI). One conflict, in `docs/STATE.md`.
- The production image did not build on `main` or on this branch after
  PR #14: `next build` type-checked two tests under `src/` that import a
  helper from `tests/`, which the Dockerfile does not copy. The three deploys
  after PR #14 failed for this reason. Earlier in this session the image was
  built before `main` was merged in and not after, so this was missed.
- `tsconfig.build.json` (set by `typescript.tsconfigPath` in
  `next.config.ts`): `next build` type-checks the app without the tests.
  The image builds on this branch without PR #19's extra `COPY`.
- `ci.yml`: a new `image` job builds the Docker image on pull requests.
- The numbers in the entry above are out of date: since PR #18 the e2e job
  takes about 9 minutes on GitHub, so a deploy waits about 12 minutes for
  CI, not 20. The limits stay at 40 and 45 minutes.

**Decisions**
- ADR 0045 extended: pull requests build the image; the build does not
  type-check tests.

**Open questions / blockers**
- PR #19 (one `COPY` line in the Dockerfile) fixes the same failed deploys.
  It merges cleanly with this branch in either order. Merging either one
  to `main` makes deploys work again, and that first deploy carries
  everything since PR #12 to production: the effects stack, Next.js 16.5.1,
  and, if this branch is the one merged, this audit too.
- `next dev` on 16.5.1 appends a block to `AGENTS.md` (PR #17 describes it).
  It is not committed here; `experimental.agentUpgrade: false` in
  `next.config.ts` would stop it. Team's choice.

**Next steps**
1. Decide the order of PR #19 and PR #16. Merging PR #19 first keeps the
   first production deploy of the effects stack separate from this audit.
2. When both are in, delete the two `COPY tests/...` lines and their
   comments from the Dockerfile: the build no longer needs them.
3. The steps of the first entry, without PR #5 and without the Next.js
   upgrade.

**Verified by** (after the second merge)
- `npm ci` from the merged lockfile, `npm run lint`, `npm run typecheck`:
  clean. `npm test`: 824 pass. `npm run test:api`: 64 pass.
- `npm run build` with `tsconfig.build.json`: passes on the first attempt;
  neither tsconfig file is rewritten by `next build` or `next dev`.
- `docker build .`: passes. The image started against the local stack:
  `/api/health` 200, `/api/health/db` ok, `/sign-in` 200 with the security
  headers, Next.js 16.5.1.
- A trial merge with PR #19's branch: no conflicts.
- E2E on the merged tree: see the PR's checks.

---

## 2026-12-12 — PR #19 merged; the Dockerfile copies no test files

**Done**
- PR #19 was merged to `main` at the owner's request (merge commit
  `ae5e6af`), which starts the first deploy since PR #12.
- Merged `main` into this branch (no conflicts), then removed both
  `COPY tests/...` lines and their comments from the Dockerfile: with
  `tsconfig.build.json` the build does not type-check tests. This was next
  step 2 of the entry above.

**Decisions**
- None new. ADR 0045 says the Dockerfile copies nothing from `tests/`.

**Open questions / blockers**
- The result of the deploy that PR #19 started is in the PR #16 description,
  not here.

**Next steps**
1. The steps of the first entry, without PR #5, the Next.js upgrade and the
   Dockerfile lines.

**Verified by**
- `docker build .` with no test files in the image build: passes.
- The PR's checks cover the rest (the `image` job builds the same
  Dockerfile).
