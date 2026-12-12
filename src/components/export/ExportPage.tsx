"use client";

import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { PageHeader, Dot } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { NeedsScore } from "@/components/music/NeedsScore";
import { ProjectFileCard } from "./ProjectFileCard";
import { VideoCard } from "./VideoCard";
import { ExportHistory, type HistoryState } from "./ExportHistory";
import { slugify } from "./shared";
import { PendingMarkersNotice } from "@/components/sync/PendingMarkersNotice";

export function ExportPage({ projectId }: { projectId: string }) {
  const summary = useProject((s) => s.summary);
  const infoMap = useProject((s) => s.infoMap);
  const hasRecording = summary?.hasRecording ?? false;
  // the recording's own length once the shared engine has loaded it
  const recordingSec = usePlayback((s) => (hasRecording && s.engine && s.ready && s.duration > 0 ? s.duration : null));

  const [history, setHistory] = useState<HistoryState>({ status: "loading", rows: [] });
  const fetchHistory = useCallback(async () => {
    try {
      const rows = await api.listExports(projectId);
      setHistory({ status: "ready", rows });
    } catch (err) {
      setHistory((h) => ({ status: "error", rows: h.rows, error: errorMessage(err, "Export history could not be loaded") }));
    }
  }, [projectId]);
  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);
  const reloadHistory = useCallback(() => {
    setHistory((h) => ({ ...h, status: h.rows.length > 0 ? "ready" : "loading" }));
    void fetchHistory();
  }, [fetchHistory]);

  if (!summary || !infoMap) return <NeedsScore projectId={projectId} title="Export" />;

  const slug = slugify(summary.title);
  const generatedSec = infoMap.duration;
  const uploadedSec = recordingSec ?? summary.durationSec;

  return (
    <div className="fade-up mx-auto max-w-[960px] space-y-5">
      {/* the step rail names the page; the header line says which piece is being exported */}
      <PageHeader
        quiet
        title="Export"
        meta={
          <>
            <span className="display text-[1.375rem] text-ink">
              {summary.title}
              {summary.subtitle && <em> {summary.subtitle}</em>}
            </span>
            {summary.movement && (
              <>
                <Dot />
                <span>{summary.movement}</span>
              </>
            )}
            <Dot />
            <span className="tnum">{summary.parts} parts</span>
          </>
        }
        actions={
          <Button variant="ghost" size="sm" href="/library" leading={<Check size={14} aria-hidden />}>
            Done
          </Button>
        }
      />
      <PendingMarkersNotice projectId={projectId} />

      {/* one sheet, two outputs: the video is the product, the project file is a save */}
      <div className="card divide-y divide-line">
        <VideoCard
          projectId={projectId}
          defaultName={slug}
          hasRecording={hasRecording}
          durations={{ uploaded: uploadedSec, generated: generatedSec }}
          onExported={reloadHistory}
        />
        <ProjectFileCard projectId={projectId} defaultName={slug} onExported={reloadHistory} />
      </div>

      <ExportHistory state={history} onRetry={reloadHistory} />
    </div>
  );
}
