"use client";

import type { ReactNode } from "react";
import { useSyncLayout, type SidebarSectionId } from "@/lib/store/sync-layout";
import { PanelSection } from "@/components/editor/PanelSection";

const ALL: SidebarSectionId[] = ["measures", "markers", "sync"];

/** A Sync sidebar section; its open state is remembered in the Sync layout. */
export function SidebarSection({ id, title, summary, children }: { id: SidebarSectionId; title: string; summary?: ReactNode; children: ReactNode }) {
  const open = useSyncLayout((s) => s.open.includes(id));
  const update = useSyncLayout((s) => s.update);
  const toggle = (solo: boolean) => {
    const cur = useSyncLayout.getState().open;
    if (solo) update({ open: [id] });
    else update({ open: open ? cur.filter((x) => x !== id) : ALL.filter((x) => x === id || cur.includes(x)) });
  };
  return (
    <PanelSection id={id} title={title} summary={summary} open={open} onToggle={toggle}>
      {children}
    </PanelSection>
  );
}
