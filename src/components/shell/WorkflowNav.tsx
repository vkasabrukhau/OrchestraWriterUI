"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Save } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { useThumb } from "@/components/ui/useThumb";
import { useProject } from "@/lib/store/project";
import { cx } from "@/lib/utils/format";
import { UserMenu } from "./UserMenu";
import { Step, useSteps } from "./StepTabs";
import { useSaveStatus } from "./useSaveStatus";

export function WorkflowNav({ projectId }: { projectId: string }) {
  const summary = useProject((s) => s.summary);
  const loadedId = useProject((s) => s.projectId);
  const project = loadedId === projectId ? summary : null;
  const steps = useSteps(projectId);
  const { dirty, saving, save, label: saveLabel } = useSaveStatus();
  // one raised thumb slides along the rail to the open step
  const rail = useRef<HTMLOListElement>(null);
  const thumb = useThumb(rail, '[aria-current="step"]', `${usePathname()}/${steps.map((s) => `${s.done}${s.enabled}`).join()}`);

  return (
    <header className="sticky top-0 z-40 bg-paper/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-5 md:px-8">
        <Tooltip label="Back to library" side="bottom">
          <Link href="/library" className="press focus-round grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink" aria-label="Back to library">
            <ArrowLeft size={16} aria-hidden />
          </Link>
        </Tooltip>
        <nav className="hidden min-w-0 flex-1 items-center justify-center md:flex" aria-label="Project steps">
          <ol ref={rail} className="relative flex items-center rounded-full bg-paper-3 p-0.5">
            {thumb && (
              <li
                aria-hidden
                className="pointer-events-none absolute bottom-0.5 top-0.5 rounded-full bg-paper-2 shadow-sm transition-[left,width] duration-300 ease-spring"
                style={{ left: thumb.left, width: thumb.width }}
              />
            )}
            {steps.map((s) => (
              <li key={s.id}>
                <Step step={s} projectId={projectId} raised={!thumb} />
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex-1 md:hidden" />
        <span className="hidden text-[12px] text-ink-3 sm:inline" aria-live="polite">
          {saveLabel}
        </span>
        <Button variant={dirty ? "primary" : "ghost"} size="sm" leading={<Save size={14} aria-hidden />} onClick={save} loading={saving} disabled={!project}>
          Save
        </Button>
        <UserMenu />
      </div>
      {/* mobile stepper */}
      <nav className="overflow-x-auto px-5 pb-2 md:hidden" aria-label="Project steps">
        <ol className="flex gap-4">
          {steps.map((s) => (
            <li key={s.id} className="shrink-0">
              {s.enabled ? (
                <Link
                  href={`/projects/${projectId}/${s.id}`}
                  aria-current={s.active ? "step" : undefined}
                  className={cx("text-[13px] whitespace-nowrap", s.active ? "font-medium text-ink" : "text-ink-3", s.skipped && "line-through")}
                >
                  {s.label}
                </Link>
              ) : (
                <span aria-disabled className={cx("text-[13px] whitespace-nowrap text-ink-4", s.skipped && "line-through")}>
                  {s.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </header>
  );
}
