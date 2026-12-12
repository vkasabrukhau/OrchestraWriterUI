"use client";

import { useState } from "react";
import { Crosshair, RefreshCw, RotateCcw, Trash2, Navigation, ChevronLeft, ChevronRight } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { appliedOf, confidenceBand, markerBounds, markerPosition, pendingOf, type ManualMarker } from "@/shared/sync";
import { barOnsets } from "@/lib/score/stamps";
import { resolveGoTo } from "@/lib/score/navigation";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { mergedAlignment } from "@/lib/store/useProjectTiming";
import { cx, formatTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Collapsible } from "@/components/ui/Collapsible";
import { Tooltip } from "@/components/ui/Tooltip";
import { spotText } from "@/components/music/bars";
import { MarkerGlyph } from "./MarkerIcon";
import { useMarkerCommands } from "./useMarkerCommands";
import { markerTitle, pendingRanges, recomputeLabel } from "./markerName";
import { RUN_LOCK_REASON, useSyncActions } from "../workspace/SyncActions";
import { ToolButton, compactField } from "../workspace/tools";

const NUDGES_MS = [-100, -10, 10, 100];

/** Parse "83456", "83.456 s" is not supported; "1:23.456" or plain milliseconds. */
export function parseTimeField(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const ms = Number(t);
  return Number.isFinite(ms) ? ms / 1000 : null;
}

/**
 * Everything about one marker: its time, note, name, status (applied or
 * pending) and actions. Edits make it pending; nothing audible changes until
 * a recompute (ADR 0018). The time comes first because it is what gets
 * edited: nudge buttons by default, exact milliseconds and "Move to bar"
 * under Advanced. It is as wide as its parent (the sidebar, the popover).
 */
export function MarkerDetails({ infoMap, marker, onClose }: { infoMap: InfoMap; marker: ManualMarker; onClose?: () => void }) {
  const sync = useProject((s) => s.sync)!;
  const cmd = useMarkerCommands();
  const { recompute, running, jumpTo, durationSec } = useSyncActions();
  const [name, setName] = useState(marker.label ?? "");
  const [nameFor, setNameFor] = useState(marker.id);
  const [timeField, setTimeField] = useState("");
  const [barField, setBarField] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (nameFor !== marker.id) {
    setNameFor(marker.id);
    setName(marker.label ?? "");
    setError(null);
  }

  const applied = appliedOf(sync);
  const pendingItem = pendingOf(sync.manual, applied).find((p) => p.id === marker.id);
  const merged = mergedAlignment(sync);
  const unhonoured = merged.unhonoured.includes(marker.id);
  const position = markerPosition(marker);
  const auto = sync.auto.find((a) => a.n === marker.measure);
  const conf = auto?.confidence ?? 0;
  const band = confidenceBand(conf);
  const where = spotText(infoMap, marker.measure, position, true);
  const landing = (() => {
    const a = merged.aligned[marker.measure - 1];
    if (!a) return null;
    const next = merged.aligned[marker.measure];
    return a.startSec + position * ((next?.startSec ?? a.startSec) - a.startSec);
  })();
  const ranges = pendingItem ? pendingRanges([pendingItem], infoMap.measures.length) : [];

  const report = (r: ReturnType<typeof cmd.update>) => setError(r && !r.ok ? r.message : null);
  const moveTo = (startSec: number) => report(cmd.update(marker.id, { startSec }, "Marker moved"));
  const bounds = markerBounds(sync.auto, sync.manual, { measure: marker.measure, position }, { excludeId: marker.id, durationSec: durationSec || Infinity });

  const stepNote = (dir: -1 | 1) => {
    const onsets = barOnsets(infoMap, marker.measure);
    const i = onsets.findIndex((o) => Math.abs(o - position) < 1e-6);
    let measure = marker.measure;
    let pos: number | undefined;
    if (dir > 0 && i + 1 < onsets.length) pos = onsets[i + 1];
    else if (dir < 0 && i > 0) pos = onsets[i - 1];
    else {
      measure = marker.measure + dir;
      if (measure < 1 || measure > infoMap.measures.length) return;
      const list = barOnsets(infoMap, measure);
      pos = dir > 0 ? list[0] : list[list.length - 1];
    }
    report(cmd.update(marker.id, { measure, position: pos ?? 0 }, "Marker moved to another note"));
  };

  const disabled = running;
  return (
    <div className="space-y-3 text-[13px]" aria-label={`Marker details: ${markerTitle(infoMap, marker)}`}>
      <div>
        <p className="flex items-baseline justify-between gap-2 text-[11px] text-ink-3">
          Time in the recording <span className="tnum text-[15px] font-medium text-ink">{formatTime(marker.startSec, true)}</span>
        </p>
        <div className="mt-1.5 grid grid-cols-4 gap-1" role="group" aria-label="Nudge the marker">
          {NUDGES_MS.map((ms) => (
            <button
              key={ms}
              type="button"
              className="press focus-round tnum h-8 min-w-0 rounded-full bg-paper-3 text-[12px] font-medium text-ink hover:bg-paper-4 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => moveTo(marker.startSec + ms / 1000)}
              disabled={disabled}
            >
              {ms > 0 ? `+${ms}` : ms} ms
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" className="mt-1.5 w-full" leading={<Crosshair size={13} />} onClick={() => moveTo(usePlayback.getState().time)} disabled={disabled}>
          Set to playhead
        </Button>
      </div>

      <div className="flex items-center gap-1">
        <p className="w-10 shrink-0 text-[11px] text-ink-3">Note</p>
        <ToolButton label="Previous note" size="md" onClick={() => stepNote(-1)} disabled={disabled}>
          <ChevronLeft size={14} />
        </ToolButton>
        <span className="tnum min-w-0 flex-1 truncate text-center text-ink">{where}</span>
        <ToolButton label="Next note" size="md" onClick={() => stepNote(1)} disabled={disabled}>
          <ChevronRight size={14} />
        </ToolButton>
      </div>

      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if ((marker.label ?? "") !== name.trim()) cmd.rename(marker.id, name);
        }}
      >
        <label className="w-10 shrink-0 text-[11px] text-ink-3" htmlFor={`mk-name-${marker.id}`}>
          Name
        </label>
        <input
          id={`mk-name-${marker.id}`}
          value={name}
          placeholder={where}
          maxLength={120}
          disabled={disabled}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if ((marker.label ?? "") !== name.trim()) cmd.rename(marker.id, name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && name !== (marker.label ?? "")) {
              e.stopPropagation();
              setName(marker.label ?? "");
            }
          }}
          className={cx(compactField, "flex-1")}
        />
      </form>

      <Collapsible open={advanced} onOpenChange={setAdvanced} trigger="Advanced" triggerClassName="text-[12px] text-ink-3" contentClassName="space-y-1.5 pb-1">
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const t = parseTimeField(timeField);
            if (t === null) return setError("Enter a time as milliseconds or m:ss.mmm.");
            moveTo(t);
            setTimeField("");
          }}
        >
          <input
            value={timeField}
            onChange={(e) => setTimeField(e.target.value)}
            placeholder={String(Math.round(marker.startSec * 1000))}
            className={cx(compactField, "tnum flex-1")}
            aria-label="Time in the recording (ms or m:ss.mmm)"
            disabled={disabled}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={disabled}>
            Set
          </Button>
        </form>
        {Number.isFinite(bounds.high) && bounds.high >= bounds.low && (
          <p className="text-[11px] text-ink-3">
            Between {formatTime(bounds.low, true)} and {formatTime(bounds.high, true)}
          </p>
        )}
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const g = resolveGoTo(barField, infoMap, marker.measure, durationSec);
            if (g.kind !== "bar") {
              setError(g.kind === "error" ? g.message : "Enter a bar number or a rehearsal mark.");
              return;
            }
            report(cmd.update(marker.id, { measure: g.measure, position: 0 }, "Marker moved to another bar"));
            setBarField("");
          }}
        >
          <input value={barField} onChange={(e) => setBarField(e.target.value)} placeholder="Move to bar…" className={cx(compactField, "flex-1")} aria-label="Move the marker to bar" disabled={disabled} />
          <Button type="submit" variant="secondary" size="sm" disabled={disabled}>
            Move
          </Button>
        </form>
      </Collapsible>

      <div className="space-y-1 border-t border-line pt-3 text-[12px]" aria-live="polite">
        <p className="flex items-start gap-2 text-ink">
          <span className="mt-px shrink-0">
            <MarkerGlyph state={pendingItem ? "pending" : "applied"} size={11} />
          </span>
          {pendingItem ? (
            <span>
              <span className="font-medium">Pending:</span> recompute to apply
              {landing !== null && <span className="text-ink-3"> (now plays at {formatTime(landing, true)})</span>}
            </span>
          ) : (
            "Applied."
          )}
        </p>
        <Tooltip label="Confidence is from the last sync">
          <p className="flex items-center gap-2 text-ink-3">
            <span className="grid w-[11px] shrink-0 place-items-center" aria-hidden>
              <span className="h-2 w-2 rounded-[2px]" style={{ background: band.token }} />
            </span>
            <span>
              Confidence {conf}% · {band.label}
              <span className="sr-only"> (from the last sync)</span>
            </span>
          </p>
        </Tooltip>
        {unhonoured && <p className="text-danger">This marker is too close to its neighbour to keep exactly. Move one of them.</p>}
      </div>

      {error && (
        <p className="text-[12px] text-danger" role="alert">
          {error}
        </p>
      )}
      {running && <p className="text-[12px] text-ink-3">{RUN_LOCK_REASON}</p>}

      <div className="flex items-center gap-1">
        {pendingItem && ranges.length > 0 && (
          <Button variant="secondary" size="sm" leading={<RefreshCw size={12} />} onClick={() => recompute(ranges)} disabled={disabled}>
            {recomputeLabel(ranges, 1).replace(/ to apply .*/, "")}
          </Button>
        )}
        <span className="ml-auto" />
        <ToolButton label="Jump to" size="md" onClick={() => jumpTo({ measure: marker.measure, position })}>
          <Navigation size={14} />
        </ToolButton>
        {pendingItem && (
          <ToolButton label="Revert" tip="Revert this change" size="md" onClick={() => cmd.revert(marker.id)} disabled={disabled}>
            <RotateCcw size={14} />
          </ToolButton>
        )}
        <ToolButton
          label="Delete"
          tip="Delete this marker"
          size="md"
          tone="danger"
          onClick={() => {
            cmd.remove(marker.id);
            onClose?.();
          }}
          disabled={disabled}
        >
          <Trash2 size={14} />
        </ToolButton>
      </div>
    </div>
  );
}
