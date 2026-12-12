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
 * - A panel can sit beside another one (`side`): it shares that panel's row,
 *   on its left or right, so the panels above and below keep their width.
 *   It isn't in any column's stack. Minimizing or hiding the host puts it
 *   back in the column, under the host.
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

/** a panel placed beside another panel, in its row */
export interface DockSide {
  host: DockId;
  edge: "left" | "right";
  /** share of the row's width */
  share: number;
}

export interface DockModel {
  columns: DockColumn[];
  /** panels beside another panel, by the beside panel's id */
  side?: Partial<Record<DockId, DockSide>>;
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
  const hiddenIn = new Set<DockId>(m.hidden.filter((p) => isId(p) && p !== "stage"));
  const minimizedIn = new Set<DockId>(m.minimized.filter(isId));
  // valid pairs: a shown guest beside an open host in a column, one guest per host; the rest go back into a column
  const inColumns = new Set(m.columns.flatMap((c) => c.panels.filter(isId)));
  const side: Partial<Record<DockId, DockSide>> = {};
  const released: Array<{ guest: DockId; host: DockId }> = [];
  const hosted = new Set<DockId>();
  for (const [g, v] of Object.entries(m.side ?? {}) as Array<[DockId, DockSide | undefined]>) {
    if (!isId(g) || !v || !isId(v.host)) continue;
    const ok = v.host !== g && !hosted.has(v.host) && !(v.host in (m.side ?? {}) && m.side?.[v.host]) && inColumns.has(v.host) && !hiddenIn.has(v.host) && !minimizedIn.has(v.host) && !hiddenIn.has(g);
    if (ok) {
      hosted.add(v.host);
      side[g] = { host: v.host, edge: v.edge === "left" ? "left" : "right", share: Math.min(0.85, Math.max(0.15, typeof v.share === "number" && Number.isFinite(v.share) ? v.share : 0.4)) };
    } else released.push({ guest: g, host: v.host });
  }
  const seen = new Set<DockId>(Object.keys(side) as DockId[]);
  let columns = m.columns
    .map((c) => ({
      size: positive(c.size, 0.25),
      panels: c.panels.filter((p) => isId(p) && !seen.has(p) && (seen.add(p), true)),
    }))
    .filter((c) => c.panels.length > 0);
  // a guest whose pair broke goes under its host (or where the default puts it)
  for (const { guest, host } of released) {
    if (seen.has(guest)) continue;
    const c = columns.find((col) => col.panels.includes(host));
    if (!c) continue;
    c.panels.splice(c.panels.indexOf(host) + 1, 0, guest);
    seen.add(guest);
  }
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
  return { columns, ...(Object.keys(side).length ? { side } : {}), heights, minimized, hidden, maximized };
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
  const side: Partial<Record<DockId, DockSide>> = {};
  if (typeof v.side === "object" && v.side !== null) {
    for (const [g, x] of Object.entries(v.side as Record<string, unknown>)) {
      if (!isId(g) || typeof x !== "object" || x === null) continue;
      const e = x as Record<string, unknown>;
      if (isId(e.host)) side[g] = { host: e.host, edge: e.edge === "left" ? "left" : "right", share: typeof e.share === "number" ? e.share : 0.4 };
    }
  }
  return normalizeDock({
    columns,
    side,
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

/** The panel `id` sits beside, if it does. */
export function hostOf(m: DockModel, id: DockId): DockId | null {
  return m.side?.[id]?.host ?? null;
}

/** The panel beside `host`, if any. */
export function guestOf(m: DockModel, host: DockId): DockId | null {
  for (const [g, v] of Object.entries(m.side ?? {}) as Array<[DockId, DockSide | undefined]>) if (v?.host === host) return g;
  return null;
}

/** Put `id` beside `host`, on `edge`. A panel already there goes back under the host. */
export function placeBeside(m: DockModel, id: DockId, host: DockId, edge: "left" | "right"): DockModel {
  if (id === host || guestOf(m, id) || hostOf(m, host) || columnOf(m, host) < 0) return m;
  const old = guestOf(m, host);
  const side = { ...(m.side ?? {}) };
  delete side[id];
  if (old && old !== id) delete side[old];
  side[id] = { host, edge, share: m.side?.[id]?.share ?? 0.4 };
  const columns = m.columns.map((c) => {
    const panels = c.panels.filter((p) => p !== id);
    // the panel that was beside the host takes the moved panel's place under it
    if (old && old !== id && panels.includes(host)) panels.splice(panels.indexOf(host) + 1, 0, old);
    return { ...c, panels };
  });
  return normalizeDock({ ...m, columns, side, minimized: m.minimized.filter((p) => p !== id), maximized: null });
}

/** Take a panel from beside its host back into the host's column, under it. */
export function unside(m: DockModel, id: DockId): DockModel {
  const host = hostOf(m, id);
  if (!host) return m;
  const side = { ...(m.side ?? {}) };
  delete side[id];
  const columns = m.columns.map((c) => (c.panels.includes(host) ? { ...c, panels: [...c.panels.slice(0, c.panels.indexOf(host) + 1), id, ...c.panels.slice(c.panels.indexOf(host) + 1)] } : c));
  return normalizeDock({ ...m, columns, side });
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
  /** beside panel `host`, in its row, on `edge` */
  | { beside: DockId; edge: "left" | "right" }
  /** a new column inserted at `newColumn` (0 = far left, columns.length = far right) */
  | { newColumn: number };

/** Move a panel. Targets are indices in the model as it is now (before the panel leaves its column). */
export function movePanel(m: DockModel, id: DockId, to: DockTarget): DockModel {
  if ("beside" in to) return placeBeside(m, id, to.beside, to.edge);
  // a panel beside another one leaves the pair; it is in no column, so targets need no shifting
  const guest = hostOf(m, id) !== null;
  const side = { ...(m.side ?? {}) };
  delete side[id];
  const from = columnOf(m, id);
  if (from < 0 && !guest) return m;
  const fromIndex = from >= 0 ? m.columns[from].panels.indexOf(id) : -1;
  const leaving = from >= 0 && m.columns[from].panels.length === 1;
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
  return normalizeDock({ ...m, columns, side, maximized: null });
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

/** the line between a panel and the one beside it */
export interface SideSep {
  guest: DockId;
  host: DockId;
  edge: "left" | "right";
  x: number;
  y: number;
  h: number;
  /** the shared row, px */
  rowX: number;
  rowW: number;
  value: number;
  min: number;
  max: number;
}

export interface DockLayout {
  rects: Record<DockId, PanelRect>;
  columns: ColumnBox[];
  colSeps: ColumnSep[];
  rowSeps: RowSep[];
  sideSeps: SideSep[];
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
    return { rects, columns: [], colSeps: [], rowSeps: [], sideSeps: [] };
  }

  const cols = m.columns
    .map((c, column) => ({ column, size: c.size, panels: c.panels.filter((p) => shown(m, p)) }))
    .filter((c) => c.panels.length > 0)
    .map((c) => ({ ...c, rail: c.panels.every((p) => m.minimized.includes(p)) }));

  const open = cols.filter((c) => !c.rail);
  const fixed = (cols.length - open.length) * RAIL + Math.max(0, cols.length - 1) * SEP;
  const minW = (c: (typeof cols)[number]) =>
    Math.max(
      ...c.panels.map((p) => {
        if (m.minimized.includes(p)) return 60;
        const g = guestOf(m, p);
        return DOCK_MIN[p].w + (g ? SEP + (m.minimized.includes(g) ? RAIL : DOCK_MIN[g].w) : 0);
      }),
    );
  const widths = fitSizes(
    open.map((c) => c.size),
    open.map(minW),
    W - fixed,
  );

  const columns: ColumnBox[] = [];
  const colSeps: ColumnSep[] = [];
  const rowSeps: RowSep[] = [];
  const sideSeps: SideSep[] = [];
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
      // a panel beside an open one takes part of its row
      for (const p of openPanels) {
        const g = guestOf(m, p);
        if (!g) continue;
        const r = rects[p];
        const gMin = m.minimized.includes(g);
        const room = r.w - SEP;
        let gw = gMin ? RAIL : Math.round(m.side![g]!.share * room);
        if (!gMin) {
          const lo = Math.min(DOCK_MIN[g].w, room / 2);
          const hi = Math.max(lo, room - Math.min(DOCK_MIN[p].w, room / 2));
          gw = Math.max(lo, Math.min(hi, gw));
        }
        const edge = m.side![g]!.edge;
        const hostX = edge === "left" ? r.x + gw + SEP : r.x;
        const guestX = edge === "left" ? r.x : r.x + r.w - gw;
        rects[p] = { ...r, x: hostX, w: r.w - gw - SEP };
        rects[g] = { x: guestX, y: r.y, w: gw, h: r.h, state: gMin ? "rail" : "open" };
        if (!gMin) {
          const lo = Math.min(DOCK_MIN[g].w, room / 2);
          const hi = Math.max(lo, room - Math.min(DOCK_MIN[p].w, room / 2));
          const lineX = edge === "left" ? r.x + gw : r.x + r.w - gw - SEP;
          sideSeps.push({
            guest: g,
            host: p,
            edge,
            x: lineX,
            y: r.y,
            h: r.h,
            rowX: r.x,
            rowW: r.w,
            value: lineX,
            min: edge === "left" ? r.x + lo : r.x + r.w - SEP - hi,
            max: edge === "left" ? r.x + hi : r.x + r.w - SEP - lo,
          });
        }
      }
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
  return { rects, columns, colSeps, rowSeps, sideSeps };
}

/** After dragging the line between a panel and the one beside it to `at`, px. */
export function resizeSide(m: DockModel, sep: SideSep, at: number): DockModel {
  const x = Math.max(sep.min, Math.min(sep.max, at));
  const room = Math.max(1, sep.rowW - SEP);
  const gw = sep.edge === "left" ? x - sep.rowX : sep.rowX + sep.rowW - SEP - x;
  const cur = m.side?.[sep.guest];
  if (!cur) return m;
  return normalizeDock({ ...m, side: { ...m.side, [sep.guest]: { ...cur, share: gw / room } } });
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
  // over a panel beside another: no drop there
  for (const [g] of Object.entries(m.side ?? {}) as Array<[DockId, DockSide | undefined]>) {
    const r = layout.rects[g];
    if (r && r.state !== "hidden" && px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return null;
  }
  // otherwise above or below a panel in that column, or beside it (its outer fifths)
  const panels = m.columns[box.column].panels.filter((p) => shown(m, p));
  for (const p of panels) {
    const r = layout.rects[p];
    if (py >= r.y && py < r.y + r.h + SEP) {
      const zone = r.w * 0.2;
      const canBeside = p !== dragged && r.state === "open" && r.w >= 240 && r.h >= 60 && !guestOf(m, dragged) && !hostOf(m, p) && !(guestOf(m, p) && guestOf(m, p) !== dragged);
      if (canBeside && px < r.x + zone) return { target: { beside: p, edge: "left" }, marker: { x: r.x, y: r.y, w: 6, h: r.h } };
      if (canBeside && px > r.x + r.w - zone) return { target: { beside: p, edge: "right" }, marker: { x: r.x + r.w - 6, y: r.y, w: 6, h: r.h } };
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
