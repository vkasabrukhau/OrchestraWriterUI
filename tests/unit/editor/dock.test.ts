import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOCK,
  DOCK_IDS,
  DOCK_MIN,
  RAIL,
  SEP,
  STRIP,
  dropTarget,
  evenColumns,
  guestOf,
  hostOf,
  placeBeside,
  resizeSide,
  unside,
  cascade,
  fitSizes,
  layoutDock,
  moveBy,
  movePanel,
  normalizeDock,
  parseDock,
  resizeColumns,
  resizeRows,
  setHidden,
  setMaximized,
  setMinimized,
  type DockModel,
} from "@/lib/editor/dock";

/** The Customize dock (ADR 0031): model, edits, stored layouts and the px layout. */

const BOX = { width: 1400, height: 800 };
const cols = (m: DockModel) => m.columns.map((c) => c.panels);
const everyOnce = (m: DockModel) => expect(m.columns.flatMap((c) => c.panels).sort()).toEqual([...DOCK_IDS].sort());

describe("normalizeDock / parseDock", () => {
  it("puts every panel in exactly once and drops empty columns", () => {
    const m = normalizeDock({ ...DEFAULT_DOCK, columns: [{ size: 1, panels: ["stage", "stage", "timeline"] }, { size: 1, panels: [] }] });
    everyOnce(m);
    // the empty column is gone, so missing panels join the one that is left
    expect(m.columns).toHaveLength(1);
    expect(m.columns[0].panels).toContain("playback");
    expect(m.columns[0].panels.filter((p) => p === "stage")).toHaveLength(1);
  });

  it("never hides the Stage; drops a maximized panel that is hidden", () => {
    const m = normalizeDock({ ...DEFAULT_DOCK, hidden: ["stage", "score"], maximized: "score" });
    expect(m.hidden).toEqual(["score"]);
    expect(m.maximized).toBeNull();
  });

  it("reads a stored layout and refuses what isn't one", () => {
    expect(parseDock(null)).toBeNull();
    expect(parseDock({ columns: "x" })).toBeNull();
    expect(parseDock({ columns: [{ panels: 3 }] })).toBeNull();
    const m = parseDock({ columns: [{ size: 2, panels: ["editor", "bogus"] }, { size: -1, panels: ["stage"] }], heights: { stage: "big" }, minimized: ["timeline", 7], hidden: ["stage"], maximized: "nope" })!;
    everyOnce(m);
    expect(m.columns[0].size).toBe(2);
    expect(m.columns[0].panels[0]).toBe("editor");
    expect(m.columns[1].size).toBe(0.25);
    expect(m.heights.stage).toBe(DEFAULT_DOCK.heights.stage);
    expect(m.minimized).toEqual(["timeline"]);
    expect(m.hidden).toEqual([]);
    expect(m.maximized).toBeNull();
  });

  it("round-trips through JSON", () => {
    const m = moveBy(DEFAULT_DOCK, "timeline", "newLeft");
    expect(parseDock(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });
});

describe("states", () => {
  it("minimize, restore; showing a hidden panel also un-minimizes it", () => {
    let m = setMinimized(DEFAULT_DOCK, "timeline", true);
    expect(m.minimized).toContain("timeline");
    m = setHidden(m, "timeline", true);
    m = setHidden(m, "timeline", false);
    expect(m.hidden).not.toContain("timeline");
    expect(m.minimized).not.toContain("timeline");
    expect(setHidden(DEFAULT_DOCK, "stage", true)).toBe(DEFAULT_DOCK);
  });

  it("the last open panel can't be minimized", () => {
    let m = DEFAULT_DOCK;
    for (const id of ["playback", "timeline", "editor"] as const) m = setMinimized(m, id, true);
    expect(setMinimized(m, "stage", true)).toBe(m);
  });

  it("maximize fills the dock and nothing else is laid out; minimizing it restores", () => {
    let m = setMaximized(DEFAULT_DOCK, "score");
    expect(m.minimized).not.toContain("score");
    const l = layoutDock(m, BOX);
    expect(l.rects.score).toEqual({ x: 0, y: 0, w: 1400, h: 800, state: "open" });
    expect(l.rects.stage.state).toBe("hidden");
    m = setMinimized(m, "score", true);
    expect(m.maximized).toBeNull();
    expect(setMaximized(setHidden(DEFAULT_DOCK, "score", true), "score").maximized).toBeNull();
  });
});

describe("movePanel / moveBy", () => {
  it("moves within a column (up and down)", () => {
    expect(cols(moveBy(DEFAULT_DOCK, "timeline", "up"))[0]).toEqual(["stage", "playback", "timeline", "score"]);
    expect(cols(moveBy(DEFAULT_DOCK, "stage", "down"))[0]).toEqual(["playback", "stage", "score", "timeline"]);
    expect(moveBy(DEFAULT_DOCK, "stage", "up")).toBe(DEFAULT_DOCK);
  });

  it("moves across columns; a column left empty disappears", () => {
    let m = moveBy(DEFAULT_DOCK, "editor", "left");
    expect(m.columns).toHaveLength(1);
    expect(m.columns[0].panels[0]).toBe("editor");
    everyOnce(m);
    m = moveBy(DEFAULT_DOCK, "score", "right");
    expect(cols(m)).toEqual([["stage", "playback", "timeline"], ["editor", "score"]]);
  });

  it("makes new columns on either side, not for a panel already alone", () => {
    const m = moveBy(DEFAULT_DOCK, "timeline", "newRight");
    expect(cols(m)).toEqual([["stage", "playback", "score"], ["timeline"], ["editor"]]);
    expect(moveBy(DEFAULT_DOCK, "editor", "newLeft")).toBe(DEFAULT_DOCK);
    expect(cols(movePanel(DEFAULT_DOCK, "editor", { newColumn: 0 }))).toEqual([["editor"], ["stage", "playback", "score", "timeline"]]);
  });

  it("drop targets count indices before the panel leaves (moving down past itself)", () => {
    // drop stage after playback: index 2 in the current list
    expect(cols(movePanel(DEFAULT_DOCK, "stage", { column: 0, index: 2 }))[0]).toEqual(["playback", "stage", "score", "timeline"]);
    // into the editor's column at the top
    expect(cols(movePanel(DEFAULT_DOCK, "stage", { column: 1, index: 0 }))[1]).toEqual(["stage", "editor"]);
  });

  it("a move always ends maximize", () => {
    expect(moveBy(setMaximized(DEFAULT_DOCK, "stage"), "timeline", "up").maximized).toBeNull();
  });
});

describe("fitSizes", () => {
  it("gives shares, but never less than a minimum", () => {
    expect(fitSizes([1, 1], [0, 0], 100)).toEqual([50, 50]);
    const out = fitSizes([0.95, 0.05], [10, 30], 100);
    expect(out[1]).toBeCloseTo(30);
    expect(out[0] + out[1]).toBeCloseTo(100);
  });
  it("shrinks minimums together when even they don't fit", () => {
    expect(fitSizes([1, 1], [100, 300], 200)).toEqual([50, 150]);
  });
});

describe("layoutDock", () => {
  it("fills the box exactly: columns, separators and panels", () => {
    const l = layoutDock(DEFAULT_DOCK, BOX);
    const [a, b] = l.columns;
    expect(a.x).toBe(0);
    expect(b.x).toBeCloseTo(a.w + SEP);
    expect(b.x + b.w).toBeCloseTo(BOX.width);
    // left column: stage, playback, score (strip), timeline
    expect(l.rects.score).toMatchObject({ state: "strip", h: STRIP });
    const t = l.rects.timeline;
    expect(t.y + t.h).toBeCloseTo(BOX.height);
    expect(l.rects.editor).toMatchObject({ y: 0, h: BOX.height, state: "open" });
    for (const id of ["stage", "playback", "timeline"] as const) expect(l.rects[id].h).toBeGreaterThanOrEqual(DOCK_MIN[id].h - 1e-6);
  });

  it("a column of minimized panels becomes a rail, and has no separators", () => {
    const m = setMinimized(DEFAULT_DOCK, "editor", true);
    const l = layoutDock(m, BOX);
    expect(l.columns[1]).toMatchObject({ rail: true, w: RAIL });
    expect(l.rects.editor.state).toBe("rail");
    expect(l.colSeps).toHaveLength(0);
    expect(l.columns[0].w).toBeCloseTo(BOX.width - RAIL - SEP);
  });

  it("hidden panels take no room", () => {
    const l = layoutDock(setHidden(DEFAULT_DOCK, "timeline", true), BOX);
    expect(l.rects.timeline.state).toBe("hidden");
    expect(l.rowSeps.map((s) => [s.above, s.below])).toEqual([["stage", "playback"]]);
  });

  it("a tiny window still lays out without negative sizes", () => {
    const l = layoutDock(DEFAULT_DOCK, { width: 200, height: 120 });
    for (const r of Object.values(l.rects)) {
      expect(r.w).toBeGreaterThanOrEqual(0);
      expect(r.h).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("resizing", () => {
  it("cascade pushes through to the next items, each down to its minimum, and back", () => {
    expect(cascade([100, 50, 100], [20, 20, 20], 0, 100)).toEqual([200, 20, 30]);
    expect(cascade([100, 50, 100], [20, 20, 20], 1, -200)).toEqual([20, 20, 210]);
    // more than there is room for: stops at the minimums
    expect(cascade([100, 50, 100], [20, 20, 20], 0, 1000)).toEqual([210, 20, 20]);
  });

  it("a column line moves; columns beyond give way", () => {
    const l = layoutDock(DEFAULT_DOCK, BOX);
    const sep = l.colSeps[0];
    const m = resizeColumns(DEFAULT_DOCK, sep, 1000);
    expect(layoutDock(m, BOX).columns[0].w).toBeCloseTo(1000, 0);
    // past the limit it stops at the other column's minimum
    const far = resizeColumns(DEFAULT_DOCK, sep, 5000);
    expect(layoutDock(far, BOX).columns[1].w).toBeCloseTo(DOCK_MIN.editor.w, 0);
    const e = evenColumns(m, 0);
    expect(e.columns[0].size).toBeCloseTo(e.columns[1].size);
  });

  it("the Stage can grow past a neighbour already at its minimum (the line pushes the panels below)", () => {
    const l = layoutDock(DEFAULT_DOCK, BOX);
    const sep = l.rowSeps.find((s) => s.above === "stage")!;
    const playback = l.rects.playback.h;
    const grown = layoutDock(resizeRows(DEFAULT_DOCK, sep, sep.value + 150), BOX);
    expect(grown.rects.stage.h).toBeCloseTo(l.rects.stage.h + 150, 0);
    expect(grown.rects.playback.h).toBeCloseTo(Math.max(DOCK_MIN.playback.h, playback - 150), 0);
    // as large as it gets: everything else at its minimum
    const huge = layoutDock(resizeRows(DEFAULT_DOCK, sep, sep.max), BOX);
    expect(huge.rects.timeline.h).toBeCloseTo(DOCK_MIN.timeline.h, 0);
    expect(huge.rects.playback.h).toBeCloseTo(DOCK_MIN.playback.h, 0);
  });
});

describe("dropTarget", () => {
  const l = layoutDock(DEFAULT_DOCK, BOX);
  it("far edges make outer columns", () => {
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", 5, 400, BOX.width)!.target).toEqual({ newColumn: 0 });
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", BOX.width - 5, 400, BOX.width)!.target).toEqual({ newColumn: 2 });
  });
  it("the inner edge of a column makes a column beside it", () => {
    const e = l.columns[1];
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", e.x + 10, 400, BOX.width)!.target).toEqual({ newColumn: 1 });
  });
  it("the upper half of a panel drops before it, the lower half after it", () => {
    const r = l.rects.stage;
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", r.x + r.w / 2, r.y + 10, BOX.width)!.target).toEqual({ column: 0, index: 0 });
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", r.x + r.w / 2, r.y + r.h - 10, BOX.width)!.target).toEqual({ column: 0, index: 1 });
    const ed = l.rects.editor;
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", ed.x + ed.w / 2, ed.y + ed.h - 10, BOX.width)!.target).toEqual({ column: 1, index: 1 });
  });
  it("over itself, nothing", () => {
    const r = l.rects.timeline;
    expect(dropTarget(DEFAULT_DOCK, l, "timeline", r.x + r.w / 2, r.y + 20, BOX.width)).toBeNull();
  });
});

describe("a panel beside another (side)", () => {
  const box = { width: 1600, height: 900 };
  const scoreBeside = () => placeBeside(setMinimized(DEFAULT_DOCK, "score", false), "score", "stage", "left");

  it("puts the score in the stage's row; the panels below keep the column's full width", () => {
    const m = scoreBeside();
    expect(hostOf(m, "score")).toBe("stage");
    expect(guestOf(m, "stage")).toBe("score");
    expect(m.columns[0].panels).toEqual(["stage", "playback", "timeline"]);
    const l = layoutDock(m, box);
    const col = l.columns[0];
    expect(l.rects.score.x).toBe(col.x);
    expect(l.rects.score.y).toBe(l.rects.stage.y);
    expect(l.rects.score.h).toBe(l.rects.stage.h);
    expect(l.rects.stage.x).toBe(l.rects.score.x + l.rects.score.w + SEP);
    expect(l.rects.stage.x + l.rects.stage.w).toBe(col.x + col.w);
    expect(l.rects.timeline.w).toBe(col.w);
    expect(l.rects.playback.w).toBe(col.w);
    expect(l.sideSeps).toHaveLength(1);
  });

  it("resizes the pair by the line between them, within both minimums", () => {
    const m = scoreBeside();
    const l = layoutDock(m, box);
    const sep = l.sideSeps[0];
    const wide = layoutDock(resizeSide(m, sep, sep.value + 200), box);
    expect(wide.rects.score.w).toBeCloseTo(l.rects.score.w + 200, 0);
    const huge = layoutDock(resizeSide(m, sep, 1e6), box);
    expect(huge.rects.stage.w).toBeGreaterThanOrEqual(DOCK_MIN.stage.w - 1);
  });

  it("goes back under its host when asked, when the host is minimized, and when moved elsewhere", () => {
    expect(unside(scoreBeside(), "score").columns[0].panels).toEqual(["stage", "score", "playback", "timeline"]);
    const min = setMinimized(scoreBeside(), "stage", true);
    expect(hostOf(min, "score")).toBeNull();
    expect(min.columns[0].panels).toEqual(["stage", "score", "playback", "timeline"]);
    const moved = movePanel(scoreBeside(), "score", { column: 1, index: 1 });
    expect(hostOf(moved, "score")).toBeNull();
    expect(moved.columns[1].panels).toEqual(["editor", "score"]);
  });

  it("survives a round trip through storage, and a broken pair is repaired", () => {
    const m = scoreBeside();
    expect(parseDock(JSON.parse(JSON.stringify(m)))).toEqual(m);
    const broken = parseDock({ ...JSON.parse(JSON.stringify(m)), side: { score: { host: "nope", edge: "left", share: 0.4 } } })!;
    expect(DOCK_IDS.every((id) => broken.columns.some((c) => c.panels.includes(id)))).toBe(true);
  });

  it("dropping on a panel's outer fifth puts the dragged panel beside it", () => {
    const m = setMinimized(DEFAULT_DOCK, "score", false);
    const l = layoutDock(m, box);
    const r = l.rects.stage;
    const left = dropTarget(m, l, "score", r.x + r.w * 0.1, r.y + r.h / 2, box.width);
    expect(left?.target).toEqual({ beside: "stage", edge: "left" });
    const middle = dropTarget(m, l, "score", r.x + r.w / 2, r.y + r.h / 4, box.width);
    expect(middle?.target).toEqual({ column: 0, index: 0 });
  });
});
