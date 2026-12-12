---
paths:
  - "src/app/**"
  - "src/components/**"
  - "src/app/globals.css"
---
# UI conventions

- Page order is fixed: Import → Sync (audio only) → Customize → Preview → Export.
  Back-navigation: Preview → Customize, and Preview → Sync when a recording exists.
- Customize (ADR 0027): first visit runs setup (Arrangement only; no style
  chooser, ADR 0055) with no header or tool bar; then the editor: a dock (ADR 0031)
  of five panels the user can resize, minimize, maximize, hide and move:
  Stage, Playback, Score, Timeline, Editor (default: Stage, Playback, Score
  minimized and Timeline on the left, the Editor on the right). The panel's
  whole-piece view is Display, top-down with one place per control (ADR 0053):
  Parts & positions, Colors (Palettes inside), Look (glow size, labels,
  movement, reduced motion), Effects (Motifs inside), Text on screen.
  Other views: Part, Color group, Transform. The Timeline is for editing:
  transforms are made there (drag across bars on the ruler, or T) and snap to
  bars. The Timeline (ADR 0033), top to bottom: room for effects, layers
  (top first; each holds transforms that don't overlap and owns on/off,
  opacity and order; a higher layer applies on top), the whole-piece track
  (selecting it is Display), the pitch map. Esc has one handler, in `useEditorCommands`;
  drags register in `src/lib/editor/drag.ts` so Esc and ⌘Z can cancel them.
  Effects (in scope since 2026-12-07, ADR 0039): the Timeline's effects area
  above the layers (the open motif's passages, then effect clips), an
  `effect` view in the Editor panel for the selected clip, and Effects and
  Motifs sections in Display; E opens quick insert. Other later-phase
  controls stay hidden, not shown disabled.
- Preview: large visualization plus collapsible score, orchestra viewer, and
  visualizer panels; playback controls, score page navigation independent of
  the playing measure, current-measure highlight, click a measure to start.
- Visual direction: **"Paper and ink" (ADR 0048)**, one light theme. The
  interface is paper, ink and hairlines with no hue of its own; saturated
  color is for the music (section hues), confidence, errors and the one
  functional blue `--mark`. The stage is the page's paper and the glows are
  ink. Use the tokens in `globals.css`; don't hard-code colors.
- Every screen (ADR 0048): at most one visible heading, and none where the
  header already names the view (`PageHeader quiet`); explanations live in
  tooltips, placeholders, accessible names or disclosures, never deleted;
  errors and destructive warnings stay visible; conventional actions are
  icons with an accessible name and a tooltip, an action that moves the
  project forward keeps its words; one primary action per view; advanced
  options are collapsed, not removed; where the stage is on screen it is the
  largest thing.
- Touch and motion: pressable things sink and spring back (`press`, built
  into `Button`), tiles rise (`lift`), a choice among a few options is one
  sliding thumb (`Segmented`, `useThumb`); views enter with `fade-up`,
  overlays with `pop-in`; nothing loops except the stage and the aurora.
- Fonts: Inter for everything the interface says; Lora (`.display`) only for
  the music's own names (a piece, a composer, a program); Bravura for dynamic
  markings pp–fff. No uppercase tracked labels outside the stage.
  Icons: Lucide. All open-licensed; keep it that way.
- Label things with plain part names. Every color encoding has a visible legend.
- Playback controls appear on Sync, Customize, and Preview, with the same
  keyboard shortcuts (`PlaybackShortcuts`) and the same playback store.
  Sync and Preview use `Transport`; editor pages (ADR 0022) use
  `EditorTransport`, a compact layout of the same controls. Both live in
  `src/components/music/Transport.tsx`; don't add a third.
- Every project step has the same workflow header (`WorkflowNav`), except
  Customize's setup screens (ADR 0027). Editor
  pages put their menus and tools in a tool bar at the top of the editor
  window, not in the header (ADR 0023).
