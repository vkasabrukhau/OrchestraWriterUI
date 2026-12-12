"use client";

import { useState } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { markerPosition, sameMarkerSpot } from "@/shared/sync";
import { useProject } from "@/lib/store/project";
import { useSyncUi } from "@/lib/store/sync-ui";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx, formatTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { spotText } from "@/components/music/bars";
import { MarkerDetails } from "../markers/MarkerDetails";
import { MarkerIcon } from "../markers/MarkerIcon";
import { markerAccessibleName, markerTitle } from "../markers/markerName";
import { useDisplayedMarkers } from "../markers/useDisplayedMarkers";
import { useMarkerCommands } from "../markers/useMarkerCommands";
import { RUN_LOCK_REASON, useSyncActions } from "../workspace/SyncActions";
import { ToolButton, textButton } from "../workspace/tools";
import { SidebarSection } from "./SidebarSection";
import { useMarkerGuide } from "../guide/useMarkerGuide";

/** The rest of the empty list's hint, behind "How to place markers" (ADR 0048); the roll's key and the guide say it too. */
const MORE_WAYS = "Or drag a note's handle in the roll to where you hear it. Markers apply when you recompute.";

/**
 * Markers in recording order. Click one to see and edit it below the list:
 * rename, delete, jump to, edit its time and its note. Pending ones are
 * badged; a pending deletion stays listed (crossed out) until a recompute.
 * The header counts them.
 */

export function MarkersSection({ infoMap }: { infoMap: InfoMap }) {
  const sync = useProject((s) => s.sync);
  const selected = useSyncUi((s) => s.selected);
  const { list, pending } = useDisplayedMarkers();
  const cmd = useMarkerCommands();
  const { toTransport } = useProjectTiming();
  const { running } = useSyncActions();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = sync?.manual.find((m) => m.id === openId) ?? null;
  const selMarker = selected && sync ? sync.manual.find((m) => sameMarkerSpot(m, selected.measure, selected.position)) : undefined;

  const addAtSelection = () => {
    if (!selected) return useSyncUi.getState().announce("Select a note first.");
    const m = infoMap.measures[selected.measure - 1];
    if (!m) return;
    const r = cmd.add(selected.measure, toTransport(m.startTime + selected.position * m.duration), selected.position);
    if (r?.ok) setOpenId(r.id);
  };
  const unhonoured = list.filter((d) => d.unhonoured).length;

  const count = sync?.manual.length ?? 0;

  return (
    <SidebarSection
      id="markers"
      title="Markers"
      summary={
        <>
          <span className="tnum">
            {count} manual {count === 1 ? "marker" : "markers"}
          </span>
          {pending.length ? ` · ${pending.length} pending` : ""}
        </>
      }
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
        <span className="min-w-0 truncate text-ink-3">
          Selected: <span className="text-ink">{selected ? spotText(infoMap, selected.measure, selected.position, true) : "none"}</span>
        </span>
        {selMarker ? (
          <Button size="sm" variant="secondary" onClick={() => setOpenId(selMarker.id)}>
            Edit marker
          </Button>
        ) : (
          <Tooltip label={running ? RUN_LOCK_REASON : "Add a marker on the selected note (A)"}>
            <Button size="sm" variant="secondary" leading={<Plus size={12} />} onClick={addAtSelection} disabled={running || !selected}>
              Add marker
            </Button>
          </Tooltip>
        )}
      </div>
      {unhonoured > 0 && (
        <p className="mb-2 text-[12px] text-danger">
          {unhonoured} marker{unhonoured === 1 ? " is" : "s are"} too close to a neighbour to keep exactly. Move one of them.
        </p>
      )}
      {list.length === 0 ? (
        <p className="text-[12px] leading-relaxed text-ink-3">
          No markers yet. Right-click a note in the score to add one.{" "}
          <Tooltip label={MORE_WAYS}>
            <button type="button" className={textButton} aria-describedby="markers-more-ways" onClick={() => useMarkerGuide.getState().openReference()}>
              How to place markers
            </button>
          </Tooltip>
          <span id="markers-more-ways" className="sr-only">
            {MORE_WAYS}
          </span>
        </p>
      ) : (
        <ul className="scroll-thin max-h-56 overflow-y-auto" aria-label="Markers">
          {list.map((d) => {
            const m = d.marker;
            const isOpen = openId === m.id && d.state !== "deleted";
            return (
              <li
                key={`${m.id}:${d.state}`}
                className={cx("group/row flex items-center gap-1.5 rounded-[var(--radius-xs)] py-0.5 pl-1.5 pr-0.5 text-[12px]", isOpen ? "bg-accent-soft" : "hover:bg-paper-3", d.state === "deleted" && "text-ink-3")}
              >
                <MarkerIcon id={m.id} state={d.state} name={markerAccessibleName(infoMap, m, d.state)} onPress={(el) => useSyncUi.getState().openPopover(m.id, el)} />
                <button
                  type="button"
                  // the row is wide, so the name sinks under the hand, not the row
                  className={cx("min-w-0 flex-1 origin-left truncate py-0.5 text-left transition-transform duration-100 ease-out active:scale-[0.98]", d.state === "deleted" && "line-through")}
                  onClick={() => {
                    if (d.state === "deleted") return;
                    setOpenId(isOpen ? null : m.id);
                    useSyncUi.getState().select({ measure: m.measure, position: markerPosition(m) });
                  }}
                  aria-expanded={d.state === "deleted" ? undefined : isOpen}
                >
                  {markerTitle(infoMap, m)} <span className="tnum text-ink-3">· {formatTime(m.startSec, true)}</span>
                </button>
                {d.state === "pending" && <span className="rounded-full bg-paper-3 px-1.5 text-[10px] leading-4 text-ink-2 group-hover/row:bg-paper-4">pending</span>}
                {d.state === "deleted" && <span className="text-[10px]">Deleted: recompute to apply</span>}
                {d.unhonoured && <span className="rounded-full bg-paper-3 px-1.5 text-[10px] leading-4 text-danger">not kept exactly</span>}
                {d.state === "deleted" ? (
                  <ToolButton label={`Revert the deletion of ${markerTitle(infoMap, m)}`} tip="Revert the deletion" onClick={() => cmd.revert(m.id)} disabled={running}>
                    <RotateCcw size={12} />
                  </ToolButton>
                ) : (
                  <ToolButton
                    label={`Delete ${markerTitle(infoMap, m)}`}
                    tip="Delete"
                    tone="danger"
                    onClick={() => {
                      cmd.remove(m.id);
                      if (openId === m.id) setOpenId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Delete" || e.key === "Backspace") {
                        e.preventDefault();
                        cmd.remove(m.id);
                      }
                    }}
                    disabled={running}
                  >
                    <Trash2 size={12} />
                  </ToolButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* the open marker's row is tinted in the list above, so the details need no title of their own */}
      {open && (
        <div className="fade-in mt-2 border-t border-line pt-3">
          <MarkerDetails infoMap={infoMap} marker={open} onClose={() => setOpenId(null)} />
        </div>
      )}
    </SidebarSection>
  );
}
