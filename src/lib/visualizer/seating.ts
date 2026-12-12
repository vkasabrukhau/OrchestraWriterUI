import type { Instrument } from "@/shared/info-map";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import type { PartPosition } from "@/shared/project-file";

/**
 * Default labeled orchestra seating plan, normalized to a 0–1 stage.
 * Conductor at bottom center. Strings front, woodwinds behind, brass behind
 * them, percussion at the back. Positions are user-editable afterwards.
 */
export const CONDUCTOR: PartPosition = { x: 0.5, y: 0.93 };

/**
 * Where a seat may go, as fractions of the stage. Margins keep a full-size
 * glow's core (about 0.043 of the width, 0.076 of the height at 17 parts or
 * fewer) inside the frame, and the top edge sits below the pp → fff legend
 * in the top-left corner (about 0.18 × 0.11 of the stage at the 1280 × 720
 * export proportions, LEGEND_METRICS in labels.ts). Layouts are fitted into
 * it as a whole (`fitToStage`); a drag or nudge is clamped to it
 * (`clampPosition` in src/lib/editor/commands.ts).
 */
export const STAGE_SAFE = { left: 0.05, top: 0.13, right: 0.95, bottom: 0.9 } as const;

/** Arc radius (fraction of stage width) per section, measured from the conductor. */
export const ARC_RADIUS: Record<Section, number> = {
  Strings: 0.3,
  Woodwinds: 0.395,
  Brass: 0.475,
  // with its nudge, the back row reaches STAGE_SAFE.top at the center
  Percussion: 0.554,
  // the woodwinds' arc, continued to the left beside the strings
  Other: 0.395,
};

/** Angular span in radians (0 = straight up) per section. */
const ARC_SPAN: Record<Section, [number, number]> = {
  Strings: [-1.25, 1.25],
  Woodwinds: [-0.42, 0.42],
  Brass: [-0.95, 0.95],
  Percussion: [-0.8, 0.8],
  Other: [-1.3, -0.72],
};

/**
 * Every second member of an arc sits this much further out, so neighbors
 * don't stack. Kept well under the gap between rings, so a nudged part never
 * lands on the next section's arc.
 */
const NUDGE = 0.022;

const STAGE_ASPECT = 16 / 9;

/** A point on an arc around the conductor. Not clamped: fit a whole layout with `fitToStage`. */
export function polarToStage(radius: number, angle: number): PartPosition {
  const x = CONDUCTOR.x + Math.sin(angle) * radius;
  const y = CONDUCTOR.y - Math.cos(angle) * radius * STAGE_ASPECT * 0.78;
  return { x, y };
}

/** Tangent angle of the arc at a given angle, for elongating glows along the arc. */
export function arcTangent(angle: number): number {
  return angle;
}

/** Fixed seats for the classic string layout; everyone else spreads along its arc. */
const STRING_SEATS: Array<[RegExp, number, number]> = [
  [/^violin i$/i, -0.95, 0.3],
  [/^violin ii$/i, -0.45, 0.33],
  [/^viola$/i, 0.4, 0.33],
  [/^cello|^violoncello/i, 0.9, 0.3],
  [/bass$|contrabass/i, 1.2, 0.42],
];

export function defaultPositions(instruments: Instrument[], sections?: Record<string, Section>): Record<string, PartPosition> {
  const out: Record<string, PartPosition> = {};
  for (const section of SECTION_ORDER) {
    const members = instruments.filter((i) => (sections?.[i.id] ?? i.section) === section);
    if (members.length === 0) continue;
    const [a0, a1] = ARC_SPAN[section];
    // a fixed seat goes to the first part that matches it; a second "Cello" spreads along the arc
    const taken = new Set<number>();
    members.forEach((inst, idx) => {
      if (section === "Strings") {
        const k = STRING_SEATS.findIndex(([re]) => re.test(inst.name));
        if (k >= 0 && !taken.has(k)) {
          taken.add(k);
          out[inst.id] = polarToStage(STRING_SEATS[k][2], STRING_SEATS[k][1]);
          return;
        }
      }
      const t = members.length === 1 ? 0.5 : idx / (members.length - 1);
      const angle = a0 + (a1 - a0) * t;
      const r = ARC_RADIUS[section] + (idx % 2 === 1 ? NUDGE : 0);
      out[inst.id] = polarToStage(r, angle);
    });
  }
  return fitToStage(out);
}

/**
 * Fit a whole layout into STAGE_SAFE, keeping its shape: first scale it
 * toward the conductor until nothing sticks out past an edge the conductor
 * is inside of, then (if it is still too big) scale it to the safe box's
 * size, then shift it in. A layout that already fits comes back unchanged.
 */
export function fitToStage<K extends string>(seats: Record<K, PartPosition>): Record<K, PartPosition> {
  const entries = Object.entries(seats) as Array<[K, PartPosition]>;
  if (entries.length === 0) return seats;
  const S = STAGE_SAFE;
  const inside = (p: PartPosition) => p.x >= S.left && p.x <= S.right && p.y >= S.top && p.y <= S.bottom;
  if (entries.every(([, p]) => inside(p))) return seats;

  const C = CONDUCTOR;
  let s = 1;
  for (const [, p] of entries) {
    if (p.x < S.left && C.x > S.left) s = Math.min(s, (C.x - S.left) / (C.x - p.x));
    if (p.x > S.right && C.x < S.right) s = Math.min(s, (S.right - C.x) / (p.x - C.x));
    if (p.y < S.top && C.y > S.top) s = Math.min(s, (C.y - S.top) / (C.y - p.y));
    if (p.y > S.bottom && C.y < S.bottom) s = Math.min(s, (S.bottom - C.y) / (p.y - C.y));
  }
  const xs = entries.map(([, p]) => p.x);
  const ys = entries.map(([, p]) => p.y);
  const spanX = (Math.max(...xs) - Math.min(...xs)) * s;
  const spanY = (Math.max(...ys) - Math.min(...ys)) * s;
  if (spanX > S.right - S.left) s *= (S.right - S.left) / spanX;
  if (spanY > S.bottom - S.top) s *= (S.bottom - S.top) / spanY;

  const scaled = entries.map(([id, p]) => [id, { x: C.x + (p.x - C.x) * s, y: C.y + (p.y - C.y) * s }] as const);
  const shift = (lo: number, hi: number, min: number, max: number) => (lo < min ? min - lo : hi > max ? max - hi : 0);
  const sx = scaled.map(([, p]) => p.x);
  const sy = scaled.map(([, p]) => p.y);
  const dx = shift(Math.min(...sx), Math.max(...sx), S.left, S.right);
  const dy = shift(Math.min(...sy), Math.max(...sy), S.top, S.bottom);
  const out = {} as Record<K, PartPosition>;
  // the last clamp only absorbs floating-point error
  for (const [id, p] of scaled) out[id] = { x: clampTo(p.x + dx, S.left, S.right), y: clampTo(p.y + dy, S.top, S.bottom) };
  return out;
}

/** One position kept inside STAGE_SAFE (a drag, a nudge). */
export function clampToStage(p: PartPosition): PartPosition {
  return { x: clampTo(p.x, STAGE_SAFE.left, STAGE_SAFE.right), y: clampTo(p.y, STAGE_SAFE.top, STAGE_SAFE.bottom) };
}

function clampTo(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
