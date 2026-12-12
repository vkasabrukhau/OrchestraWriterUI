# scripts/

All re-runnable. `s3-init.sh` and `deploy-init.sh` read `.env`; `dev-aws.mjs`
reads `.env.aws`; the rest take arguments or environment variables only.

| Script | Needs | Does |
|--------|-------|------|
| `aws-env.sh` (`npm run aws:env`) | AWS CLI signed in (collaborator policy in `infra/README.md`) | writes `.env.aws` (gitignored) for `npm run dev:aws` / `db:ping:aws`: Aurora endpoint, bucket, Google sign-in from SSM when readable |
| `dev-aws.mjs` (`npm run dev:aws`) | `.env.aws` | `next dev` with `.env.aws` loaded; migrates the shared database on boot |
| `s3-init.sh` | S3 admin | creates the bucket if missing, blocks public access, sets CORS for `ALLOWED_ORIGINS`, abandons stale multipart uploads |
| `smoke-test.sh [url]` | curl + node, a running server whose `BETTER_AUTH_URL` is that url | end-to-end check: health, sign-up, project flow (presigned score upload, parse job, display, delete), sign-out/in, account deletion; default http://localhost:3000. Run before pushing and after deploys. |
| `deploy-init.sh` | AWS admin + `gh` signed in + code pushed to `main` | creates ECR, the three IAM roles, the GitHub OIDC trust, secrets in SSM, triggers the first image build, creates the App Runner service, updates bucket CORS with the live URL. Prints the site URL and the Google redirect URI. Pass `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` to enable Google sign-in. |
| `make-fixtures.ts` (`npm run fixtures`) | nothing | regenerates the generated fixtures (demo score, demo recording and its truth table, three parser quirk files); deterministic, and a unit test fails when the committed files drift from it |
| `eval-align.ts` | `--mp3` needs ffmpeg | compares the aligners on the demo fixture against its known tempo warp; the numbers feed ADR 0014 |
| `eval-real.ts SCORE RECORDING` | ffmpeg | runs one aligner on a real score and recording and compares measure starts with a reference table |
| `lib/` | | the demo score, MusicXML writer and synth shared by the three scripts above and by unit tests |

What each AWS resource is for is in `infra/README.md`.
