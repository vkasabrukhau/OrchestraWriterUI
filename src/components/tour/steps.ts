import type { EditorSectionId } from "@/lib/store/customize-ui";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { useEditor } from "@/lib/store/editor";
import { useEditorLayout } from "@/lib/store/editor-layout";
import { setMinimized } from "@/lib/editor/dock";
import { useClipUi } from "@/lib/store/effect-clips";
import { useSyncLayout } from "@/lib/store/sync-layout";

/**
 * The walkthroughs' boxes (ADR 0048), in order. Each lights one feature (or
 * several, joined into one cut-out) and says one or two short sentences.
 * Owner-approved copy, 2026-12-12: keep it short; no paragraphs.
 */
export interface TourStep {
  id: string;
  /** CSS selectors; every match joins the lit area. A step with nothing on the page is skipped. */
  target: string;
  title: string;
  text: string;
  /** shortcut keys, shown as key chips */
  keys?: string[];
  /** bring the feature into view first (open a panel or section) */
  prepare?: () => void;
  /**
   * Tags on the page itself: a label beside an element ("Playhead"), or an
   * example marker pin drawn on it. Drawings only; nothing on the page changes.
   */
  callouts?: Array<{ target: string; label: string; kind?: "label" | "marker" }>;
}

/** the last box on every page: where to see the walkthrough again */
const HELP_STEP: TourStep = { id: "help", target: '[data-tour="help"]', title: "See this again", text: "Replay the walkthrough any time from this button." };

const showSyncSidebar = () => {
  if (!useSyncLayout.getState().sidebarOpen) useSyncLayout.getState().update({ sidebarOpen: true });
};
const showSyncPane = (id: "confidence" | "score" | "joint") => () => {
  const l = useSyncLayout.getState();
  if (l.collapsed.includes(id)) l.update({ collapsed: l.collapsed.filter((x) => x !== id) });
};
/** the roll, with its playhead where you can see it */
const showRollPlayhead = () => {
  showSyncPane("joint")();
  window.dispatchEvent(new Event("ov:playhead-into-view"));
};
const PLAYHEAD = '[data-tour="roll-playhead"]';

export const SYNC_TOUR: TourStep[] = [
  { id: "score", target: "#pane-score", title: "The score", text: "It follows the recording as it plays. Double-click a note to play from there.", prepare: showSyncPane("score") },
  { id: "confidence", target: "#pane-confidence", title: "How sure the sync is", text: "Each bar’s color shows how sure the automatic sync is.", prepare: showSyncPane("confidence") },
  {
    id: "joint",
    target: "#pane-joint",
    title: "Watch and listen",
    text: "Notes should reach the playhead when you hear them. If they’re early or late, that bar needs a marker.",
    prepare: showRollPlayhead,
    callouts: [{ target: PLAYHEAD, label: "Playhead" }],
  },
  { id: "play", target: '[data-tour="sync-transport"]', title: "Play", text: "Play, pause and skip.", keys: ["Space"], prepare: showSyncPane("joint") },
  {
    id: "marker",
    target: "#pane-score, #pane-joint",
    title: "Add a marker",
    text: "Right-click a note you can hear clearly, then drag the marker to where you hear it.",
    keys: ["A"],
    prepare: () => {
      showSyncPane("score")();
      showRollPlayhead();
    },
    callouts: [{ target: PLAYHEAD, label: "Example marker", kind: "marker" }],
  },
  {
    id: "recompute",
    target: '[data-tour="sync-recompute"]',
    title: "Apply your markers",
    text: "Markers wait until you recompute. The timing around them refits in a few seconds.",
    keys: ["R"],
    prepare: showSyncSidebar,
  },
  { id: "continue", target: '[data-tour="sync-continue"]', title: "When it sounds right", text: "Move on to set up the display. You can come back any time.", prepare: showSyncSidebar },
  HELP_STEP,
];

/** Show a Customize panel that is minimized. A hidden panel stays hidden, and its step is skipped. */
const showPanel = (id: "stage" | "playback" | "timeline" | "editor") => () => {
  const { dock, setDock } = useEditorLayout.getState();
  if (dock.minimized.includes(id)) setDock(setMinimized(dock, id, false));
};

/** Display view, with this section open and the others closed (the walkthrough puts them back after). */
const showSection = (id: EditorSectionId) => () => {
  showPanel("editor")();
  useEditor.getState().select(null);
  useClipUi.getState().select(null);
  const ui = useCustomizeUi.getState();
  ui.setContext({ kind: "global" });
  ui.toggleSection(id, true);
};

export const CUSTOMIZE_TOUR: TourStep[] = [
  { id: "stage", target: "#panel-stage", title: "The stage", text: "Each glow is a part. Drag a glow to move it.", prepare: showPanel("stage") },
  { id: "playback", target: "#panel-playback", title: "Try it", text: "Play the piece to see the display move.", keys: ["Space"], prepare: showPanel("playback") },
  { id: "parts", target: "#editor-parts", title: "Who’s on stage", text: "Show or hide parts, group them, and set where they sit.", prepare: showSection("parts") },
  { id: "colors", target: "#editor-colors", title: "Colors", text: "Pick each group’s colors. They can also change with pitch or dynamics.", prepare: showSection("colors") },
  { id: "look", target: "#editor-look", title: "The look", text: "Glow size, labels and movement for the whole piece.", prepare: showSection("look") },
  { id: "effects", target: "#editor-effects", title: "Effects", text: "Rings, spotlights and trails around the glows. They never change a glow’s brightness.", prepare: showSection("effects") },
  { id: "text", target: "#editor-text", title: "Text on screen", text: "Caption, keys and notes for the video. Turn off what you don’t need.", prepare: showSection("text") },
  {
    id: "transforms",
    target: '[data-tour="tl-layers"], [data-tour="tl-whole"]',
    title: "Change a passage",
    text: "Everything above covers the whole piece. Drag across bars here, or press T, to change only that passage.",
    keys: ["T"],
    prepare: showPanel("timeline"),
  },
  { id: "effect-clips", target: '[data-tour="tl-effects"]', title: "Add an effect", text: "Place an effect on chosen bars here, or press E.", keys: ["E"], prepare: showPanel("timeline") },
  { id: "continue", target: '[data-tour="customize-continue"]', title: "Watch it", text: "See the full result with the recording." },
  HELP_STEP,
];
