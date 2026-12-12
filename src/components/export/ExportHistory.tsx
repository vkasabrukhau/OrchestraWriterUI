"use client";

import { useState } from "react";
import { Download, Film, Package, RefreshCw } from "lucide-react";
import type { ExportDto } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { formatBytes, relativeTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/toast";

export interface HistoryState {
  status: "loading" | "ready" | "error";
  rows: ExportDto[];
  error?: string;
}

function describe(row: ExportDto): string {
  if (row.kind !== "mp4") return "Project file";
  const parts = ["MP4"];
  if (row.resolution) parts.push(row.resolution === "4k" ? "4K" : row.resolution);
  if (row.frameRate) parts.push(`${row.frameRate} fps`);
  return parts.join(" · ");
}

export function ExportHistory({ state, onRetry }: { state: HistoryState; onRetry: () => void }) {
  const [opening, setOpening] = useState<string | null>(null);

  const download = async (row: ExportDto) => {
    setOpening(row.id);
    try {
      // presigned GET with Content-Disposition: attachment, so the page stays put
      const url = await api.getExportDownloadUrl(row.id);
      window.location.assign(url);
    } catch (err) {
      toast.error("Download failed", { description: errorMessage(err, "The download link could not be created") });
    } finally {
      setOpening(null);
    }
  };

  const empty = state.rows.length === 0;

  // No sheet until there is something to list: an empty history is one quiet
  // line, and a loading one shows nothing (the rows fade in when they arrive).
  return (
    <section aria-label="Export history" aria-busy={state.status === "loading" || undefined}>
      {state.status === "error" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1 text-[13px]" role="alert">
          <span className="text-danger">{state.error}</span>
          <Button variant="outline" size="sm" leading={<RefreshCw size={13} aria-hidden />} onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}

      {state.status === "ready" && empty && <p className="fade-up px-1 text-center text-[12px] text-ink-3">Nothing exported yet. Saved project files and videos appear here.</p>}

      {!empty && (
        <div className="fade-up">
          <p className="mb-2 flex items-baseline justify-between gap-3 px-1 text-[12px] text-ink-3">
            <span>Export history</span>
            {state.status === "ready" && (
              <span className="tnum">
                {state.rows.length} {state.rows.length === 1 ? "file" : "files"}
              </span>
            )}
          </p>
          <ul className="card divide-y divide-line px-4">
            {state.rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper-3 text-ink-2" aria-hidden>
                  {r.kind === "mp4" ? <Film size={14} /> : <Package size={14} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{r.filename}</p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
                    <span>{describe(r)}</span>
                    <span className="text-ink-4" aria-hidden>
                      ·
                    </span>
                    <span className="tnum">{formatBytes(r.bytes)}</span>
                    <span className="text-ink-4" aria-hidden>
                      ·
                    </span>
                    <span>{relativeTime(r.createdAt)}</span>
                  </p>
                </div>
                <Tooltip label="Download">
                  <Button variant="ghost" size="icon-sm" loading={opening === r.id} onClick={() => void download(r)} aria-label={`Download ${r.filename}`}>
                    {opening !== r.id && <Download size={14} aria-hidden />}
                  </Button>
                </Tooltip>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
