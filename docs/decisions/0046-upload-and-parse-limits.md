# 0046. Upload sizes are signed, parse jobs are capped per account

Date: 2026-12-11
Status: proposed (accepted when the cleanup PR merges)

## Context
A security review of the API (2026-12-11) found no way to read or change
another user's data, but several ways for any signed-up account to cost the
service memory, CPU or storage. Sign-up is open and unverified, and the score
parser runs inside the one server process.

- The per-file size limits were not enforced. `bytes` was optional on
  `POST /api/uploads`; without it the presigned PUT did not sign
  Content-Length, so S3 accepted a body of any size. Exports were not checked
  at registration either.
- The XML validator in `fast-xml-parser` 5.11.2 was quadratic in the length of
  a malformed tag (GHSA-7cfw-w2rf-f3jc): a 400 KB file could hold the event
  loop for minutes, health check included.
- An `.mxl` could inflate to 400 MB, eight times the plain-score limit.
- One account could start any number of parse jobs at once, each buffering a
  whole score.
- `POST /api/projects/:id/sample-files` ignored `SAMPLE_PROJECT=off`, so the
  switch that is meant to keep the commercial recording out of a launch did
  not cover it.
- `?next=/<tab>/host` passed the sign-in redirect check and sent the browser
  to another site.

## Decision
- `bytes` and `projectId` are required on `POST /api/uploads`. The size is
  checked against the limit for the kind and signed into the PUT. Score,
  recording and export registrations check the stored object's size and
  delete an object over the limit. The unused upload kind `project`
  (`users/<uid>/imports/`) is removed.
- `fast-xml-parser` is 5.12.1 or later; a unit test holds the parser to a
  time budget on the input that used to be slow.
- An `.mxl` entry may inflate to 50 MB, the same as a plain score.
- An account may have three parse-score jobs in flight; the next
  registration answers 429 (`too_many_requests`).
- `SAMPLE_PROJECT=off` also removes the `sample-files` route (404) and the
  Import card (`sampleEnabled` in `GET /api/config`).
- `safeNext` rejects backslashes and control characters and requires the
  value to resolve to the same origin.
- Every response carries `X-Content-Type-Options`, `X-Frame-Options`,
  `frame-ancestors 'none'`, `Referrer-Policy` and HSTS; `X-Powered-By` is off.

## Consequences
- Any client of `POST /api/uploads` must send the file's size. The app
  always did; test helpers and `scripts/smoke-test.sh` now do.
- The signed Content-Length is enforced by S3, not by S3Mock, which ignores
  signatures. Local tests prove the header is signed, not that S3 refuses a
  wrong size; `scripts/smoke-test.sh` against the deployed site exercises the
  real path.
- Still open, in order of weight:
  1. The parse still runs on the server's one thread. A large but valid score
     blocks other requests while it parses. The fix is a worker thread with a
     memory limit and a timeout around `parseMusicXml`.
  2. Nothing limits requests outside `/api/auth/*`, and the auth limiter keys
     on an IP taken from `x-forwarded-for` without a trusted-proxy setting
     (`advanced.ipAddress`). What App Runner forwards has not been checked.
  3. No per-user storage quota, no limit on the number of projects, no
     lifecycle rule for uploads that are never registered.
  4. No email verification or password reset (needs an email provider): an
     address can be registered by someone who does not own it.
  5. `next` 16.4.3 has advisories fixed in 16.5.1; the upgrade is its own
     change.
  6. The values in `sync.diagnostics` and a marker's `createdAt` string are
     stored as sent, up to the 4 MB body limit (`display` and `motifs` go
     through strict readers that drop unknown keys).
  7. No script or style Content-Security-Policy.
