"use client";

import { beginDrag, endDrag } from "@/lib/editor/drag";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { ChevronDown, Maximize2, Minimize2, Minus, MoreHorizontal } from "lucide-react";
import {
  DOCK_IDS,
  DOCK_TITLES,
  STRIP,
  dropTarget,
  evenColumns,
  evenRows,
  guestOf,
  hostOf,
  layoutDock,
  moveBy,
  movePanel,
  moveTarget,
  resizeColumns,
  resizeRows,
  resizeSide,
  placeBeside,
  setHidden,
  unside,
  setMaximized,
  setMinimized,
  type DockId,
  type DockLayout,
  type DockModel,
  type DockTarget,
} from "@/lib/editor/dock";
import { cx } from "@/lib/utils/format";
import { Splitter } from "@/components/ui/Splitter";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { ToolButton } from "./parts";

/** px of pointer travel before a press on a header becomes a move */
const MOVE_SLOP = 5;

/** heights in the stacked (narrow window) layout */
const NARROW_HEIGHT: Record<DockId, string> = {
  stage: "min(56vw, 70vh)",
  playback: "auto",
  score: "320px",
  timeline: "280px",
  editor: "auto",
};

/**
 * The Customize editor's panels (ADR 0031). Each panel has a slim header:
 * drag it to move the panel (a marker shows where it lands), double-click it
 * to maximize, and use its buttons to minimize, maximize or open the ⋯ menu
 * (move, hide, reset). The lines between panels and columns resize them.
 *
 * The chrome stays quiet (ADR 0048): a header is its panel's name; its
 * buttons show while the pointer is over the panel or the focus is in the
 * header (always where there is no hover, and on a minimized panel).
 *
 * Panels are absolutely positioned and keyed by id, so moving or resizing
 * one never remounts it. Bodies are elements from the page: a live resize
 * re-renders the dock only. Below `lg` the open panels stack in column order.
 */
export function Dock({
  dock,
  bodies,
  onChange,
  onReset,
  className,
}: {
  dock: DockModel;
  bodies: Record<DockId, ReactNode>;
  onChange: (dock: DockModel) => void;
  onReset: () => void;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const box = useSize(rootRef);
  const wide = useWide();
  const [live, setLive] = useState<DockModel | null>(null);
  const [moving, setMoving] = useState<{ id: DockId; x: number; y: number; drop: ReturnType<typeof dropTarget> } | null>(null);
  const model = live ?? dock;
  const layout = layoutDock(model, box);
  const ready = box.width > 0 && box.height > 0;
  const narrow = !wide;

  const startMove = (id: DockId) => (e: ReactPointerEvent) => {
    if (e.button !== 0 || narrow) return;
    if ((e.target as HTMLElement).closest("button, [role=menuitem]")) return;
    const root = rootRef.current;
    if (!root) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let active = false;
    let cancelled = false;
    let token = 0;
    let last: ReturnType<typeof dropTarget> = null;
    const at = (ev: PointerEvent) => {
      const r = root.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const move = (ev: PointerEvent) => {
      if (cancelled || (!active && Math.hypot(ev.clientX - sx, ev.clientY - sy) < MOVE_SLOP)) return;
      if (!active) {
        // Esc (or ⌘Z) cancels the move, through the editor's one Esc handler
        token = beginDrag({
          cancel: () => {
            cancelled = true;
            last = null;
            document.documentElement.classList.remove("dock-moving");
            setMoving(null);
          },
        });
      }
      active = true;
      document.documentElement.classList.add("dock-moving");
      const p = at(ev);
      last = dropTarget(dock, layoutDock(dock, box), id, p.x, p.y, box.width);
      setMoving({ id, x: p.x, y: p.y, drop: last });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      endDrag(token);
      document.documentElement.classList.remove("dock-moving");
      setMoving((m) => {
        // cancelled with Esc: m is null
        if (m && active && last) onChange(movePanel(dock, id, last.target));
        return null;
      });
    };
    const cancel = () => {
      last = null;
      up();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
  };

  const panel = (id: DockId) => {
    const r = layout.rects[id];
    const hiddenByUser = dock.hidden.includes(id);
    const minimized = model.minimized.includes(id);
    // a maximized panel covers the others: they stay mounted (the stage keeps its context) but aren't shown
    const covered = Boolean(model.maximized && model.maximized !== id && !hiddenByUser && !minimized);
    if (hiddenByUser || (!covered && r.state === "hidden" && !narrow)) return null;
    const title = DOCK_TITLES[id];
    const maximized = model.maximized === id;
    const style: CSSProperties = narrow
      ? { height: minimized ? STRIP : NARROW_HEIGHT[id] }
      : { position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, display: covered ? "none" : undefined };

    if (!narrow && r.state === "rail") {
      return (
        <div key={id} style={style} className="bg-paper">
          <button
            type="button"
            onClick={() => onChange(setMinimized(dock, id, false))}
            title={`Restore ${title}`}
            aria-label={`Restore ${title}`}
            className="group/rail flex h-full w-full items-start justify-center pt-2.5 text-[12px] font-medium text-ink-3 transition-colors hover:bg-paper-3 hover:text-ink"
          >
            <span className="transition-transform duration-100 ease-out [writing-mode:vertical-rl] group-active/rail:scale-95">{title}</span>
          </button>
        </div>
      );
    }

    return (
      <div
        key={id}
        id={`panel-${id}`}
        role="group"
        aria-label={`${title} panel`}
        style={style}
        className={cx("group/panel flex min-h-0 min-w-0 flex-col overflow-hidden bg-paper", narrow && "relative shrink-0 border-b border-line", moving?.id === id && "opacity-60")}
      >
        <PanelHeader
          id={id}
          title={title}
          minimized={minimized}
          maximized={maximized}
          canHide={id !== "stage"}
          narrow={narrow}
          dock={dock}
          onPointerDown={startMove(id)}
          onChange={onChange}
          onReset={onReset}
        />
        {!minimized && <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">{bodies[id]}</div>}
      </div>
    );
  };

  // stacked: column order, top to bottom, a panel beside another right after it
  const order = narrow
    ? dock.columns.flatMap((c) =>
        c.panels.flatMap((p) => {
          const g = guestOf(dock, p);
          return g ? (dock.side?.[g]?.edge === "left" ? [g, p] : [p, g]) : [p];
        }),
      )
    : DOCK_IDS;

  return (
    <div
      ref={rootRef}
      className={cx(narrow ? "flex min-h-0 flex-1 flex-col overflow-y-auto" : "relative min-h-0 flex-1 overflow-hidden bg-line", className)}
      data-dock
    >
      {(ready || narrow) && order.map((id) => panel(id))}
      {ready && !narrow && !model.maximized && <Separators layout={layout} base={layoutDock(dock, box)} dock={dock} setLive={setLive} onChange={onChange} height={box.height} />}
      {moving?.drop && <DropMarker drop={moving.drop} height={box.height} />}
      {moving && (
        <div className="pointer-events-none absolute z-40 rounded-[var(--radius-sm)] bg-ink px-2 py-1 text-[12px] font-medium text-paper shadow-md" style={{ left: moving.x + 12, top: moving.y + 12 }}>
          {DOCK_TITLES[moving.id]}
          {moving.drop ? "" : " · can't drop here"}
        </div>
      )}
    </div>
  );
}

function PanelHeader({
  id,
  title,
  minimized,
  maximized,
  canHide,
  narrow,
  dock,
  onPointerDown,
  onChange,
  onReset,
}: {
  id: DockId;
  title: string;
  minimized: boolean;
  maximized: boolean;
  canHide: boolean;
  narrow: boolean;
  dock: DockModel;
  onPointerDown: (e: ReactPointerEvent) => void;
  onChange: (d: DockModel) => void;
  onReset: () => void;
}) {
  const can = (dir: Parameters<typeof moveTarget>[2]) => moveTarget(dock, id, dir) !== null;
  // a panel with one beside it can't itself go beside; the Stage must be open to share its row
  const canBesideStage = !guestOf(dock, id) && !dock.minimized.includes("stage");
  // on the name, not the whole header: the buttons have tooltips of their own
  const hint = narrow ? undefined : `${title}: drag to move, double-click to ${maximized ? "restore" : "maximize"}`;
  return (
    <div
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => {
        if (narrow || (e.target as HTMLElement).closest("button")) return;
        onChange(maximized ? setMaximized(dock, null) : setMaximized(dock, id));
      }}
      className={cx(
        "group/header flex shrink-0 select-none items-center gap-1 bg-paper pl-2.5 pr-1 text-[12px] font-medium text-ink-3 transition-colors",
        !narrow && "cursor-grab hover:bg-paper-3/60 active:cursor-grabbing",
      )}
      style={{ height: STRIP }}
      data-dock-header={id}
    >
      {minimized ? (
        <button
          type="button"
          onClick={() => onChange(setMinimized(dock, id, false))}
          title={hint}
          className="min-w-0 flex-1 self-stretch truncate text-left transition-colors hover:text-ink"
          aria-label={`Restore ${title}`}
        >
          {title}
        </button>
      ) : (
        <span title={hint} className="flex min-w-0 flex-1 items-center self-stretch">
          <span className="truncate">{title}</span>
        </span>
      )}
      <span
        className={cx(
          "flex shrink-0 items-center gap-0.5",
          !minimized &&
            "opacity-0 transition-opacity duration-150 group-hover/panel:opacity-100 group-focus-within/header:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      >
        <ToolButton size="xs" label={minimized ? `Restore ${title}` : `Minimize ${title}`} tip={minimized ? "Restore" : "Minimize"} quiet onClick={() => onChange(setMinimized(dock, id, !minimized))}>
          {minimized ? <ChevronDown size={12} aria-hidden /> : <Minus size={12} aria-hidden />}
        </ToolButton>
        {!narrow && (
          <ToolButton
            size="xs"
            label={maximized ? `Restore the layout` : `Maximize ${title}`}
            tip={maximized ? "Restore the layout" : "Maximize"}
            pressed={maximized}
            quiet
            onClick={() => onChange(maximized ? setMaximized(dock, null) : setMaximized(dock, id))}
          >
            {maximized ? <Minimize2 size={11} aria-hidden /> : <Maximize2 size={11} aria-hidden />}
          </ToolButton>
        )}
        <Menu
          ariaLabel={`${title} panel`}
          trigger={
            <ToolButton size="xs" label={`${title} panel options`} tip="Move, hide, reset" quiet className="data-[state=open]:bg-accent-soft data-[state=open]:text-ink">
              <MoreHorizontal size={12} aria-hidden />
            </ToolButton>
          }
        >
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "up"))} disabled={!can("up")}>
            Move up
          </MenuItem>
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "down"))} disabled={!can("down")}>
            Move down
          </MenuItem>
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "left"))} disabled={!can("left")}>
            Move to the column on the left
          </MenuItem>
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "right"))} disabled={!can("right")}>
            Move to the column on the right
          </MenuItem>
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "newLeft"))} disabled={!can("newLeft")}>
            New column on the left
          </MenuItem>
          <MenuItem onSelect={() => onChange(moveBy(dock, id, "newRight"))} disabled={!can("newRight")}>
            New column on the right
          </MenuItem>
          <MenuSeparator />
          {hostOf(dock, id) ? (
            <MenuItem onSelect={() => onChange(unside(dock, id))}>Back into the column, under {DOCK_TITLES[hostOf(dock, id)!]}</MenuItem>
          ) : (
            id !== "stage" && (
              <>
                <MenuItem onSelect={() => onChange(placeBeside(dock, id, "stage", "left"))} disabled={!canBesideStage}>
                  Beside the Stage, on the left
                </MenuItem>
                <MenuItem onSelect={() => onChange(placeBeside(dock, id, "stage", "right"))} disabled={!canBesideStage}>
                  Beside the Stage, on the right
                </MenuItem>
              </>
            )
          )}
          <MenuSeparator />
          <MenuItem onSelect={() => onChange(setMinimized(dock, id, !minimized))}>{minimized ? "Restore" : "Minimize"}</MenuItem>
          {!narrow && <MenuItem onSelect={() => onChange(maximized ? setMaximized(dock, null) : setMaximized(dock, id))}>{maximized ? "Restore the layout" : "Maximize"}</MenuItem>}
          {canHide && <MenuItem onSelect={() => onChange(setHidden(dock, id, true))}>Hide (View menu brings it back)</MenuItem>}
          <MenuSeparator />
          <MenuItem onSelect={onReset}>Reset layout</MenuItem>
        </Menu>
      </span>
    </div>
  );
}

function Separators({
  layout,
  base,
  dock,
  setLive,
  onChange,
  height,
}: {
  /** drawn where the live layout puts them; the resize math uses the layout from before the drag (`base`) */
  layout: DockLayout;
  base: DockLayout;
  dock: DockModel;
  setLive: (d: DockModel | null) => void;
  onChange: (d: DockModel) => void;
  height: number;
}) {
  return (
    <>
      {layout.colSeps.map((shown) => {
        const s = base.colSeps.find((b) => b.left === shown.left && b.right === shown.right) ?? shown;
        return (
        <div key={`c${s.left}-${s.right}`} className="absolute z-20" style={{ left: shown.x - 3, top: 0, width: 7, height }}>
          <Splitter
            orientation="vertical"
            value={s.value}
            min={s.min}
            max={s.max}
            onLive={(px) => setLive(resizeColumns(dock, s, px))}
            onCommit={(px) => {
              setLive(null);
              onChange(resizeColumns(dock, s, px));
            }}
            onReset={() => {
              setLive(null);
              onChange(evenColumns(dock, s.left));
            }}
            label={`Resize between ${columnName(dock, s.left)} and ${columnName(dock, s.right)}`}
            className="left-0"
          />
        </div>
        );
      })}
      {layout.sideSeps.map((shown) => {
        const s = base.sideSeps.find((b) => b.guest === shown.guest) ?? shown;
        return (
          <div key={`s${s.guest}`} className="absolute z-20" style={{ left: shown.x - 3, top: shown.y, width: 7, height: shown.h }}>
            <Splitter
              orientation="vertical"
              value={s.value}
              min={s.min}
              max={s.max}
              onLive={(px) => setLive(resizeSide(dock, s, px))}
              onCommit={(px) => {
                setLive(null);
                onChange(resizeSide(dock, s, px));
              }}
              onReset={() => {
                setLive(null);
                const cur = dock.side?.[s.guest];
                if (cur) onChange({ ...dock, side: { ...dock.side, [s.guest]: { ...cur, share: 0.5 } } });
              }}
              label={`Resize between ${DOCK_TITLES[s.host]} and ${DOCK_TITLES[s.guest]}`}
              controls={`panel-${s.guest}`}
              className="left-0"
            />
          </div>
        );
      })}
      {layout.rowSeps.map((shown) => {
        const s = base.rowSeps.find((b) => b.above === shown.above && b.below === shown.below) ?? shown;
        return (
        <div key={`r${s.above}-${s.below}`} className="absolute z-20" style={{ left: shown.x, top: shown.y - 3, width: shown.w, height: 7 }}>
          <Splitter
            orientation="horizontal"
            value={s.value}
            min={s.min}
            max={s.max}
            onLive={(px) => setLive(resizeRows(dock, s, px))}
            onCommit={(px) => {
              setLive(null);
              onChange(resizeRows(dock, s, px));
            }}
            onReset={() => {
              setLive(null);
              onChange(evenRows(dock, s.above, s.below));
            }}
            label={`Resize between ${DOCK_TITLES[s.above]} and ${DOCK_TITLES[s.below]}`}
            controls={`panel-${s.above}`}
            className="top-0"
          />
        </div>
        );
      })}
    </>
  );
}

function columnName(dock: DockModel, i: number) {
  const names = (dock.columns[i]?.panels ?? []).filter((p) => !dock.hidden.includes(p)).map((p) => DOCK_TITLES[p]);
  return names.length > 1 ? `the ${names.join(", ")} column` : (names[0] ?? "");
}

function DropMarker({ drop, height }: { drop: NonNullable<ReturnType<typeof dropTarget>>; height: number }) {
  const m = drop.marker;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-30 rounded-full bg-mark shadow-[0_0_0_3px_var(--mark-soft)]"
      style={{ left: m.x, top: m.y, width: m.w, height: Number.isFinite(m.h) ? m.h : height }}
    />
  );
}

/** The element's size, kept current with a ResizeObserver (0 × 0 before the first measure). */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setBox((b) => (b.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** lg and up: the dock; below it, panels stack */
function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

export type { DockTarget };
