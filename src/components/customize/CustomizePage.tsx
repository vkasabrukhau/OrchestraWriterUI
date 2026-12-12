"use client";

import { useEffect, useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import { useProject } from "@/lib/store/project";
import { initialPhase, useCustomizeUi } from "@/lib/store/customize-ui";
import { useMotifUi } from "@/lib/store/motifs";
import { useClipUi } from "@/lib/store/effect-clips";
import { NeedsScore } from "@/components/music/NeedsScore";
import { ArrangementSetup } from "./setup/ArrangementSetup";
import { CustomizeEditor } from "./editor/CustomizeEditor";

export { PALETTES } from "./palettes";

/**
 * Customize (ADR 0027): on a first visit the Arrangement setup screen, then
 * the editor (the style chooser is gone, ADR 0055). The phase is read once per visit from
 * `display.layout`; while setup is open the URL hash mirrors it
 * (replaceState, so Back leaves the page instead of stepping between them).
 */
export function CustomizePage({ projectId }: { projectId: string }) {
  const summary = useProject((s) => s.summary);
  const infoMap = useProject((s) => s.infoMap);
  const display = useProject((s) => s.display);
  // motif tab, outline and lane selection belong to one project
  useEffect(() => {
    useMotifUi.getState().reset();
    useClipUi.getState().reset();
  }, [projectId]);
  const latched = useCustomizeUi((s) => s.projectId === projectId && s.latchedFor === infoMap);
  const stored = useCustomizeUi((s) => (s.projectId === projectId ? s.phase : "loading"));
  const phase = latched ? stored : "loading";
  const arrangementFrom = useCustomizeUi((s) => s.arrangementFrom);
  const setPhase = useCustomizeUi((s) => s.setPhase);
  const router = useRouter();

  // latch the phase before paint, so the header (rendered by WorkflowFrame) never flashes
  useLayoutEffect(() => {
    if (latched) return;
    const ui = useCustomizeUi.getState();
    if (ui.projectId !== projectId) return;
    ui.latch(display ? initialPhase(display.layout) : "editor", infoMap);
  }, [latched, display, infoMap, projectId]);

  useEffect(() => {
    if (phase === "loading") return;
    const url = window.location.pathname + window.location.search + (phase === "arrangement" ? "#arrangement" : "");
    if (url !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(window.history.state, "", url);
  }, [phase]);

  // leaving Customize while Arrangement is open from the editor drops those
  // edits (ArrangementSetup cancels its gesture); the next visit opens the editor
  useEffect(
    () => () => {
      const ui = useCustomizeUi.getState();
      if (ui.phase === "arrangement" && ui.arrangementFrom === "editor") ui.setPhase("editor");
    },
    [],
  );

  if (!summary || !infoMap || !display) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-5 py-8 md:px-8">
        <NeedsScore projectId={projectId} title="Customize the display" />
      </div>
    );
  }
  if (phase === "loading") return null;
  if (phase === "arrangement") {
    return (
      <ArrangementSetup
        infoMap={infoMap}
        display={display}
        fromEditor={arrangementFrom === "editor"}
        onBack={() => (arrangementFrom === "editor" ? setPhase("editor") : router.push(`/projects/${projectId}/${summary.hasRecording ? "sync" : "import"}`))}
        onConfirm={() => setPhase("editor")}
      />
    );
  }
  return <CustomizeEditor infoMap={infoMap} display={display} hasRecording={summary.hasRecording} />;
}
