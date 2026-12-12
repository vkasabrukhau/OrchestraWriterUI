"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

/**
 * A collapsible panel section in the Lightroom Classic manner: an uppercase
 * header with a disclosure triangle. Any number can be open; Alt-click (or
 * Alt+Enter) on a header asks to open only that one (`onToggle(true)`).
 * The open state belongs to the caller (the Sync sidebar, Customize's
 * Editor panel).
 */
export function PanelSection({
  id,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  summary?: ReactNode;
  open: boolean;
  /** `solo`: open only this one */
  onToggle: (solo: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-line" aria-labelledby={`side-${id}`}>
      <h2 className="m-0">
        <button
          id={`side-${id}`}
          type="button"
          className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[12px] font-semibold uppercase tracking-wide text-ink-2 hover:text-ink"
          aria-expanded={open}
          aria-controls={`side-${id}-body`}
          title="Alt-click to open only this section"
          onClick={(e) => onToggle(e.altKey)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.altKey) {
              e.preventDefault();
              onToggle(true);
            }
          }}
          data-sidebar-section={id}
        >
          {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
          {title}
          {summary && <span className="ml-auto text-[11px] font-normal normal-case tracking-normal text-ink-3">{summary}</span>}
        </button>
      </h2>
      <div id={`side-${id}-body`} hidden={!open} className="px-3 pb-3">
        {open && children}
      </div>
    </section>
  );
}
