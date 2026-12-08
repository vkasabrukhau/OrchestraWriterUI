# 0034. Color ranges by their ends, and palettes

Date: 2026-12-08
Status: accepted

## Context
The owner wanted three things:
- an easier way to set a color group's range;
- preset palettes for quick picks;
- palettes of their own.

A range used to be a base color ± a spread in degrees, which is hard to
picture.

## Decision
- **Ends.** A hue row that varies may store `low` and `high` colors.
  - The color blends from one end to the other in OKLCH: lightness, chroma
    and hue. It takes the shorter way round the color wheel unless `long`
    is set.
  - `base` is kept as the middle of the range and `spread` as half its
    width, so the overlap check and older readers still work.
  - A part's own color turns the whole range by its hue.
  - Rows without ends keep the ± spread. "Use ± spread" goes back to it.
- **Gamut.** OKLCH colors outside sRGB lose chroma, not hue.
- **Palettes.**
  - Five presets: Concert (today's colors), Warm, Cool, Pastel and Vivid.
  - Users can add their own: up to 24 palettes of 1–12 colors each. They
    are stored in the account preferences (`preferences.palettes`,
    `activePalette`), which needs no migration because preferences are
    merged JSON. The server validates them.
- **Use.**
  - A ▾ button beside every color picker shows the active palette.
  - Display → Palettes chooses a palette, makes or edits your own, and has
    "Apply to color groups". That gives the groups the palette's colors in
    order, repeating if there are fewer colors than groups, and is one undo
    step.

## Consequences
- Palettes are not saved in projects or `.ovproj` files. A project keeps
  the colors it uses, not the palette they came from.
- Deleting a palette can't be undone with ⌘Z, since it is account data. A
  toast offers it back for a moment instead.
- A colorblind-safe preset and a high-contrast preset were offered and not
  chosen. They are easy to add to `PRESET_PALETTES`.
