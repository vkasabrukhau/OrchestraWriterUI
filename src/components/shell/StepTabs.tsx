"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useProject } from "@/lib/store/project";
import { cx } from "@/lib/utils/format";
import type { ProjectStage } from "@/shared/domain";

export const STEPS: Array<{ id: ProjectStage; label: string }> = [
  { id: "import", label: "Import" },
  { id: "sync", label: "Sync" },
  { id: "customize", label: "Customize" },
  { id: "preview", label: "Preview" },
  { id: "export", label: "Export" },
];

const ORDER: ProjectStage[] = STEPS.map((s) => s.id);

export interface StepState {
  id: ProjectStage;
  label: string;
  active: boolean;
  done: boolean;
  enabled: boolean;
  skipped: boolean;
}

/**
 * The five project steps (ADR 0003) and which ones can be opened: a step is
 * open once the project has reached it, and Sync is skipped without a recording.
 */
export function useSteps(projectId: string): StepState[] {
  const pathname = usePathname();
  const summary = useProject((s) => s.summary);
  const loadedId = useProject((s) => s.projectId);
  // the store may still hold the previous project while this one loads
  const project = loadedId === projectId ? summary : null;
  const current = ORDER.find((st) => pathname.endsWith("/" + st)) ?? "import";
  const reached = ORDER.indexOf(project?.stage ?? "import");
  const noRecording = project ? !project.hasRecording : false;

  return STEPS.map((s) => {
    const idx = ORDER.indexOf(s.id);
    const active = s.id === current;
    const skipped = s.id === "sync" && noRecording;
    return {
      ...s,
      active,
      skipped,
      done: idx < reached && !skipped && !active,
      enabled: active || (idx <= reached && !skipped && project !== null),
    };
  });
}

/**
 * One step link, as shown in the workflow header. `raised` gives the open
 * step the thumb's look itself (before the rail's sliding thumb is measured).
 */
export function Step({ step: s, projectId, raised }: { step: StepState; projectId: string; raised?: boolean }) {
  const cls = cx(
    "press focus-round relative z-10 flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium lg:px-3.5",
    s.active ? cx("text-ink", raised && "bg-paper-2 shadow-sm") : s.enabled ? "text-ink-3 hover:text-ink" : "text-ink-4",
    s.skipped && "line-through decoration-ink-4",
  );
  const inner = (
    <>
      {s.done && <Check size={12} strokeWidth={2.5} className="text-ink-3" aria-hidden />}
      {s.label}
      {s.done && <span className="sr-only"> (done)</span>}
    </>
  );
  if (!s.enabled) {
    return (
      <Tooltip label={s.skipped ? "No recording: playback is generated from the score" : "Finish the previous step first"} side="bottom">
        <span className={cls} aria-disabled tabIndex={0}>
          {inner}
        </span>
      </Tooltip>
    );
  }
  return (
    <Link href={`/projects/${projectId}/${s.id}`} className={cls} aria-current={s.active ? "step" : undefined}>
      {inner}
    </Link>
  );
}
