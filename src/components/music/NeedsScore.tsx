"use client";

import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useProject } from "@/lib/store/project";

/**
 * Shown by Sync, Customize, Preview and Export when the project has no parsed
 * score yet. A score that was uploaded but couldn't be read (the parse job
 * failed, e.g. more than 64 parts) says so, with the server's reason, as
 * the Import step does.
 */
export function NeedsScore({ projectId, title }: { projectId: string; title: string }) {
  const summary = useProject((s) => (s.projectId === projectId ? s.summary : null));
  const failed = Boolean(summary?.scoreName) && summary?.status === "failed";
  return (
    <div className="card mx-auto max-w-lg p-8 text-center">
      <h1 className="display mb-2 text-[2rem]">{title}</h1>
      {failed ? (
        <div role="alert" className="mb-6 space-y-1 text-sm">
          <p className="font-medium text-ink">This score couldn&rsquo;t be read</p>
          <p className="text-ink-3">{summary?.statusDetail ?? "The score could not be read."} Fix the file, or choose another, on the Import step.</p>
        </div>
      ) : (
        <p className="mb-6 text-sm text-ink-3">This project has no score yet. Add a MusicXML file on the Import step first.</p>
      )}
      <Button href={`/projects/${projectId}/import`} leading={<ArrowLeft size={14} />}>
        Go to Import
      </Button>
    </div>
  );
}
