"use client";

import { create } from "zustand";
import { addMotif, emptyMotifMap, findSimilar, rediscover, selectionFromMeasures, type Motif, type MotifStatus } from "@/shared/motifs";
import { rediscoverInWorker } from "@/lib/motifs/worker-client";
import { errorMessage } from "@/lib/api";
import { useProject } from "./project";
import { useCustomizeUi } from "./customize-ui";
import { useEditorLayout } from "./editor-layout";

/**
 * Motif editing state on the Customize page (ADR 0035, 0039): which motif the
 * Timeline outlines, the part and bars picked for "Find similar", and whether
 * discovery is running. The Motifs list is a section of the Editor panel's
 * Display view. The motifs themselves live in the project store.
 */

export type InspectorTab = "properties" | "motifs" | "effects";

export interface LaneSelection {
  partId: string;
  /** 1-based bars, inclusive, fromBar ≤ toBar */
  fromBar: number;
  toBar: number;
}

interface MotifUiState {
  tab: InspectorTab;
  /** the motif outlined on the Timeline */
  activeId: string | null;
  /** lane drag selects bars instead of seeking */
  selecting: boolean;
  selection: LaneSelection | null;
  busy: boolean;
  error: string | null;
  setTab: (tab: InspectorTab) => void;
  setActive: (id: string | null) => void;
  setSelecting: (on: boolean) => void;
  /** a bar range picked on a lane: shows it in the Motifs tab and leaves select mode */
  setSelection: (sel: LaneSelection | null) => void;
  clearError: () => void;
  reset: () => void;
}

const initial = { tab: "properties" as InspectorTab, activeId: null, selecting: false, selection: null, busy: false, error: null };

export const useMotifUi = create<MotifUiState>((set) => ({
  ...initial,
  setTab: (tab) => set({ tab }),
  setActive: (activeId) => set({ activeId }),
  setSelecting: (selecting) => set({ selecting }),
  setSelection: (selection) => {
    if (!selection) return set({ selection: null });
    // show the result: the Motifs section of the Editor panel
    useEditorLayout.getState().showPanel("editor");
    useCustomizeUi.getState().openSection("motifs");
    set({ selection, selecting: false, tab: "motifs", error: null });
  },
  clearError: () => set({ error: null }),
  reset: () => set(initial),
}));

/** Run discovery (in a worker): new suggestions replace old unreviewed ones; kept and deleted motifs stay. */
export async function findMotifs(signal?: AbortSignal): Promise<void> {
  const { infoMap, motifs } = useProject.getState();
  if (!infoMap || useMotifUi.getState().busy) return;
  useMotifUi.setState({ busy: true, error: null });
  try {
    const before = motifs;
    const result = await rediscoverInWorker(motifs ?? emptyMotifMap(), infoMap, signal);
    // edits made while discovery ran win: redo the merge on the current map
    useProject.getState().updateMotifs((current) => (useProject.getState().motifs === before ? result : rediscover(current, infoMap)));
    // open the first new suggestion, as named and stored
    const first = useProject.getState().motifs?.motifs.find((m) => m.status === "suggested" && m.source === "auto");
    if (first && !useMotifUi.getState().activeId) useMotifUi.setState({ activeId: first.id });
  } catch (err) {
    if ((err as { name?: string }).name !== "AbortError") useMotifUi.setState({ error: errorMessage(err, "Could not look for motifs") });
  } finally {
    useMotifUi.setState({ busy: false });
  }
}

/** Search the score for passages like the selected bars; adds a user motif and outlines it. */
export function findSimilarToSelection(sel: LaneSelection): Motif | null {
  const { infoMap, motifs, updateMotifs } = useProject.getState();
  if (!infoMap) return null;
  const range = selectionFromMeasures(infoMap, sel.partId, sel.fromBar, sel.toBar);
  const threshold = motifs?.params.threshold;
  const motif = range ? findSimilar(infoMap, range, threshold) : null;
  if (!motif) {
    useMotifUi.setState({ error: "Select at least three notes: the part plays fewer than three notes in those bars." });
    return null;
  }
  updateMotifs((map) => addMotif(map, motif));
  useMotifUi.setState({ activeId: motif.id, error: null, selection: null });
  return motif;
}

/** Where a deleted motif goes back to: a user's own motif is kept, a suggestion is a suggestion again. */
export function restoredStatus(motif: Motif): MotifStatus {
  return motif.source === "user" ? "accepted" : "suggested";
}
