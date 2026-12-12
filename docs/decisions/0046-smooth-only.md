# 0046. Sync always uses Smooth; the Redline choice is gone

Date: 2026-12-12
Status: accepted (replaces the aligner choice in ADR 0026)

## Context
ADR 0026 added the Redline aligner as a selectable experiment, so the first
visit to Sync waited for "Start sync". Owner, 2026-12-12: "remove the option
to use the redline vs smooth syncing. automatically just use the standard one
(smooth)".

## Decision
- No aligner picker on Sync. The first visit aligns automatically with Smooth
  (the integrated tempo aligner, ADR 0014), as before the experiment.
- Range recomputes and retries also use Smooth.
- The Redline code stays in `src/lib/align/redline/` with no way to reach it
  from the UI; projects synced with it still show "Redline" as their method.

## Consequences
- Fewer choices on Sync, no "Start sync" step.
- STATE.md open question 10 (the Redline experiment's unconfirmed license)
  only matters again if the code is reconnected or shipped; deleting the
  folder is the clean follow-up.
