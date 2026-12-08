import type { InfoMap } from "@/shared/info-map";
import { useProject } from "@/lib/store/project";
import { useCustomizeUi, type EditorContext } from "@/lib/store/customize-ui";
import { layerOf, layerStack } from "@/shared/display";
import type { DisplaySettings } from "@/shared/project-file";
import type { CommandContext } from "./commands";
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

/** The layers as the stack shows them, bottom first (the implicit first layer included). */
function stackIds(display: DisplaySettings | null): string[] {
  return display ? layerStack(display).map((x) => x.layer.id) : [];
}

/** What the Timeline selection is, for the commands (ADR 0033). */
export function timelineSelection(display: DisplaySettings | null, context: EditorContext, canPaste: boolean): NonNullable<CommandContext["layer"]> {
  const ids = stackIds(display);
  const t = context.kind === "transform" ? display?.transforms?.find((x) => x.id === context.id) : undefined;
  const layerId = t && display ? layerOf(display, t) : context.kind === "layer" && ids.includes(context.id) ? context.id : null;
  const layer = layerId && display ? layerStack(display).find((x) => x.layer.id === layerId)?.layer : undefined;
  const i = layerId ? ids.indexOf(layerId) : -1;
  return { transform: Boolean(t), layer: Boolean(layer), enabled: layer?.enabled !== false, top: i === ids.length - 1, bottom: i === 0, canPaste };
}

/**
 * What the Timeline commands do (ADR 0032, 0033), on the transform or layer
 * selected in Customize. The playhead is in score seconds (`clock`).
 */
export function layerActions(timing: { clock: () => number }, infoMap: () => InfoMap | null) {
  const display = () => useProject.getState().display;
  const selected = () => {
    const c = useCustomizeUi.getState().context;
    return c.kind === "transform" ? display()?.transforms?.find((t) => t.id === c.id) : undefined;
  };
  /** the selected layer, or the selected transform's */
  const selectedLayer = () => {
    const c = useCustomizeUi.getState().context;
    const d = display();
    if (!d) return undefined;
    const t = selected();
    if (t) return layerOf(d, t);
    return c.kind === "layer" && stackIds(d).includes(c.id) ? c.id : undefined;
  };
  // a transform and a part aren't selected together: the transform's view needs the part deselected
  const select = (id: string, kind: "transform" | "layer" = "transform") => {
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind, id });
  };
  const full = () => toast.info("There can be at most 64 transforms on 16 layers.");
  const moveBy = (n: number) => {
    const id = selectedLayer();
    if (!id) return;
    const ids = stackIds(display());
    useProject.getState().moveLayer(id, ids.indexOf(id) + n);
  };
  return {
    add: () => {
      const id = useProject.getState().addLayer(selectedLayer());
      if (id) select(id, "layer");
      else toast.info("There can be at most 16 layers.");
    },
    duplicate: () => {
      const t = selected();
      const map = infoMap();
      if (!t || !map) return;
      const id = useProject.getState().duplicateTransform(t.id, map.duration);
      if (id) select(id);
      else full();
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
      const r = useProject.getState().pasteTransform(t, barStartAt(barLines(map), timing.clock()), selectedLayer());
      if (!r) return full();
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
    forward: () => moveBy(1),
    back: () => moveBy(-1),
    toggle: () => {
      const id = selectedLayer();
      const d = display();
      if (!id || !d) return;
      const layer = layerStack(d).find((x) => x.layer.id === id)?.layer;
      useProject.getState().updateLayer(id, { enabled: layer?.enabled === false ? undefined : false });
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
    useProject.getState().endLayerSession(!part && (c.kind === "transform" || c.kind === "layer") ? c.id : undefined);
  };
  const a = useCustomizeUi.subscribe((s, prev) => s.context !== prev.context && close(false));
  const b = useEditor.subscribe((s, prev) => s.selectedId !== prev.selectedId && s.selectedId !== null && close(true));
  return () => {
    a();
    b();
  };
}
