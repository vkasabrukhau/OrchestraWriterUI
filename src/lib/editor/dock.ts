/**
 * The Customize editor's dock (ADR 0031): panels in columns, each column a
 * stack. Pure: the model, its edits, the stored-layout reader and the pixel
 * layout. View state per browser, never part of the project.
 *
 * - Column widths are shares of the dock's width; panel heights are shares
 *   of their column (kept per panel, so a moved panel keeps its share).
 * - A panel is open, minimized (a strip with its name) or hidden. The Stage
 *   can't be hidden. A column whose shown panels are all minimized is a rail.
 * - One panel can be maximized to fill the dock.
 */

export type DockId = "stage" | "playback" | "score" | "timeline" | "editor";
export const DOCK_IDS: readonly DockId[] = ["stage", "playback", "score", "timeline", "editor"];

export const DOCK_TITLES: Record<DockId, string> = {
  stage: "Stage",
  playback: "Playback",
  score: "Score",
  timeline: "Timeline",
  editor: "Editor",
};

export interface DockColumn {
  /** share of the width */
  size: number;
  panels: DockId[];
}

export interface DockModel {
  columns: DockColumn[];
  /** share of its column's height, per panel */
  heights: Record<DockId, number>;
  minimized: DockId[];
  hidden: DockId[];
  maximized: DockId | null;
}

/** smallest open size of each panel's box (body plus header), px */
export const DOCK_MIN: Record<DockId, { w: number; h: number }> = {
  stage: { w: 120, h: 90 },
  playback: { w: 160, h: 64 },
  score: { w: 160, h: 80 },
  timeline: { w: 200, h: 90 },
  editor: { w: 180, h: 120 },
};

/** a panel's header, and the height of a minimized panel */
export const STRIP = 24;
/** width of a column whose panels are all minimized */
export const RAIL = 28;
/** the line between columns and between panels */
export const SEP = 1;

export const DEFAULT_DOCK: DockModel = {
  columns: [
    { size: 0.76, panels: ["stage", "playback", "score", "timeline"] },
    { size: 0.24, panels: ["editor"] },
  ],
  heights: { stage: 0.56, playback: 0.09, score: 0.2, timeline: 0.35, editor: 1 },
  minimized: ["score"],
  hidden: [],
  maximized: null,
};

const isId = (v: unknown): v is DockId => typeof v === "string" && (DOCK_IDS as readonly string[]).includes(v);
const positive = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, 1e6) : fallback);

/**
 * Makes any model valid: every panel exactly once, no empty columns, the
 * Stage never hidden, maximized only when shown, positive shares.
 */
export function normalizeDock(m: DockModel): DockModel {
  const seen = new Set<DockId>();
  let columns = m.columns
    .map((c) => ({
      size: positive(c.size, 0.25),
      panels: c.panels.filter((p) => isId(p) && !seen.has(p) && (seen.add(p), true)),
    }))
    .filter((c) => c.panels.length > 0);
  // a panel the model doesn't place goes back where the default puts it
  for (const id of DOCK_IDS) {
    if (seen.has(id)) continue;
    const home = DEFAULT_DOCK.columns.findIndex((c) => c.panels.includes(id));
    if (columns.length === 0) columns = [{ size: 1, panels: [] }];
    columns[Math.min(Math.max(0, home), columns.length - 1)].panels.push(id);
  }
  const heights = { ...DEFAULT_DOCK.heights };
  for (const id of DOCK_IDS) heights[id] = positive(m.heights?.[id], DEFAULT_DOCK.heights[id]);
  const hidden: DockId[] = [...new Set(m.hidden.filter((p) => isId(p) && p !== "stage"))];
  const minimized = [...new Set(m.minimized.filter(isId))];
  const maximized = m.maximized && isId(m.maximized) && !hidden.includes(m.maximized) ? m.maximized : null;
  return { columns, heights, minimized, hidden, maximized };
}

/** A stored layout, or null when it isn't one (then the caller uses the default). */
export function parseDock(raw: unknown): DockModel | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as Record<string, unknown>;
  if (!Array.isArray(v.columns)) return null;
  const columns: DockColumn[] = [];
  for (const c of v.columns) {
    if (typeof c !== "object" || c === null || !Array.isArray((c as DockColumn).panels)) return null;
    columns.push({ size: positive((c as DockColumn).size, 0.25), panels: (c as DockColumn).panels.filter(isId) });
  }
  const list = (x: unknown) => (Array.isArray(x) ? x.filter(isId) : []);
  return normalizeDock({
    columns,
    heights: (typeof v.heights === "object" && v.heights !== null ? v.heights : {}) as Record<DockId, number>,
    minimized: list(v.minimized),
    hidden: list(v.hidden),
    maximized: isId(v.maximized) ? v.maximized : null,
  });
}

// ---------------------------------------------------------------------------
// edits (each returns a new, normalized model)

export function columnOf(m: DockModel, id: DockId): number {
  return m.columns.findIndex((c) => c.panels.includes(id));
}

const shown = (m: DockModel, id: DockId) => !m.hidden.includes(id);

export function isMinimized(m: DockModel, id: DockId): boolean {
  return m.minimized.includes(id);
}

export function setMinimized(m: DockModel, id: DockId, on: boolean): DockModel {
  // something always stays open: the last open panel can't be minimized
  if (on && !DOCK_IDS.some((p) => p !== id && shown(m, p) && !m.minimized.includes(p))) return m;
  const minimized = on ? [...new Set([...m.minimized, id])] : m.minimized.filter((p) => p !== id);
  // minimizing the maximized panel restores the layout first
  return normalizeDock({ ...m, minimized, maximized: on && m.maximized === id ? null : m.maximized });
}

/** Hide or show a panel. Showing also restores it from minimized, so it is actually seen. */
export function setHidden(m: DockModel, id: DockId, hide: boolean): DockModel {
  if (id === "stage" && hide) return m;
  const hidden = hide ? [...new Set([...m.hidden, id])] : m.hidden.filter((p) => p !== id);
  const minimized = hide ? m.minimized : m.minimized.filter((p) => p !== id);
  return normalizeDock({ ...m, hidden, minimized });
}

export function setMaximized(m: DockModel, id: DockId | null): DockModel {
  if (id && !shown(m, id)) return m;
  return normalizeDock({ ...m, maximized: id, minimized: id ? m.minimized.filter((p) => p !== id) : m.minimized });
}

export type DockTarget =
  /** into column `column` before the panel now at `index` (index = length: at the end) */
  | { column: number; index: number }
  /** a new column inserted at `newColumn` (0 = far left, columns.length = far right) */
  | { newColumn: number };

/** Move a panel. Targets are indices in the model as it is now (before the panel leaves its column). */
export function movePanel(m: DockModel, id: DockId, to: DockTarget): DockModel {
  const from = columnOf(m, id);
  if (from < 0) return m;
  const fromIndex = m.columns[from].panels.indexOf(id);
  const leaving = m.columns[from].panels.length === 1;
  const columns = m.columns.map((c) => ({ ...c, panels: c.panels.filter((p) => p !== id) }));

  if ("newColumn" in to) {
    // alone in its column and dropped right beside it: nothing changes
    if (leaving && (to.newColumn === from || to.newColumn === from + 1)) return m;
    const n = m.columns.length;
    const size = 1 / Math.max(2, n);
    const at = Math.max(0, Math.min(n, to.newColumn));
    columns.splice(at, 0, { size, panels: [id] });
  } else {
    const col = Math.max(0, Math.min(m.columns.length - 1, to.column));
    let index = Math.max(0, Math.min(m.columns[col].panels.length, to.index));
    if (col === from && index > fromIndex) index -= 1;
    columns[col].panels.splice(index, 0, id);
  }
  return normalizeDock({ ...m, columns, maximized: null });
}

export type DockDirection = "up" | "down" | "left" | "right" | "newLeft" | "newRight";

/** Where a keyboard / menu move would go, or null when it can't. */
export function moveTarget(m: DockModel, id: DockId, dir: DockDirection): DockTarget | null {
  const c = columnOf(m, id);
  if (c < 0) return null;
  const panels = m.columns[c].panels;
  const i = panels.indexOf(id);
  const alone = panels.length === 1;
  switch (dir) {
    case "up":
      return i > 0 ? { column: c, index: i - 1 } : null;
    case "down":
      return i < panels.length - 1 ? { column: c, index: i + 2 } : null;
    case "left":
      return c > 0 ? { column: c - 1, index: Math.min(i, m.columns[c - 1].panels.length) } : null;
    case "right":
      return c < m.columns.length - 1 ? { column: c + 1, index: Math.min(i, m.columns[c + 1].panels.length) } : null;
    case "newLeft":
      return alone ? null : { newColumn: c };
    case "newRight":
      return alone ? null : { newColumn: c + 1 };
  }
}

export function moveBy(m: DockModel, id: DockId, dir: DockDirection): DockModel {
  const t = moveTarget(m, id, dir);
  return t ? movePanel(m, id, t) : m;
}

/** Equal widths for the two columns on either side of separator `i` (between column i and i+1). */
export function evenColumns(m: DockModel, i: number): DockModel {
  const a = m.columns[i];
  const b = m.columns[i + 1];
  if (!a || !b) return m;
  const half = (a.size + b.size) / 2;
  return normalizeDock({ ...m, columns: m.columns.map((c, k) => (k === i || k === i + 1 ? { ...c, size: half } : c)) });
}

/** Equal heights for two panels. */
export function evenRows(m: DockModel, a: DockId, b: DockId): DockModel {
  const half = (m.heights[a] + m.heights[b]) / 2;
  return normalizeDock({ ...m, heights: { ...m.heights, [a]: half, [b]: half } });
}

// ---------------------------------------------------------------------------
// layout in px

export type PanelState = "open" | "strip" | "rail" | "hidden";

export interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  state: PanelState;
}

/**
 * A line that resizes. Dragging it pushes through: growing one side takes
 * room from the nearest item on the other side first, then the next, each
 * down to its minimum, so a panel can grow until everything else is at its
 * minimum. `value`, `min` and `max` are the line's position, px.
 */
interface Cascade {
  value: number;
  min: number;
  max: number;
  /** the items the line can push, in order, their sizes and minimums, px */
  sizes: number[];
  mins: number[];
  /** the line is after item k */
  k: number;
}

export interface ColumnSep extends Cascade {
  /** separator between model columns `left` and `right` */
  left: number;
  right: number;
  x: number;
  /** model indices of the open columns the line can push */
  columns: number[];
}

export interface RowSep extends Cascade {
  column: number;
  above: DockId;
  below: DockId;
  x: number;
  y: number;
  w: number;
  /** the open panels in the column the line can push */
  panels: DockId[];
}

/** New sizes after moving the line after item k by d px (see `Cascade`). */
export function cascade(sizes: readonly number[], mins: readonly number[], k: number, d: number): number[] {
  const out = [...sizes];
  if (d > 0) {
    let need = d;
    for (let i = k + 1; i < out.length && need > 0; i++) {
      const take = Math.min(need, Math.max(0, out[i] - mins[i]));
      out[i] -= take;
      need -= take;
    }
    out[k] += d - need;
  } else if (d < 0) {
    let need = -d;
    for (let i = k; i >= 0 && need > 0; i--) {
      const take = Math.min(need, Math.max(0, out[i] - mins[i]));
      out[i] -= take;
      need -= take;
    }
    out[k + 1] += -d - need;
  }
  return out;
}

function reach(sizes: number[], mins: number[], k: number, at: number) {
  let down = 0;
  for (let i = 0; i <= k; i++) down += Math.max(0, sizes[i] - mins[i]);
  let up = 0;
  for (let i = k + 1; i < sizes.length; i++) up += Math.max(0, sizes[i] - mins[i]);
  return { value: at, min: at - down, max: at + up };
}

export interface ColumnBox {
  /** index in the model */
  column: number;
  x: number;
  w: number;
  rail: boolean;
}

export interface DockLayout {
  rects: Record<DockId, PanelRect>;
  columns: ColumnBox[];
  colSeps: ColumnSep[];
  rowSeps: RowSep[];
}

/**
 * Sizes from shares: each gets its share of `total`, but no less than its
 * minimum; the room that takes comes from the others' room above their
 * minimums. When even the minimums don't fit, they shrink together.
 */
export function fitSizes(shares: number[], mins: number[], total: number): number[] {
  const n = shares.length;
  if (n === 0) return [];
  const room = Math.max(0, total);
  const minSum = mins.reduce((a, b) => a + b, 0);
  if (minSum >= room) return mins.map((m) => (minSum > 0 ? (m / minSum) * room : room / n));
  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  const out = shares.map((s) => (s / sum) * room);
  // a few passes: pin what is under its minimum, take the deficit from the rest
  for (let pass = 0; pass < n; pass++) {
    let deficit = 0;
    for (let i = 0; i < n; i++) {
      if (out[i] < mins[i]) {
        deficit += mins[i] - out[i];
        out[i] = mins[i];
      }
    }
    if (deficit <= 1e-6) break;
    const spare = out.map((v, i) => Math.max(0, v - mins[i]));
    const spareSum = spare.reduce((a, b) => a + b, 0);
    if (spareSum <= 0) break;
    for (let i = 0; i < n; i++) out[i] -= (spare[i] / spareSum) * deficit;
  }
  return out;
}

const HIDDEN: PanelRect = { x: 0, y: 0, w: 0, h: 0, state: "hidden" };

export function layoutDock(m: DockModel, box: { width: number; height: number }): DockLayout {
  const rects = Object.fromEntries(DOCK_IDS.map((id) => [id, HIDDEN])) as Record<DockId, PanelRect>;
  const W = Math.max(0, box.width);
  const H = Math.max(0, box.height);
  if (m.maximized) {
    rects[m.maximized] = { x: 0, y: 0, w: W, h: H, state: "open" };
    return { rects, columns: [], colSeps: [], rowSeps: [] };
  }

  const cols = m.columns
    .map((c, column) => ({ column, size: c.size, panels: c.panels.filter((p) => shown(m, p)) }))
    .filter((c) => c.panels.length > 0)
    .map((c) => ({ ...c, rail: c.panels.every((p) => m.minimized.includes(p)) }));

  const open = cols.filter((c) => !c.rail);
  const fixed = (cols.length - open.length) * RAIL + Math.max(0, cols.length - 1) * SEP;
  const minW = (c: (typeof cols)[number]) => Math.max(...c.panels.map((p) => (m.minimized.includes(p) ? 60 : DOCK_MIN[p].w)));
  const widths = fitSizes(
    open.map((c) => c.size),
    open.map(minW),
    W - fixed,
  );

  const columns: ColumnBox[] = [];
  const colSeps: ColumnSep[] = [];
  const rowSeps: RowSep[] = [];
  let x = 0;
  let k = 0;
  cols.forEach((c, ci) => {
    const w = c.rail ? RAIL : widths[k++];
    columns.push({ column: c.column, x, w, rail: c.rail });

    if (c.rail) {
      const n = c.panels.length;
      const tab = (H - (n - 1) * SEP) / n;
      c.panels.forEach((p, i) => (rects[p] = { x, y: i * (tab + SEP), w, h: tab, state: "rail" }));
    } else {
      const openPanels = c.panels.filter((p) => !m.minimized.includes(p));
      const strips = c.panels.length - openPanels.length;
      const room = H - strips * STRIP - (c.panels.length - 1) * SEP;
      const hs = fitSizes(
        openPanels.map((p) => m.heights[p]),
        openPanels.map((p) => DOCK_MIN[p].h),
        room,
      );
      const hOf = new Map(openPanels.map((p, i) => [p, hs[i]]));
      let y = 0;
      c.panels.forEach((p, i) => {
        const open = hOf.has(p);
        const h = open ? hOf.get(p)! : STRIP;
        rects[p] = { x, y, w, h, state: open ? "open" : "strip" };
        y += h + (i < c.panels.length - 1 ? SEP : 0);
      });
      // a line after each open panel but the last (strips between them move with it)
      const mins = openPanels.map((p) => Math.min(DOCK_MIN[p].h, hOf.get(p)!));
      for (let i = 0; i + 1 < openPanels.length; i++) {
        const a = openPanels[i];
        const ra = rects[a];
        rowSeps.push({
          column: c.column,
          above: a,
          below: openPanels[i + 1],
          x,
          y: ra.y + ra.h,
          w,
          panels: openPanels,
          sizes: hs,
          mins,
          k: i,
          ...reach(hs, mins, i, ra.y + ra.h),
        });
      }
    }

    const next = cols[ci + 1];
    if (next && !c.rail && !next.rail) {
      const mins = open.map((oc, i) => Math.min(minW(oc), widths[i]));
      colSeps.push({
        left: c.column,
        right: next.column,
        x: x + w,
        columns: open.map((oc) => oc.column),
        sizes: widths,
        mins,
        k: k - 1,
        ...reach(widths, mins, k - 1, x + w),
      });
    }
    x += w + SEP;
  });
  return { rects, columns, colSeps, rowSeps };
}

/** After dragging a column line to position `at`, px (columns beyond it give way in turn). */
export function resizeColumns(m: DockModel, sep: ColumnSep, at: number): DockModel {
  const next = cascade(sep.sizes, sep.mins, sep.k, Math.max(sep.min, Math.min(sep.max, at)) - sep.value);
  const size = new Map(sep.columns.map((c, i) => [c, Math.max(1, next[i])]));
  return normalizeDock({ ...m, columns: m.columns.map((c, i) => (size.has(i) ? { ...c, size: size.get(i)! } : c)) });
}

/** After dragging a line between panels to position `at`, px (panels beyond it give way in turn). */
export function resizeRows(m: DockModel, sep: RowSep, at: number): DockModel {
  const next = cascade(sep.sizes, sep.mins, sep.k, Math.max(sep.min, Math.min(sep.max, at)) - sep.value);
  const heights = { ...m.heights };
  sep.panels.forEach((p, i) => (heights[p] = Math.max(1, next[i])));
  return normalizeDock({ ...m, heights });
}

/** Where a panel dragged by its header would land, from the pointer (dock coordinates). */
export function dropTarget(m: DockModel, layout: DockLayout, dragged: DockId, px: number, py: number, width: number): { target: DockTarget; marker: { x: number; y: number; w: number; h: number } } | null {
  const EDGE = 28;
  const cols = layout.columns;
  if (cols.length === 0) return null;
  // far left / far right of the dock: a new outer column
  if (px < EDGE) return { target: { newColumn: 0 }, marker: { x: 0, y: 0, w: 6, h: Infinity } };
  if (px > width - EDGE) return { target: { newColumn: m.columns.length }, marker: { x: width - 6, y: 0, w: 6, h: Infinity } };
  const box = cols.find((c) => px >= c.x && px < c.x + c.w + SEP) ?? cols[cols.length - 1];
  // the inner edge of a column: a new column beside it
  if (!box.rail && box.w > EDGE * 4) {
    if (px < box.x + EDGE) return { target: { newColumn: box.column }, marker: { x: box.x, y: 0, w: 6, h: Infinity } };
    if (px > box.x + box.w - EDGE) return { target: { newColumn: box.column + 1 }, marker: { x: box.x + box.w - 6, y: 0, w: 6, h: Infinity } };
  }
  // otherwise above or below a panel in that column
  const panels = m.columns[box.column].panels.filter((p) => shown(m, p));
  for (const p of panels) {
    const r = layout.rects[p];
    if (py >= r.y && py < r.y + r.h + SEP) {
      const before = py < r.y + r.h / 2;
      const index = m.columns[box.column].panels.indexOf(p) + (before ? 0 : 1);
      if (p === dragged) return null;
      return { target: { column: box.column, index }, marker: { x: box.x, y: before ? r.y : r.y + r.h - 4, w: box.w, h: 4 } };
    }
  }
  const last = panels[panels.length - 1];
  const r = last ? layout.rects[last] : { y: 0, h: 0 };
  return { target: { column: box.column, index: m.columns[box.column].panels.length }, marker: { x: box.x, y: r.y + r.h - 4, w: box.w, h: 4 } };
}
