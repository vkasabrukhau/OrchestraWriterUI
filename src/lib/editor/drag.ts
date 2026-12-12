import { useProject } from "@/lib/store/project";

/**
 * The drag in progress in the editor, if any (ADR 0032). Drags register here
 * so that one place can stop them: Esc and ⌘Z cancel the drag (its edits are
 * undone, no undo step is left, later pointer moves are ignored) instead of
 * reaching the selection or the undo history.
 */
export interface ActiveDrag {
  cancel: () => void;
}

let active: { token: number; drag: ActiveDrag } | null = null;
let next = 1;

/** Start tracking a drag; keep the token for `endDrag`. A drag still open is cancelled first. */
export function beginDrag(drag: ActiveDrag): number {
  if (active) cancelActiveDrag();
  const token = next++;
  active = { token, drag };
  return token;
}

/** The drag ended normally (pointer up): stop tracking it. */
export function endDrag(token: number): void {
  if (active?.token === token) active = null;
}

export function dragActive(): boolean {
  return active !== null;
}

/** Cancel the drag in progress; false when there is none. */
/** A drag's element went away mid-drag (its panel was hidden): keep what it did and stop tracking it. */
export function abandonDrag(token: number, finish?: () => void): void {
  if (active?.token !== token) return;
  active = null;
  finish?.();
}

export function cancelActiveDrag(): boolean {
  const a = active;
  if (!a) return false;
  active = null;
  a.drag.cancel();
  return true;
}

/**
 * A drag that edits the display: its moves are one undo step (a gesture), and
 * cancelling it (Esc, ⌘Z) undoes them and calls `stop` so later pointer moves
 * do nothing. Returns `end`, for pointer up; after a cancel it does nothing.
 */
export function startGestureDrag(stop?: () => void): () => void {
  // a drag left open is closed before this one's gesture starts, so its cancel can't undo this one
  if (active) cancelActiveDrag();
  const p = useProject.getState();
  p.beginGesture();
  let open = true;
  const token = beginDrag({
    cancel: () => {
      open = false;
      stop?.();
      useProject.getState().cancelGesture();
    },
  });
  const end = () => {
    if (!open) return;
    open = false;
    endDrag(token);
    useProject.getState().endGesture();
  };
  return end;
}
