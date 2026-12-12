# 0045. Text on screen is a display setting, set in Customize

Date: 2026-12-12
Status: accepted

## Context
The video adds text besides the part labels: the section color key (when
labels are off), the transform notes, the effects key and a caption
(title · bar N of M). Switches for some of these first went on Export's MP4
card. Owner, 2026-12-12: "I want the option to remove or customize all
additional text", then "if anything this should be in the preview or
customize page".

## Decision
- `display.stageText` (optional, saved with the project): switches for the
  color key, transform notes, effects key, caption and bar number, plus the
  effects key's heading and the caption's title. Absent means shown with the
  default wording; an empty heading or title leaves that text out.
- Set in Customize, Display → Stage → Text on screen.
- The Customize and Preview stages show the video's caption and color key
  too (stages given the project title), so what you set is what you see. The
  MP4 reads the same setting; Export has no text switches of its own.
- The effects key's default heading is "Motifs" only when every row is a
  motif, else "Effects".
- A bad `stageText` in a project file is dropped, not fatal.

## Consequences
- Turning the color key off with labels off leaves colors without a legend
  on screen, against the usual rule (every color encoding has a visible
  legend). That's the user's choice; the default keeps it on.
- The setting travels with the project and the `.ovproj` file, unlike the
  per-export switches it replaces.
