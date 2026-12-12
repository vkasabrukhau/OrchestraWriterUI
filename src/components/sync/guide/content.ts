import type { Spot } from "@/lib/store/sync-ui";

/**
 * The marker guide (ADR 0042): one text, shown two ways. The walkthrough on
 * the Sync page takes the user through the steps on their own project and
 * ticks each one off as they do it; the reference dialog lists the same steps
 * to read at any time. Keep the copy here so the two never drift.
 *
 * Every claim about behaviour comes from an ADR: pending until a recompute
 * (0018), markers as anchors inside the aligner (0021), how far a marker
 * re-times (0024). Change the copy when those change.
 */

/** What the walkthrough can observe on the Sync page. */
export interface GuideSnapshot {
  /** the selected note */
  selected: Spot | null;
  playing: boolean;
  /** the markers as the user sees them (`sync.manual`) */
  markers: Array<{ id: string; startSec: number }>;
  /** marker changes a recompute has not applied yet */
  pending: number;
  /** markers the timing uses (`sync.applied`) */
  applied: number;
}

/** The part of the workspace a step is about (outlined while the step is open). */
export type GuideTarget = "confidence" | "score" | "joint" | "markers" | "sync";

export interface GuideStep {
  id: string;
  title: string;
  /** what this step is about, one short paragraph each */
  body: string[];
  /** the one thing to do now, on the user's own project */
  action: string;
  /** shown in place of the action once `done` holds */
  doneText: string;
  /** judgement calls and details: "Good to know" */
  tips: string[];
  target: GuideTarget;
  /**
   * Whether the user has done the action. `start` is the page when the
   * walkthrough began, `entry` when this step opened. Null for a step that is
   * only read.
   */
  done: ((now: GuideSnapshot, entry: GuideSnapshot, start: GuideSnapshot) => boolean) | null;
}

const sameSpot = (a: Spot | null, b: Spot | null) => a?.measure === b?.measure && a?.position === b?.position;

export const GUIDE_INTRO = {
  title: "Learn to place markers",
  lead: "The automatic sync is usually close, but not always right. A marker is how you correct it: you tell the app exactly when one note is heard in the recording, and the sync refits the music around it.",
  points: [
    "The lights in your video follow this timing. A passage that is half a second off looks wrong to anyone watching.",
    "Most pieces need only a few markers, and many need none. Knowing where to put one matters more than placing many.",
    "The walkthrough takes about three minutes. You do each step on this project, and you can undo or delete everything afterwards.",
  ],
};

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: "find",
    title: "Find a bar to check",
    body: [
      "The confidence map colours every bar by how sure the automatic sync is. Green bars rarely need attention. Amber and red bars are the ones to listen to first.",
    ],
    action: "Press “Next uncertain” in the Measures list, or click any bar in the confidence map.",
    doneText: "A bar is selected.",
    tips: [
      "Confidence is a hint, not a verdict. A green bar can be off and a red bar can be right, so your ears decide.",
      "If every bar is green, pick a place you know well: a loud entrance, the start of a new section, or the last chord.",
      "Typical trouble spots are tempo changes, long held notes, pauses, quiet passages and anything the recording repeats or cuts.",
    ],
    target: "confidence",
    done: (now, entry) => now.selected !== null && !sameSpot(now.selected, entry.selected),
  },
  {
    id: "listen",
    title: "Listen before you mark",
    body: [
      "Play the passage and watch the piano roll under the score. Each note in the roll should reach the playhead at the moment you hear it.",
      "If the notes arrive when you hear them, the bar is fine: leave it alone and check the next one. If they arrive early or late, the bar needs a marker.",
    ],
    action: "Double-click a note in the score to play from it, or press Space.",
    doneText: "You played the passage.",
    tips: [
      "Start a bar or two early so you hear the note arrive, not only the note itself.",
      "Shift-click a second note to repeat the passage between the two. Looping makes small errors easier to hear.",
      "Only mark what you can hear is wrong. A marker on a bar that was already right adds nothing and can pull its neighbours off.",
    ],
    target: "joint",
    done: (now) => now.playing,
  },
  {
    id: "choose",
    title: "Choose the right note",
    body: [
      "A marker pins one note, so pick a note whose start you can hear plainly: a downbeat, a new entrance, a full chord, a timpani stroke or a pizzicato.",
      "Avoid notes with no clear start: the middle of a held chord, a tremolo, a slow swell or a note inside a fast run.",
    ],
    action: "Click the note you will mark in the score. The first note of the bar is usually the best choice.",
    doneText: "A note is selected. It is highlighted in the score and in the roll.",
    tips: [
      "Mark the first place the sync goes wrong, not the place where it is worst. Fixing the start of a drift usually fixes what follows.",
      "When several parts start together, any of them will do: the marker sets the time for the whole orchestra at that point.",
      "If the bar has no clear note, use the nearest clear one before or after it.",
    ],
    target: "score",
    done: (now) => now.selected !== null,
  },
  {
    id: "add",
    title: "Add the marker",
    body: [
      "A new marker starts where the app currently thinks the note is, so nothing moves yet. You place it in the next step.",
    ],
    action: "Right-click the note and choose “Add marker”, or press A, or use “Add marker” in the Markers list.",
    doneText: "The marker is on the note. It is dashed because it is pending.",
    tips: [
      "On a touch screen, press and hold the note to open the same menu.",
      "A note holds one marker. Right-clicking a note that already has one opens that marker instead.",
      "You can name a marker in its details, for example “Horn entry”, so you can find it again in the list.",
    ],
    target: "score",
    done: (now, _entry, start) => now.markers.some((m) => !start.markers.some((s) => s.id === m.id)),
  },
  {
    id: "place",
    title: "Move it to where you hear the note",
    body: [
      "Now set the marker to the moment the note sounds in the recording. In the piano roll, drag the marker’s handle along the waveform to the start of the sound.",
      "Or play the passage with the note selected and press P at the instant you hear it. That sets the marker to the playhead.",
    ],
    action: "Drag the marker’s handle in the roll, or press P while the passage plays.",
    doneText: "The marker moved.",
    tips: [
      "Fine-tune with [ and ] (10 ms) or Shift with [ and ] (100 ms), or with the nudge buttons in the marker’s details. Exact milliseconds are under “Advanced” there.",
      "Aim for the start of the sound, where the waveform rises, not its loudest point.",
      "Close is enough: once you cannot tell whether the marker is early or late, stop adjusting.",
      "Tapping P tends to land a little late, because of your reaction time. Nudge back if it does.",
      "A marker cannot cross its neighbours. If it will not move further, another marker is in the way.",
    ],
    target: "joint",
    done: (now, entry) => now.markers.some((m) => entry.markers.some((e) => e.id === m.id && e.startSec !== m.startSec)),
  },
  {
    id: "recompute",
    title: "Recompute to apply it",
    body: [
      "A marker is pending until you recompute. Until then nothing you hear changes, and Preview and the video do not use it. Pending markers are dashed and their bars are hatched.",
      "Recomputing runs the sync again on the bars around the marker and makes the timing pass exactly through it.",
    ],
    action: "Press “Recompute…” in the Sync section of the sidebar. It takes a few seconds.",
    doneText: "The marker is applied. Timing and confidence are updated.",
    tips: [
      "A recompute covers the marked bar and two bars either side. The new timing is kept as far as the correction reaches and the rest of the piece stays as it was.",
      "You can place several markers and apply them in one recompute. While you are learning, do one at a time so you hear what each one did.",
      "Markers cannot be edited while a sync is running.",
      "Markers shape the Smooth aligner. The Redline aligner does not use them when it fits the music.",
    ],
    target: "sync",
    done: (now) => now.pending === 0 && now.applied > 0,
  },
  {
    id: "check",
    title: "Check it, then decide what is next",
    body: [
      "Play the passage again. The marked note should now land on time, and the bars after it usually improve too.",
      "If the music drifts again later, add the next marker at the first place it goes wrong, recompute and listen again. Stop when the uncertain bars sound right.",
    ],
    action: "Play the passage once more to hear the result.",
    doneText: "You have checked the result.",
    tips: [
      "Use few markers, far apart. Two markers a bar apart fight each other; two markers thirty bars apart each fix their own stretch.",
      "If the recording repeats or skips a passage, put one marker just after that place. A second one just before it helps.",
      "If a marker made things worse, delete it from the Markers list and recompute. A deletion is pending too. Cmd or Ctrl with Z undoes your last marker change.",
      "A wrong marker lowers the confidence of the bars around it after a recompute. That drop is a sign to check the marker.",
      "Leaving Sync with pending markers asks first, because they are not in the video until you recompute.",
    ],
    target: "joint",
    done: (now) => now.playing,
  },
];

/** Keys, as listed in the reference. */
export const GUIDE_KEYS: Array<{ keys: string; does: string }> = [
  { keys: "Space", does: "Play or pause" },
  { keys: "← →", does: "Step through notes in the score or the roll" },
  { keys: "N", does: "Next uncertain bar" },
  { keys: "A", does: "Add a marker on the selected note" },
  { keys: "P", does: "Set the marker to the playhead" },
  { keys: "[ ]", does: "Nudge the marker 10 ms (Shift: 100 ms)" },
  { keys: "R", does: "Go to the Recompute button" },
  { keys: "⌘/Ctrl Z", does: "Undo the last marker change" },
];
