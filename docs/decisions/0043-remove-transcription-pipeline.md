# 0043. Remove the transcription pipeline and the status endpoint

Date: 2026-12-11
Status: proposed (accepted when the cleanup PR merges)

Numbers 0028 to 0042 are taken by the effects stack (PR #14), so this is 0043.

## Context
The backend repo this server came from was a transcription tool: upload a
recording, run it through Step Functions and six Lambdas, get MusicXML parts.
The integration (ADR 0007) kept that pipeline behind `PIPELINE_ENABLED=1` and
STATE.md carried it as open question 6: keep, surface, or remove?

By December 2026 it had no UI, ran a placeholder model, had run twice (both
tests), was no longer deployed by CI, and its worker image could not build
(`Dockerfile.worker` copied a `server/` folder that no longer exists). It
still cost something in the app: an `SFNClient` built in every process, two
dependencies, three route groups, a seed that ran on every boot, and an env
block. `GET /api/status` came from the same repo: the page that showed it is
gone, nothing calls it, and it gave any signed-in user the database host
prefix, the Postgres version, the bucket name and raw error text.

## Decision
Delete the pipeline from the code: `src/server/pipeline/`, the `/api/files`,
`/api/transcriptions` and `/api/sheets` routes and services,
`Dockerfile.worker`, `infra/transcription.asl.json`,
`scripts/pipeline-init.sh`, the `instruments` seed and the seed runner, the
`PIPELINE_ENABLED` / `PIPELINE_MODE` / `STATE_MACHINE_ARN` variables, and the
`@aws-sdk/client-sfn` and `midi-file` dependencies. Delete `GET /api/status`;
`/api/health` and `/api/health/db` remain.

Do not drop the pipeline's tables in this change. Applied SQL files stay as
they are (`app.job_status` and `app.audio_files`, which the visualizer uses,
are created there).

## Consequences
- About 1,100 lines, two dependencies and one image definition less. Boot no
  longer runs a seed.
- PR #5 (audio-to-score with MuScriptor) edits `src/server/pipeline/model.ts`,
  `env.ts`, `deploy-init.sh` and `deploy.yml`, so it will conflict. If
  transcription comes back it should not be on this shape anyway
  (`infra/README.md` in the history explains why: one GPU job per recording,
  not 30-second chunks on Lambda).
- The database keeps five unused tables, one type and one role, and AWS keeps
  the idle Lambdas, state machine, worker repository, roles and policies
  listed in `infra/README.md`. Removing them is manual and needs the account
  owner. The migration to run once the team agrees (it is destructive, and
  `dev:aws` shares the production database):

  ```sql
  DROP TABLE IF EXISTS app.transcription_jobs;
  DROP TABLE IF EXISTS app.sheets;
  DROP TABLE IF EXISTS app.orchestral_sets;
  DROP TABLE IF EXISTS app.audio_file_instruments;
  DROP TABLE IF EXISTS app.instruments;
  DROP TYPE  IF EXISTS app.instrument_family;
  REVOKE USAGE ON SCHEMA app FROM orchestra_worker;
  -- DROP ROLE orchestra_worker is cluster-wide: do it by hand.
  ```

  A build older than this change, run against a database where that migration
  has been applied, fails its seed on boot.
- `.env.example` may still list the three pipeline variables. Project settings
  deny reading `.env*` files, so it was not checked or edited here.
