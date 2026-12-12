# 0049. No style chooser in Customize setup

Date: 2026-12-12
Status: accepted (amends ADR 0027)

## Context
A first visit to Customize opened a screen with two cards: Standard, and
Abstract marked "Coming later". Only one choice worked. Owner, 2026-12-12:
"Remove this selection screen."

## Decision
- A first visit opens Arrangement directly; Confirm opens the editor as before.
- Arrangement's Back on a first visit leaves Customize for the previous step
  (Sync with a recording, Import without). From the editor it still returns
  to the editor.
- `StyleChooser` is deleted. `display.layout.style` stays in the project file
  and is always "standard", so saved projects and `.ovproj` files are unchanged.

## Consequences
- A second style would need its own place to choose it (for example in Look),
  not a setup screen.
