import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { hexToRgb } from "@/lib/utils/color";
import { partColor } from "@/lib/visualizer/scene";
import { emptyFrame, type Vec3 } from "@/lib/visualizer/glow/frame";
import type { ComposedFrame } from "@/lib/visualizer/glow/compose";

/**
 * A composed frame without the track: every visible part drawn at its seat
 * (plus `offset`, as a pull or transform would move it), every part at
 * `level`. Enough for placing effects (effectSprites) in unit tests.
 */
export function fakeComposed(
  infoMap: InfoMap,
  display: DisplaySettings,
  opts: { level?: number; offset?: { x: number; y: number }; radius?: number; breath?: number } = {},
): ComposedFrame {
  const visible = new Set(display.visibleParts);
  const level = opts.level ?? 0.5;
  const dx = opts.offset?.x ?? 0;
  const dy = opts.offset?.y ?? 0;
  const colors = new Map<string, Vec3>();
  const rendered = infoMap.instruments
    .filter((i) => visible.has(i.id))
    .map((i) => {
      const [r, g, b] = hexToRgb(partColor(infoMap, display, i.id));
      colors.set(i.id, [r / 255, g / 255, b / 255]);
      const seat = display.positions[i.id] ?? { x: 0.5, y: 0.5 };
      return { id: i.id, x: seat.x + dx, y: seat.y + dy, r: opts.radius ?? 0.02, breath: opts.breath };
    });
  return {
    frame: emptyFrame(),
    colors,
    pulls: new Map(),
    remapped: new Set(),
    rendered,
    activity: infoMap.instruments.map((i) => ({ id: i.id, playing: level > 0, dynamic: "mf" as const, level })),
    offsets: new Map(),
  };
}
