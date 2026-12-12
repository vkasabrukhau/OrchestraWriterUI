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
