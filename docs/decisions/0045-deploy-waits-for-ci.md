# 0045. A deploy waits for the tests

Date: 2026-12-11
Status: proposed (accepted when the cleanup PR merges)

## Context
`deploy.yml` and `ci.yml` both ran on every push to `main` and on every pull
request, independently. The deploy job needed only `deploy.yml`'s own
"typecheck and build" job, so the image went out whether or not the tests
passed: on 2026-11-16 commit 15a4cd5 failed `npm test` in CI and was deployed
by the other workflow at the same time. Pull requests built the app twice
(once in each workflow). `id-token: write`, which lets a job ask AWS for the
deploy role, was granted to the whole workflow, including the build job on
pull requests.

## Decision
`ci.yml` is the one set of checks (lint, typecheck, unit, API, build and
e2e). It runs on pull requests and is callable (`workflow_call`).
`deploy.yml` runs only on pushes to `main` and manual runs: it calls `ci.yml`
and deploys when that passes. Only the deploy job holds `id-token: write`.

## Consequences
- A red commit on `main` is not deployed. A deploy starts about as much later
  as the e2e job takes: about 20 minutes on GitHub's runners since the effects
  stack (PR #14), 12 of them in `workflow-recording.spec.ts`. Making that
  spec faster is the way to shorten the wait.
- Docs-only pushes to `main` (`docs/**`, `infra/**`, `*.md`) run neither
  workflow; they were already excluded from deploys.
- Pull requests run one workflow instead of two. A newer push to a pull
  request cancels the run in progress.
- The service containers and environment are written once and shared by the
  API and e2e jobs (YAML anchors). S3Mock is pinned by digest in CI and in
  `docker-compose.yml`; update both together.
- These workflow changes can only be proven by running them on GitHub: the
  pull request that introduces them exercises `ci.yml`; the first push to
  `main` after the merge exercises the call from `deploy.yml`.
- Not done here, needs a repository admin: protect `main` (require the CI
  checks), restrict the `production` environment to `main`, and turn on
  secret scanning and Dependabot alerts. `scripts/deploy-init.sh` now writes
  a role trust limited to the `production` environment, which is what
  `infra/README.md` says the live role has.
