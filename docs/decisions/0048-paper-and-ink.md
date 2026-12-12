# 0048. One light design language, "Paper and ink"; the stage is paper and the glows are ink

Date: 2026-12-12
Status: proposed (supersedes 0005; amends 0002)

## Context
The owner asked for a redesign of the whole application: less text with no
information lost, very light and simple colors, absolute minimalism, controls
that feel tactile and ask for little input, no duplicate headings, and the
music and its animation as the focus. Asked whether the stage itself should
go light, the owner said yes (2026-12-12).

Until now (ADR 0005) the app was a warm "concert program": paper, ink, a
brass accent, serif titles, cards with a title and a paragraph each, and a
dark stage in a frame. A dark theme existed as a second token set. On the
dark stage, brightness meant the written dynamic (ADR 0002).

A light stage cannot use brightness: paper is already the brightest thing on
screen. Something else has to carry the written dynamic.

## Decision

### The stage: ink on paper
- The stage is the page's own paper (`--stage`), with a hairline and no
  frame. The video has the same paper.
- **Depth of color = written dynamic.** A glow is ink: the louder the written
  dynamic, the deeper and more saturated the color; pp is a faint wash, fff
  the full color. Hue = section, playing = filled, as before. This replaces
  "brightness = dynamic" in ADR 0002; the ladder, its seven steps and the rule
  that the recording's loudness never sets it are unchanged.
- A resting part keeps a hairline ring at its seat, so "not playing" is an
  empty ring and "playing" is a filled one.
- In the renderer the scene buffer holds absorbance, not light. Colors are
  converted on the way in (`inkOf`, `src/lib/visualizer/glow/webgl.ts`) and
  the finish pass lays the sum on the paper (paper × e^−ink) with a shoulder
  (`INK_LIMIT`). Overlapping parts multiply, like washes of watercolor: the
  overlap is darker than either, so both outlines stay readable (principle 3).
  Shapes, envelopes and motion are still the Orchestra Glow library's.
- Effects (ADR 0039) are ink too: the overlay multiplies onto the stage
  (`EFFECTS_BLEND`), effect colors are deepened, and what was a white-hot core
  is the stage's ink. The spotlight greys the paper around its holes.
- A part's name, dynamic and leader line use the part's color darkened until
  it reads on paper (`labelInk`, about 4:1). The glow itself may be pale.
- Colors saved in existing projects are kept: the same hex is the same hue,
  now as ink. Default section colors are unchanged.

### The interface: paper, ink, hairlines
- One light theme. The dark theme is gone from the interface (Settings and
  the editor's View menu). The stored `theme` preference is carried, not
  applied, so the API and old profiles are untouched.
- The interface has no hue. `--accent` is ink (renamed from `--brass`; one
  edit could give it a hue again). Saturated color is reserved for the music
  (section hues), confidence, errors, and one functional blue, `--mark`: sync
  markers and "look here" outlines, which must not read as notation (black) or
  as the playhead (red).
- Surfaces: the page (`bg-paper`), a raised sheet (`bg-paper-2`, `card`), a
  well (`bg-paper-3`). Cards have no border; a hairline (`border-line`) only
  separates rows inside a surface. No grain, no gradients on controls.
- Type: Inter for everything the interface says. Lora (`.display`) only for
  the music's own names: a piece, a composer, a program. Bravura for pp–fff.
  No uppercase tracked labels outside the stage.

### Rules for every screen
1. **One heading.** A view has at most one visible heading, and none where
   the header already names the view (the Library and Programs tabs, the
   project step): `PageHeader quiet` keeps the `h1` for assistive tech. No
   eyebrow above a title, no card title that repeats its content, no title
   plus a sentence restating it.
2. **Less text, nothing lost.** Explanations move behind a tooltip, a
   placeholder, an accessible name or a disclosure; they are not deleted.
   Errors, destructive warnings and anything a user must read before acting
   stay as visible text. Conventional actions (play, save, back, more, close,
   full screen) are icons with an accessible name and a tooltip; an action
   that moves the project forward keeps its words.
3. **Touch.** Every pressable control sinks while held and springs back
   (`press`, built into `Button`); tiles rise to the pointer (`lift`); a
   choice among a few options is one raised thumb that slides (`Segmented`,
   `useThumb`); sliders and switches swell or squash under the hand.
4. **Motion.** A view enters with `fade-up`; overlays `pop-in` on a spring.
   Nothing loops except the stage and the aurora. Reduced motion (the
   preference or the system setting) turns every fade into a switch.
5. **Little input.** One primary action per view; sensible defaults; advanced
   options are collapsed, not removed.
6. **The stage is the hero.** It is the largest thing on any screen that
   shows it, and the controls around it stay quiet.

## Consequences
- ADR 0005's two directions are replaced by this one. `globals.css` carries
  one token set; components still never hard-code colors.
- "Brightness" in ADR 0002, the visualizer rule file, CLAUDE.md and the
  skill now reads "depth of color". Legends say "Color deepens with the
  written dynamic". Rules and transforms that vary "brightness" (ADR 0030)
  vary depth.
- A near-white part color is nearly invisible on paper where it was the
  brightest glow on the dark stage; `inkOf` keeps a small floor so it still
  leaves a mark, and palettes made for the dark stage may want a darker pick.
- Very loud tuttis pile ink up where they piled light up; the shoulder keeps
  hue, but dense overlaps of different sections go toward a neutral dark. If
  that reads as mud with 64 parts, lower the halo terms before anything else.
- Videos exported before and after this change look different (dark vs
  paper). There is no setting to choose; a "night" stage would be a second
  finish pass and a display setting, and needs its own decision.
- Removing the dark theme removes a user setting. Bringing it back means a
  dark token set and a dark stage path, not just tokens, because the stage's
  ink is laid on `--stage`.
- The token rename (`brass` → `accent`) touches most components once.
