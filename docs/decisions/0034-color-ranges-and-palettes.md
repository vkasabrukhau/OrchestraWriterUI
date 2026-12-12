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
  - The ends set the hue only: it goes from one end's hue to the other's,
    the shorter way round the color wheel unless `long` is set. Each part
    keeps its own lightness and chroma, so brightness still shows the
    written dynamic and tints inside a group stay apart. (Blending lightness
    too would be a brightness gradient, which is later phase.)
  - A gray, black or white end has no hue of its own, so it takes the
    other end's hue.
  - `base` is kept as the middle of the range and `spread` as half its
    width, so the overlap check and older readers still work.
  - A part's own color turns the whole range by its hue.
  - Rows without ends keep the ± spread. "Use ± spread" goes back to it.
- **Gamut.** Stored hex colors built in OKLCH (the base, turned ends) lose
  chroma, not hue, when outside sRGB. A drag of the base color turns the ends
  from where the drag started, so they don't lose chroma step by step.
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
- Preferences now save only the keys a tab changed, so one tab's toggle
  can't wipe palettes made in another.
- Palettes are not saved in projects or `.ovproj` files. A project keeps
  the colors it uses, not the palette they came from.
- Deleting a palette can't be undone with ⌘Z, since it is account data. A
  toast offers it back for a moment instead.
- A colorblind-safe preset and a high-contrast preset were offered and not
  chosen. They are easy to add to `PRESET_PALETTES`.
