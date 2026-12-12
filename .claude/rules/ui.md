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
  chooser, ADR 0049) with no header or tool bar; then the editor: a dock (ADR 0031)
  of five panels the user can resize, minimize, maximize, hide and move:
  Stage, Playback, Score, Timeline, Editor (default: Stage, Playback, Score
  minimized and Timeline on the left, the Editor on the right). The panel's
  whole-piece view is Display, top-down with one place per control (ADR 0047):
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
- Visual direction is undecided between **A (concert program: paper, ink,
  brass accent, serif titles, dark stage in a frame)** and **B (one material:
  all dark, amber accent, floating controls)**. Build with design tokens so
  either can be applied; don't hard-code colors.
- Fonts: Lora (titles), Inter (UI), Bravura (dynamic markings pp–fff).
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
