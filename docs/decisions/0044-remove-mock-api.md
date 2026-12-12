# 0044. Remove the in-memory mock API

Date: 2026-12-11
Status: proposed (accepted when the cleanup PR merges); supersedes the mock
part of 0006

## Context
ADR 0006 built the front end against an in-memory `ApiClient`
(`NEXT_PUBLIC_API_MOCK=1`) before there was a server. After the backend
integration (ADR 0007) every page talks to the Hono API, and component tests
stub `@/lib/api` themselves. The mock stayed as a "design review without a
backend" mode: a second implementation of all 34 client methods (about 900
lines with its demo data), its own test file, six branches in the session
store, and a build flag in `proxy.ts` that switched route protection off.
Every new client method had to be written twice.

## Decision
Delete the mock client, its demo library and its tests. `src/lib/api/index.ts`
exports the HTTP client. `src/lib/mock/` keeps only the generated Beethoven
info map that the sign-in page's demo stage draws.

## Consequences
- Running the front end needs the local stack (`docker compose up -d`), which
  takes a few seconds and is what the tests already use.
- One code path through sign-in, sign-up and sign-out; no flag that disables
  the proxy's redirects.
- The effects stack (PR #14) edits `src/lib/api/mock.ts` and
  `tests/unit/api/mock.test.ts`; when it merges with this change, resolve by
  deleting both, and drop `API_MOCK: false` from its new test stubs (harmless
  if left).
- To bring the mode back, revert the commit that removed it.
