"use client";

import { memo, useMemo, useRef, useState } from "react";
import { ListFilter, SkipForward } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { CONFIDENCE_BANDS, UNCERTAIN_THRESHOLD, confidenceBand, markerPosition, type MeasureAlignment } from "@/shared/sync";
import { useProject } from "@/lib/store/project";
import { useSyncUi, type BandFilter, type MeasureSort } from "@/lib/store/sync-ui";
import { cx } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { Tooltip } from "@/components/ui/Tooltip";
import { barNumber } from "@/components/music/bars";
import { MarkerIcon } from "../markers/MarkerIcon";
import { markerAccessibleName } from "../markers/markerName";
import { useDisplayedMarkers, type DisplayedMarker } from "../markers/useDisplayedMarkers";
import { useSyncActions } from "../workspace/SyncActions";
import { textButton } from "../workspace/tools";
import { SidebarSection } from "./SidebarSection";

/** Bars sorted and filtered for the Measures list (confidence and order, owner). */
export function filterMeasures(
  auto: MeasureAlignment[],
  opts: { sort: MeasureSort; bands: Set<BandFilter>; from?: number | null; to?: number | null },
): MeasureAlignment[] {
  let list = auto.filter((a) => (opts.from == null || a.n >= opts.from) && (opts.to == null || a.n <= opts.to));
  if (opts.bands.size > 0) list = list.filter((a) => opts.bands.has(confidenceBand(a.confidence).id));
  if (opts.sort === "confidence") list = [...list].sort((a, b) => a.confidence - b.confidence || a.n - b.n);
  return list;
}

/** The next uncertain bar after `from` that has no marker (owner: skip bars with a marker). */
export function nextUncertain(auto: MeasureAlignment[], marked: Set<number>, from: number): number | null {
  const candidates = auto.filter((a) => a.confidence < UNCERTAIN_THRESHOLD && !marked.has(a.n));
  if (candidates.length === 0) return null;
  return (candidates.find((a) => a.n > from) ?? candidates[0]).n;
}

/**
 * Measures: every bar with its confidence (from the last sync) and markers.
 * Sort by order or confidence; the filters (confidence band, bar range) sit
 * behind "Filter" and open by themselves when one is set. Click a bar to jump
 * there. A grid: ↑/↓ rows, ←/→ cells, Home/End, Enter on a bar jumps, Enter
 * on a marker opens it.
 */
export function MeasuresSection({ infoMap, current }: { infoMap: InfoMap; current: number }) {
  const auto = useProject((s) => s.sync?.auto ?? EMPTY);
  const sort = useSyncUi((s) => s.measureSort);
  const bands = useSyncUi((s) => s.bands);
  const barFrom = useSyncUi((s) => s.barFrom);
  const barTo = useSyncUi((s) => s.barTo);
  const setUi = useSyncUi((s) => s.set);
  const { jumpTo } = useSyncActions();
  const { list: markers, bars: pendingSet } = useDisplayedMarkers();
  const byBar = useMemo(() => {
    const m = new Map<number, DisplayedMarker[]>();
    for (const d of markers) {
      const l = m.get(d.marker.measure) ?? [];
      l.push(d);
      m.set(d.marker.measure, l);
    }
    return m;
  }, [markers]);
  const marked = useMemo(() => new Set(markers.filter((d) => d.state !== "deleted").map((d) => d.marker.measure)), [markers]);
  const rows = useMemo(() => filterMeasures(auto, { sort, bands, from: barFrom, to: barTo }), [auto, sort, bands, barFrom, barTo]);
  const [active, setActive] = useState<{ row: number; cell: 0 | 1 }>({ row: 0, cell: 0 });
  const gridRef = useRef<HTMLDivElement>(null);
  const toCheck = auto.filter((a) => a.confidence < UNCERTAIN_THRESHOLD && !marked.has(a.n)).length;
  const filters = bands.size + (barFrom != null || barTo != null ? 1 : 0);
  const [filtersOpen, setFiltersOpen] = useState(filters > 0);

  const goNext = () => {
    const n = nextUncertain(auto, marked, current);
    if (n) jumpTo({ measure: n, position: 0 });
  };
  const rowCount = rows.length;
  const activeRow = Math.min(active.row, Math.max(0, rowCount - 1));
  const activate = (row: number, cell: 0 | 1) => {
    setActive({ row, cell });
    document.getElementById(`measure-row-${rows[row]?.n}-${cell}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <SidebarSection
      id="measures"
      title="Measures"
      summary={
        <>
          <span className="tnum">{infoMap.measures.length} bars</span> · <span className="tnum">{toCheck} to check</span>
        </>
      }
    >
      <div className="mb-1 flex flex-wrap items-center gap-1.5">
        <Segmented<MeasureSort>
          size="sm"
          ariaLabel="Sort measures"
          value={sort}
          onChange={(v) => setUi({ measureSort: v })}
          options={[
            { value: "order", label: "Order" },
            { value: "confidence", label: "Confidence" },
          ]}
        />
        <Tooltip label="Next uncertain bar without a marker (N)">
          <Button variant="secondary" size="sm" leading={<SkipForward size={12} />} onClick={goNext} disabled={toCheck === 0}>
            Next uncertain
          </Button>
        </Tooltip>
      </div>
      <button
        type="button"
        className="press -ml-1.5 mb-1 inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-[12px] text-ink-3 hover:bg-paper-3 hover:text-ink"
        aria-expanded={filtersOpen}
        aria-controls="measure-filters"
        onClick={() => setFiltersOpen((v) => !v)}
      >
        <ListFilter size={12} aria-hidden />
        Filter
        {filters > 0 && <span className="tnum text-ink">· {filters} on</span>}
      </button>
      {filtersOpen && (
        <div id="measure-filters" className="fade-in mb-2 flex flex-wrap items-center gap-1">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by confidence">
            {CONFIDENCE_BANDS.map((b) => {
              const on = bands.has(b.id);
              return (
                <Tooltip key={b.id} label={b.description}>
                  <button
                    type="button"
                    aria-pressed={on}
                    className={cx("press focus-round inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px]", on ? "bg-paper-4 text-ink" : "text-ink-3 hover:bg-paper-3 hover:text-ink")}
                    onClick={() => {
                      const next = new Set(bands);
                      if (on) next.delete(b.id);
                      else next.add(b.id);
                      setUi({ bands: next });
                    }}
                  >
                    <span className="h-2 w-2 rounded-[2px]" style={{ background: b.token }} aria-hidden />
                    {b.label}
                  </button>
                </Tooltip>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-3">
            Bars
            <input className={rangeField} inputMode="numeric" aria-label="From bar" placeholder="1" value={barFrom ?? ""} onChange={(e) => setUi({ barFrom: e.target.value ? Number(e.target.value) || null : null })} />
            –
            <input
              className={rangeField}
              inputMode="numeric"
              aria-label="To bar"
              placeholder={String(infoMap.measures.length)}
              value={barTo ?? ""}
              onChange={(e) => setUi({ barTo: e.target.value ? Number(e.target.value) || null : null })}
            />
          </label>
        </div>
      )}
      {rowCount === 0 ? (
        <p className="text-[12px] text-ink-3">
          No measures match.{" "}
          <button type="button" className={textButton} onClick={() => setUi({ bands: new Set(), barFrom: null, barTo: null })}>
            Clear filters
          </button>
        </p>
      ) : (
        <div
          ref={gridRef}
          role="grid"
          aria-label="Measures"
          aria-rowcount={rowCount}
          tabIndex={0}
          aria-activedescendant={rows[activeRow] ? `measure-row-${rows[activeRow].n}-${active.cell}` : undefined}
          data-local-keys="ArrowUp ArrowDown ArrowLeft ArrowRight Enter Home End"
          className="group/grid scroll-thin max-h-72 overflow-y-auto rounded-[var(--radius-xs)]"
          onKeyDown={(e) => {
            let handled = true;
            if (e.key === "ArrowDown") activate(Math.min(rowCount - 1, activeRow + 1), active.cell);
            else if (e.key === "ArrowUp") activate(Math.max(0, activeRow - 1), active.cell);
            else if (e.key === "ArrowRight") activate(activeRow, 1);
            else if (e.key === "ArrowLeft") activate(activeRow, 0);
            else if (e.key === "Home") activate(0, active.cell);
            else if (e.key === "End") activate(rowCount - 1, active.cell);
            else if (e.key === "Enter" || e.key === " ") {
              const r = rows[activeRow];
              if (!r) return;
              if (active.cell === 0) jumpTo({ measure: r.n, position: 0 });
              else document.querySelector<HTMLButtonElement>(`#measure-row-${r.n}-1 button`)?.click();
            } else handled = false;
            if (handled) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          {rows.map((a, i) => (
            <MeasureRow
              key={a.n}
              infoMap={infoMap}
              a={a}
              index={i}
              current={a.n === current}
              pending={pendingSet.has(a.n)}
              markers={byBar.get(a.n)}
              active={i === activeRow ? active.cell : null}
              onJump={() => {
                setActive({ row: i, cell: 0 });
                jumpTo({ measure: a.n, position: 0 });
              }}
              gridRef={gridRef}
            />
          ))}
        </div>
      )}
    </SidebarSection>
  );
}

const EMPTY: MeasureAlignment[] = [];

const rangeField = "tnum h-6 w-11 rounded-[var(--radius-xs)] border border-line bg-paper-2 px-1.5 text-ink placeholder:text-ink-4 transition-colors hover:border-line-strong focus:border-ink focus:outline-none";
/** the grid's active cell: outlined only while the grid has keyboard focus */
const activeCell = "group-focus-visible/grid:outline group-focus-visible/grid:outline-2 group-focus-visible/grid:-outline-offset-2 group-focus-visible/grid:outline-ink/60";

const MeasureRow = memo(function MeasureRow({
  infoMap,
  a,
  index,
  current,
  pending,
  markers,
  active,
  onJump,
  gridRef,
}: {
  infoMap: InfoMap;
  a: MeasureAlignment;
  index: number;
  current: boolean;
  pending: boolean;
  markers?: DisplayedMarker[];
  active: 0 | 1 | null;
  onJump: () => void;
  gridRef: React.RefObject<HTMLDivElement | null>;
}) {
  const band = confidenceBand(a.confidence);
  return (
    <div role="row" aria-rowindex={index + 1} className={cx("flex items-center rounded-[var(--radius-xs)]", current ? "bg-accent-soft" : "hover:bg-paper-3")}>
      <div
        role="gridcell"
        id={`measure-row-${a.n}-0`}
        aria-selected={active === 0}
        className={cx("flex flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2 py-1 text-[12px]", active === 0 && activeCell)}
        onClick={onJump}
        data-confidence={a.confidence}
        data-pending={pending ? "true" : undefined}
      >
        <span className="tnum min-w-[4.25rem] text-ink">Bar {barNumber(infoMap, a.n)}</span>
        {/* the band's word is in the legend under the confidence map; here its color and the number say it */}
        <span className="tnum inline-flex items-center gap-1.5 text-ink-3">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: band.token }} aria-hidden />
          <span className="min-w-[2.25rem]">{a.confidence}%</span>
          <span className="sr-only">{band.label}</span>
        </span>
        {pending && <span className="text-[11px] text-ink-3">pending</span>}
      </div>
      <div role="gridcell" id={`measure-row-${a.n}-1`} aria-selected={active === 1} className={cx("flex w-12 items-center justify-end gap-0.5 self-stretch rounded-[var(--radius-xs)] px-1.5", active === 1 && activeCell)}>
        {markers?.map((d) => (
          <MarkerIcon
            key={`${d.marker.id}:${d.state}`}
            id={d.marker.id}
            state={d.state}
            name={markerAccessibleName(infoMap, d.marker, d.state)}
            tabIndex={-1}
            onPress={(el) => useSyncUi.getState().openPopover(d.marker.id, gridRef.current ? { getBoundingClientRect: () => el.getBoundingClientRect() } : el)}
          />
        ))}
        {markers && markers.length > 0 && <span className="sr-only">{markers.length === 1 ? `has a marker${markerPosition(markers[0].marker) > 0 ? " inside the bar" : ""}` : `has ${markers.length} markers`}</span>}
      </div>
    </div>
  );
});
