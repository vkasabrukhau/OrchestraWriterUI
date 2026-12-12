# AWS resources

Everything is in `us-east-1`. Created by `scripts/deploy-init.sh` unless noted.

| Resource | Name | Purpose |
|----------|------|---------|
| Aurora PostgreSQL cluster | `orchestra-db-1` (pre-existing) | application tables; IAM auth, TLS required |
| S3 bucket | `orchestra-writer-s3` (pre-existing) | audio recordings; private, presigned URLs only, CORS for the site origin |
| ECR repository | `orchestra-writer` | container images built by GitHub Actions |
| App Runner service | `orchestra-writer` | runs the image on port 3000 (1 vCPU / 2 GB); auto-deploys when `:latest` changes |
| IAM OIDC provider | `token.actions.githubusercontent.com` | lets GitHub Actions assume a role with no stored keys |
| IAM role | `orchestra-writer-github-deploy` | assumed by the workflow: push to ECR, read App Runner status |
| IAM role | `orchestra-writer-apprunner-ecr` | lets App Runner pull from ECR (AWS managed policy) |
| IAM role | `orchestra-writer-apprunner-task` | the running server: `rds-db:connect`, bucket read/write, read SSM secrets |
| SSM parameters | `/orchestra-writer/BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | injected into the service as env vars |
| GitHub repo variable | `AWS_DEPLOY_ROLE_ARN` | read by `.github/workflows/deploy.yml`; must be set on **this** repo (see below) |

## This repo and AWS

The code moved from `SulaimanKhydyrDUKE/OrchestraWriter` to
`vkasabrukhau/OrchestraWriterUI`; the AWS resources above did not move and are
shared. Two things connect this repo to them:

**Local development against AWS.** `npm run aws:env` writes `.env.aws`
(gitignored) from AWS with your own `aws configure` credentials: the Aurora
endpoint, the bucket and, if you may read SSM, the Google sign-in pair. Then `npm run db:ping:aws` and `npm run dev:aws`. Plain
`npm run dev` still uses the docker compose stack. This repo is public: never
commit `.env.aws` or paste its values into a tracked file.

`dev:aws` migrates the shared database on boot like the deployed server does,
with the migrations of whatever branch is checked out: an unmerged branch's
migration lands in the shared database too.
Migrations here are additive (new tables, nullable columns), so the deployed
app keeps working; do not add a destructive one without coordinating.

**Deploys from GitHub Actions.** The `orchestra-writer-github-deploy` role
trusts `repo:vkasabrukhau/OrchestraWriterUI:environment:production` and
`...:ref:refs/heads/main`, each also in GitHub's id form
(`repo:vkasabrukhau@<ownerId>/OrchestraWriterUI@<repoId>:...`), and still the
old repo. The `environment:production` subject is the one that matters: the
deploy job runs in the `production` environment, and GitHub then sends the
environment instead of the branch. The repo variable that turns deploys on is
set (2026-11-12):

```bash
gh variable set AWS_DEPLOY_ROLE_ARN -R vkasabrukhau/OrchestraWriterUI \
  --body arn:aws:iam::ACCOUNT_ID:role/orchestra-writer-github-deploy
```

`scripts/deploy-init.sh` writes a trust limited to the `environment:production`
subjects (it used to write `repo:<repo>:*`, any workflow on any branch, which
re-running it would have put back). Re-running it now also drops the
`ref:refs/heads/main` and old-repo subjects; the deploy does not use them.
Pushing an image is a deploy (App Runner rolls out `:latest` by itself, with
the task role), so who may assume this role is who may deploy. The
`production` environment has no branch rule yet: set "Deployment branches" to
`main` in the repository settings, or a workflow on any branch can name the
environment and get the same subject.

The deploy workflow runs the CI workflow first and deploys only when it
passes (ADR 0045).

The App Runner health check must be HTTP `/api/health` (the API lives under
`/api`). The old app answered only `/health`; `scripts/deploy-init.sh` sets the
right path. The deploy workflow fails when App Runner rolls a deployment back,
so a failed health check shows up as a red run.

## Transcription pipeline: removed from the code, AWS resources still exist

The audio-to-score pipeline (Step Functions + six Lambdas) was removed from
this repo on 2026-12-11 (ADR 0043): it had no UI, ran a placeholder model and
had only ever run twice, both tests. `scripts/pipeline-init.sh` created these
resources and nothing deletes them automatically. They are idle and cost
close to nothing, but they are dead weight in the account:

- Lambda functions `orchestra-writer-split|transcribe|merge|notate|finalize|fail`
- the `orchestra-writer-transcription` state machine
- the `orchestra-writer-worker` ECR repository
- IAM roles `orchestra-writer-worker` and `orchestra-writer-pipeline`, and the
  inline policy named `pipeline` on `orchestra-writer-github-deploy` and
  `orchestra-writer-apprunner-task` (it lets them start executions and update
  the Lambdas; neither role needs it any more)
- `STATE_MACHINE_ARN` on the App Runner service, if it was ever set (the app no
  longer reads it)
- the database tables `app.transcription_jobs`, `app.sheets`,
  `app.orchestral_sets`, `app.audio_file_instruments`, `app.instruments` and
  the `orchestra_worker` role (see `src/server/db/sql/README.md`)

Deleting them is a manual step for someone with admin access.

## Policy for a collaborator running locally

Attach to an IAM user (then `aws configure` with its access key) or a role they can assume. Replace `ACCOUNT_ID` and `CLUSTER_RESOURCE_ID` (`aws rds describe-db-clusters --db-cluster-identifier orchestra-db-1 --query 'DBClusters[0].DbClusterResourceId'`).

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "rds-db:connect",
      "Resource": "arn:aws:rds-db:us-east-1:ACCOUNT_ID:dbuser:CLUSTER_RESOURCE_ID/postgres" },
    { "Effect": "Allow", "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::orchestra-writer-s3" },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::orchestra-writer-s3/*" }
  ]
}
```

This grants a login to the database, not table permissions; those come from the Postgres role. Today everyone connects as `postgres`. A follow-up is a dedicated `app` role with `GRANT rds_iam TO app` and only the privileges the server needs.

## Known gaps

- The cluster is Serverless v2 with min 0 ACU and a 300s auto-pause. The first request after 5 idle minutes waits ~15s while it resumes (the pool allows 30s). Raise min capacity to 0.5 ACU to remove the pause if that delay bothers users; it costs roughly an always-on small instance.

- Aurora is reachable from the internet on 5432 (TLS and IAM token still required). A VPC connector + NAT gateway would close it.
- Backup retention was 1 day and deletion protection off at setup time. Raise to 7+ days and enable protection.
- The health check is liveness only (`/api/health`, no database), so a deploy whose boot migration fails still rolls out. `/api/health/db` answers 503 with `reason: "migrations_failed"` in that case; `scripts/smoke-test.sh <url>` after a deploy catches it.
- On boot the server marks every running job as failed (`src/server/db/recovery.ts`). With one instance that is right; during a rollout or with two instances it also fails a parse the other instance is still running (that parse then overwrites the status when it finishes).
- GitHub: `main` is not protected, the `production` environment has no rules, and secret scanning, push protection and Dependabot alerts are off. The repository is public.
- No custom domain; the App Runner URL is the site URL. Changing it means re-registering the Google redirect URI and re-running `deploy-init.sh`.
