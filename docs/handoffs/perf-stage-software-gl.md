# Handoff log — perf/stage-software-gl

Append-only. Newest entry at the bottom. Written by `/handoff`.

---

## 2026-12-12 — Repo catch-up: marker guide and effects stack onto main, Next.js upgrade, the slow stage in CI

**Done**
- Merged PR #12 (marker guide) and PR #14 (the effects stack from #13, combined
  with `main`) into `main`. Closed #5 (stale) and the throwaway check PR #15;
  deleted the merged `integrate/*`, `feat/marker-guide` and
  `feat/backend-integration` branches. #13 is untouched and now redundant.
- ADR clash: the marker guide's ADR 0027 collided with the stack's "Customize
  setup" 0027; the guide is **ADR 0042** (0040, 0041 were taken).
- PR #17: Next.js 16.4.3 → 16.5.1 (seven moderate advisories, fixed by the minor
  bump). PR #18 (this branch): CI-sized e2e, see below.
- Profiled the MP4 export on software GL (what CI uses). Of a 41 ms frame, 36 ms
  is rendering: orb pass 68%, background 14%, half-float clear 9%, finish 8%.
  Readback (2 ms) and encode (3 ms) are not the problem. CI is ~7× slower than a
  laptop at this (3.6 vs 27 frames/s), so 3,881 frames took ~18 min.
- Tests: `export-mp4.spec.ts` renders an 8 s piece to the end; on CI the recording
  workflow starts and cancels its export (`E2E_FULL_MP4=1` runs it in full).

**Decisions**
- No product code changed for the slow stage; the shader is a port of the
  library's and a faster one needs a visual check (ADR not written).

**Open questions / blockers**
- `next dev` 16.5.1 appends an `experimental.agentUpgrade` block to `AGENTS.md`.
  Not committed. Turn it off with `experimental.agentUpgrade: false` in
  `next.config.ts`, or accept the file churn: the team's call.
- PR #16 (repo audit) edits `ci.yml`, `playwright.config.ts`, `package.json`,
  `package-lock.json` and `STATE.md`, as #17 and #18 do: expect small conflicts;
  regenerate the lockfile with `npm install`.
- Speeding up the orb shader (uniform-only `sin` terms on the CPU, `pow(x,2.)` as
  `x*x`) would help low-end machines; needs a visual comparison.

**Next steps**
1. Merge #17 and #18 once their CI is green; then #16.
2. Decide on `agentUpgrade` and the orb shader.
3. The local throwaway branch `tmp/ci-check-effects-stack` still needs a force
   delete by a human (the guard hook refuses it).

**Verified by**
- #17: lint, typecheck, 845 unit, 61 API tests, build. #18: both specs under
  `CI=1` on software GL (7 s and 21 s), forced full render 3.5 min.
