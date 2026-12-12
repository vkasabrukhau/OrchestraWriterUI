# User journey: how someone goes from a score to a video

Walked end to end on 2026-12-07 (`feat/orchestra-glow`) in Chromium at
1280×720, 1440×800–1200 and 1920×1000, with the demo score and recording,
both with a recording and score-only. For each step: what the person wants,
what they do, and whether the screen makes the next action obvious.

✅ intuitive · 🔧 fixed in this pass · ⚠️ open, needs a decision

## 1. Arrive and sign in
- **Wants:** to understand what this is, then get in.
- **Does:** reads the live stage beside the form, signs in or creates an account.
- ✅ The live stage and its caption ("Brightness follows the written dynamic…")
  explain the product before sign-in.
- 🔧 The legend on that stage covered the top-left part label; labels now
  start below it (same fix as Customize).

## 2. Library
- **Wants:** start a new piece or reopen one.
- **Does:** New project (header button or the dashed card).
- ✅ Two obvious entry points; status chips (Ready, Needs sync) say what each
  project still needs.

## 3. Import
- **Wants:** give the app the score, and the recording if there is one.
- **Does:** drops a MusicXML file, optionally an MP3, then Continue.
- ✅ Required vs optional is labeled; the parsed summary (parts, bars,
  duration, repeat warnings) confirms the right file went in.
- ✅ The Continue button names the next step (Sync, or Customize when there's
  no recording), and the step bar crosses out Sync when it will be skipped.
- 🔧 "No recording? … Sync is skipped" stayed under an uploaded recording.
  It now says Sync comes next.
- ⚠️ At 1280×720 the Continue button is below the fold. Acceptable (the page
  is a form ending in its action), but a sticky footer would remove the scroll.

## 4. Sync (recording only)
- **Wants:** the recording and the score to line up.
- **Does:** Start sync, scans the confidence strip, fixes red bars with
  markers, Continue to Customize.
- ✅ Confidence colors have a legend right under the strip; "Next uncertain"
  jumps to the bars that need attention; Continue is the most prominent button.
- ⚠️ "Start sync" and the Smooth/Redline aligner choice exist only because of
  the aligner experiment (ADR 0026). A first-time user can't know which to
  pick. When the experiment ends, auto-start returns and both go away.

## 5. Customize: setup (first visit)
- **Wants:** a starting layout without having to think about it.
- **Does:** picks Standard, picks an arrangement preset, Confirm.
- ⚠️ Both screens have no visible heading or instructions. That's the owner's
  spec (ADR 0027: "no special formatting or words"), so it was left alone. The
  risks are that Abstract looks clickable but does nothing, and that it's
  unclear the glows can be dragged before Confirm. A one-line caption per
  screen would fix both. This needs the owner's call.

## 6. Customize: editor
- **Wants:** check colors and positions, try it with playback.
- **Does:** drags glows, changes section colors, plays, Continue to Preview.
- ✅ Undo/redo, autosave state ("Saved"), and Continue to Preview are always
  visible.
- 🔧 The top-left label sat under the pp→fff legend. It now starts below it.
- ✅ Full screen renders at full resolution even when ½ or ¼ is chosen
  (earlier commit 0725936).
- ⚠️ Later-phase controls (hue, brightness and saturation mappings, movement,
  transforms, effects) are shown disabled, per ADR 0027. They make the panel
  look more complex than what can actually be changed. This is the Customize
  redesign's scope, so it was not changed here.

## 7. Preview
- **Wants:** watch it like an audience would.
- **Does:** Play, maybe full screen, maybe click a bar in the score, then
  Continue to Export, or Edit display / Edit sync.
- 🔧 On a laptop-sized window the stage pushed Play below the fold: the page
  opened on a black stage with no visible way to start it. The stage is now
  capped so it and the transport fit in the window. Full screen is uncapped.
- ✅ "What's playing" lists each part with its current dynamic, so it doubles
  as the legend; the way back is labeled as an action (Edit display,
  Edit sync).
- ⚠️ Full screen has no on-screen controls; Space and Esc work but nothing says
  so.

## 8. Export
- **Wants:** a file to keep or a video to share.
- **Does:** Save project file, or picks resolution, frame rate and audio, then
  Render MP4.
- ✅ Each card says what's inside; a size estimate shows before rendering;
  history lists past exports.

## Across every step
- ✅ The step bar shows done (✓), current, skipped (struck through) and not
  yet available (grey).
- ⚠️ The header shows both "Saved" and a Save button. Autosave makes the
  button redundant most of the time, and a first-time user may wonder whether
  they need to press it.

## Fixes in this pass
- `baa6b85` Stage: labels clear the on-stage legend
- `3ab7577` Preview: the transport stays in view
- `0f86cd9` Import: the hint matches whether a recording is in
