/**
 * Sub-rows for clips that overlap in time on one effects track (ADR 0029).
 * Computed, never saved: the clip list order stays the stacking order (a
 * later clip wins), and rows only make every clip visible and clickable.
 *
 * Clips are placed in list order, each on the lowest row where it overlaps
 * nothing, so a later clip that overlaps an earlier one sits above it, like a
 * higher track in a video editor. Row 0 is the bottom row.
 */

export interface RowSpan {
  id: string;
  start: number;
  end: number;
}

export interface ClipRows {
  /** clip id → row, 0 = bottom */
  rowOf: Map<string, number>;
  /** rows in use, at least 1 */
  count: number;
}

/** The most rows a track shows; clips that would need more share the top row. */
export const MAX_CLIP_ROWS = 6;

export function packClipRows(spans: readonly RowSpan[], maxRows = MAX_CLIP_ROWS): ClipRows {
  const rows: Array<Array<{ start: number; end: number }>> = [];
  const rowOf = new Map<string, number>();
  for (const s of spans) {
    // end is exclusive: a clip that starts where another ends shares its row
    let row = rows.findIndex((taken) => taken.every((t) => s.end <= t.start || s.start >= t.end));
    if (row < 0) row = rows.length < maxRows ? rows.length : maxRows - 1;
    (rows[row] ??= []).push({ start: s.start, end: s.end });
    rowOf.set(s.id, row);
  }
  return { rowOf, count: Math.max(1, rows.length) };
}
