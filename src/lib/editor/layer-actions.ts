import type { InfoMap } from "@/shared/info-map";
import { useProject } from "@/lib/store/project";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { useEditor } from "@/lib/store/editor";
import { toast } from "@/components/ui/toast";

/** Bar lines in score seconds, with the end of the piece. */
export function barLines(infoMap: InfoMap): number[] {
  return [...infoMap.measures.map((m) => m.startTime), infoMap.duration];
}

/** The bar line nearest `t`. */
export function nearestBar(bars: readonly number[], t: number): number {
  let best = bars[0] ?? 0;
  for (const b of bars) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
  return best;
}

/** The start of the bar `t` is in. */
export function barStartAt(bars: readonly number[], t: number): number {
  let at = bars[0] ?? 0;
  for (const b of bars) if (b <= t + 1e-6) at = b;
  return at;
}

/**
 * What the transform layer commands do (ADR 0032), on the layer selected in
 * Customize's panel. The playhead is in score seconds (`clock`).
 */
export function layerActions(timing: { clock: () => number }, infoMap: () => InfoMap | null) {
  const selected = () => {
    const c = useCustomizeUi.getState().context;
    const list = useProject.getState().display?.transforms ?? [];
    return c.kind === "transform" ? list.find((t) => t.id === c.id) : undefined;
  };
  // a layer and a part aren't selected together: the layer's view needs the part deselected
  const select = (id: string) => {
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "transform", id });
  };
  const index = (id: string) => (useProject.getState().display?.transforms ?? []).findIndex((t) => t.id === id);
  return {
    duplicate: () => {
      const t = selected();
      const map = infoMap();
      if (!t || !map) return;
      const id = useProject.getState().duplicateTransform(t.id, map.duration);
      if (id) select(id);
      else toast.info("There can be at most 64 transforms.");
    },
    copy: () => {
      const t = selected();
      if (!t) return;
      useCustomizeUi.getState().setClipboard(t);
      toast.success(`Copied ${t.name}`, { id: "layer-clipboard", duration: 1500 });
    },
    paste: () => {
      const t = useCustomizeUi.getState().clipboard;
      const map = infoMap();
      if (!t || !map) return;
      const r = useProject.getState().pasteTransform(t, barStartAt(barLines(map), timing.clock()));
      if (!r) return void toast.info("There can be at most 64 transforms.");
      select(r.id);
      if (r.fellBack) toast.info("Some of the parts or groups it applied to are gone, so it applies to the rest (or all parts).");
    },
    split: () => {
      const t = selected();
      const map = infoMap();
      if (!t || !map) return;
      const at = nearestBar(barLines(map), timing.clock());
      const id = at > t.start && at < t.end ? useProject.getState().splitTransform(t.id, at) : null;
      if (id) select(id);
      else toast.info("Put the playhead inside the transform, on a bar it can be split at.");
    },
    forward: () => {
      const t = selected();
      if (t) useProject.getState().moveLayer(t.id, index(t.id) + 1);
    },
    back: () => {
      const t = selected();
      if (t) useProject.getState().moveLayer(t.id, index(t.id) - 1);
    },
    toggle: () => {
      const t = selected();
      if (t) useProject.getState().updateTransform(t.id, { enabled: t.enabled === false });
    },
    remove: () => {
      const t = selected();
      if (!t) return;
      useProject.getState().removeTransform(t.id);
      useCustomizeUi.getState().setContext({ kind: "global" });
    },
  };
}

/**
 * Close a new layer's undo session (ADR 0032) when the selection leaves it: a
 * change of view to anything but that layer, or selecting a part. Deselecting
 * a part doesn't (making a layer does that just before selecting it).
 * Returns the unsubscribe.
 */
export function watchLayerSession(): () => void {
  const close = (part: boolean) => {
    const c = useCustomizeUi.getState().context;
    useProject.getState().endLayerSession(!part && c.kind === "transform" ? c.id : undefined);
  };
  const a = useCustomizeUi.subscribe((s, prev) => s.context !== prev.context && close(false));
  const b = useEditor.subscribe((s, prev) => s.selectedId !== prev.selectedId && s.selectedId !== null && close(true));
  return () => {
    a();
    b();
  };
}
