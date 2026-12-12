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

Pull requests also build the production image (the `image` job), because
the deploy job is otherwise the first place the Dockerfile runs. `next build`
type-checks the app and not the tests (`tsconfig.build.json`, set by
`typescript.tsconfigPath`); tests are type-checked by `npm run typecheck` in
the same workflow.

## Consequences
- A red commit on `main` is not deployed. A deploy starts about 12
  minutes later than before: the lint and unit job (about 3 minutes), then
  the e2e job (about 9 since PR #18 shortened the MP4 export in CI; it took
  17 to 27 minutes on GitHub's runners before that).
- The image build cannot be broken by a test file any more. It was: two tests
  under `src/` imported a helper from `tests/` that the Dockerfile did not
  copy, the build type-checked them, and the three deploys after PR #14
  failed. The Dockerfile still copies two test files it
  no longer needs; they are left in place so this change merges cleanly with
  the fix in PR #19, and can be deleted afterwards.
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
