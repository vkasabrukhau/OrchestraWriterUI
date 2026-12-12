import type { ReactNode } from "react";
import { Aurora } from "@/components/brand/Aurora";

/** Nothing here yet: a title, one line, one action, over a slow wash of the section hues. */
export function EmptyState({ title, body, action }: { title: ReactNode; body?: string; action?: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-[var(--radius-xl)] px-8 py-20 text-center">
      <Aurora subtle />
      <div className="fade-up relative z-10 mx-auto max-w-md">
        <h3 className="text-xl font-medium tracking-tight text-ink">{title}</h3>
        {body && <p className="mt-2 text-sm leading-relaxed text-ink-3">{body}</p>}
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}
