import { describe, expect, it } from "vitest";
import { emptyMotifMap, type Motif, type MotifMap, type MotifOccurrence, type MotifStatus } from "@/shared/motifs";
import { DEFAULT_MOTIF_EFFECTS, type MotifEffects } from "@/shared/motif-effects";
import {
  FULL_IMPACT_NOTE,
  IMPACT_SECONDS,
  RING_FADE_IN,
  RING_FADE_OUT,
  RING_CLEARANCE,
  RING_DESIGN_PX,
  RING_FOLLOW,
  RING_REF_CORE_PX,
  buildMotifFx,
  buildMotifRingIndex,
  effectSprites,
  followRing,
  motifCharacter,
  motifKeyAt,
  motifRingsAt,
  resolveMotifStyles,
  rhythmSegments,
  ringRadius,
  segmentProgress,
  spring,
  unitPoint,
} from "@/lib/visualizer";
import { orbBreath } from "@/lib/visualizer/glow/compose";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { fakeComposed } from "./composed";
import { makeInfoMap, place, MOTIF } from "../motifs/helpers";

// MOTIF onsets from 0: 0, 1, 1.5, 2, 3, 4 (last note 2 s) → ends at 6; at 0.125× stretch it is 8× faster (8 notes/s)
const infoMap = makeInfoMap([
  { id: "vln", notes: place(MOTIF, 67, 0) },
  { id: "vla", notes: place(MOTIF, 60, 8) },
  { id: "vc", notes: place(MOTIF, 48, 16, 0.125) },
  { id: "cb", notes: place(MOTIF, 36, 16, 0.125) },
  { id: "fg", notes: place(MOTIF, 48, 16, 0.125) },
]);

function occ(partId: string, extra: Partial<MotifOccurrence> = {}, count = 6): MotifOccurrence {
  const notes = infoMap.instruments.find((i) => i.id === partId)!.notes;
  const last = notes[count - 1];
  return {
    id: `${partId}.1:0`,
    partId,
    staff: 1,
    noteIndices: Array.from({ length: count }, (_, i) => i),
    startTime: notes[0].time,
    endTime: last.time + last.duration,
    startMeasure: 1,
    endMeasure: 2,
    transposition: 0,
    similarity: 1,
    statementId: `s-${partId}`,
    status: "accepted",
    ...extra,
  };
}

// mostly steps (average leap 1.4 semitones), so speed alone decides calm or energetic
const TOKENS = [
  { interval: 2, rhythm: 0 },
  { interval: -1, rhythm: -1 },
  { interval: -1, rhythm: 0 },
  { interval: 2, rhythm: 1 },
  { interval: 1, rhythm: 0 },
];

function motif(id: string, occurrences: MotifOccurrence[], status: MotifStatus = "accepted"): Motif {
  return { id, name: `Motif ${id}`, source: "auto", signature: id, tokens: TOKENS, referencePitch: 67, status, occurrences };
}

function map(...motifs: Motif[]): MotifMap {
  return { ...emptyMotifMap(), motifs };
}

const slow = map(motif("slow", [occ("vln"), occ("vla")]));

describe("rhythmSegments", () => {
  it("sizes segments by the gap to the next note and covers the ring with the gaps", () => {
    const segs = rhythmSegments([1, 0.5, 0.5, 1, 1, 2]);
    const len = segs.map((s) => s.to - s.from);
    expect(len[5]).toBeGreaterThan(len[0]);
    expect(len[1]).toBeCloseTo(len[2]);
    const gap = segs[1].from - segs[0].to;
    expect(len.reduce((a, b) => a + b, 0) + gap * segs.length).toBeCloseTo(1);
  });

  it("keeps a very short note visible", () => {
    const segs = rhythmSegments([4, 0.01, 4]);
    expect(segs[1].to - segs[1].from).toBeGreaterThan(((segs[2].to - segs[0].from) / 3) * 0.4);
  });
});

describe("motif character and style", () => {
  it("reads a slow motif as calm: round ring, steady beam, trail", () => {
    const style = resolveMotifStyles(slow).get("slow")!;
    expect(style.character.energy).toBeLessThan(0.25);
    expect(style.ring).toBe("round");
    expect(style.startSpeed).toBe(1);
    expect(style.effect).toBe("trail");
    expect(style.preset).toBe("petals");
  });

  it("reads a fast motif as energetic: corners and a beam that accelerates", () => {
    expect(motifCharacter(motif("fast", [occ("vc")])).notesPerSec).toBeGreaterThan(5);
    const style = resolveMotifStyles(map(motif("fast", [occ("vc")]))).get("fast")!;
    expect(style.ring).toBe("corners");
    expect(style.startSpeed).toBeLessThan(0.6);
    expect(style.effect).toBe("burst");
  });

  it("honors the user's choices and gives motifs different presets and colors by default", () => {
    const two = map(motif("a", [occ("vln")]), motif("b", [occ("vla")]));
    const auto = resolveMotifStyles(two);
    expect(auto.get("a")!.preset).not.toBe(auto.get("b")!.preset);
    expect(auto.get("a")!.color).not.toBe(auto.get("b")!.color);
    const effects: MotifEffects = { ...DEFAULT_MOTIF_EFFECTS, styles: { a: { preset: "shards", color: "rose", ring: "corners", beam: "accelerate", effect: "burst" } } };
    const chosen = resolveMotifStyles(two, effects).get("a")!;
    expect(chosen).toMatchObject({ preset: "shards", colorId: "rose", ring: "corners", effect: "burst" });
    expect(chosen.startSpeed).toBeLessThan(0.5);
  });

  it("skips suggested and rejected motifs and rejected occurrences", () => {
    expect(buildMotifRingIndex(infoMap, map(motif("s", [occ("vln")], "suggested"))).entries).toHaveLength(0);
    expect(buildMotifRingIndex(infoMap, map(motif("r", [occ("vln")], "rejected"))).entries).toHaveLength(0);
    const partly = buildMotifRingIndex(infoMap, map(motif("p", [occ("vln", { status: "rejected" }), occ("vla")])));
    expect(partly.entries.map((e) => e.partId)).toEqual(["vla"]);
    expect(buildMotifRingIndex(infoMap, null).entries).toHaveLength(0);
  });
});

describe("motifRingsAt", () => {
  const index = buildMotifRingIndex(infoMap, slow);
  const vln = (t: number, reducedMotion = false) => motifRingsAt(index, t, { reducedMotion }).find((r) => r.partId === "vln");

  it("fills each segment over its note and lights a marker per note reached", () => {
    expect(vln(-0.1)).toBeUndefined();
    const r = vln(1.25)!;
    expect(r.reached).toBe(2);
    expect(r.fill[0]).toBe(1);
    expect(r.fill[1]).toBeCloseTo(0.5); // steady beam: halfway through the half-beat note
    expect(r.fill[2]).toBe(0);
    expect(r.head).toMatchObject({ segment: 1 });
    expect(vln(9)).toBeUndefined();
  });

  it("fades in at the first note and out after the last", () => {
    expect(vln(RING_FADE_IN / 2)!.opacity).toBeCloseTo(0.5);
    expect(vln(1)!.opacity).toBe(1);
    expect(vln(6 + RING_FADE_OUT / 2)!.opacity).toBeCloseTo(0.5);
    expect(vln(6 + RING_FADE_OUT + 0.01)).toBeUndefined();
  });

  it("hits at each note boundary and springs the ring", () => {
    const hit = vln(1 + IMPACT_SECONDS / 2)!;
    expect(hit.impact).toMatchObject({ segment: 0, final: false });
    expect(hit.impact!.phase).toBeCloseTo(0.5);
    expect(vln(1 + 0.04)!.scale).toBeGreaterThan(1);
    expect(spring(0)).toBe(0);
    expect(spring(0.04)).toBeCloseTo(1);
    expect(Math.min(...Array.from({ length: 40 }, (_, i) => spring(0.04 + i * 0.01)))).toBeLessThan(0);
    // the last note's hit gets an afterimage
    expect(vln(6 + 0.01)!.impact).toMatchObject({ final: true });
    expect(vln(6 + 0.01)!.ghosts.length).toBeGreaterThan(0);
  });

  it("with reduced motion: segments light on each note, no beam, hits or fades", () => {
    const r = vln(1.25, true)!;
    expect(r.fill[1]).toBe(1);
    expect(r.head).toBeNull();
    expect(r.impact).toBeNull();
    expect(r.scale).toBe(1);
    expect(vln(0, true)!.opacity).toBe(1);
    expect(vln(6, true)).toBeUndefined();
  });

  it("accelerates into each note on energetic motifs and softens hits on short notes", () => {
    const fast = buildMotifRingIndex(infoMap, map(motif("fast", [occ("vc")])));
    const entry = fast.entries[0];
    // halfway through the note, the beam has covered less than half: it starts slow and speeds up
    const mid = (entry.onsets[0] + entry.bounds[0]) / 2;
    expect(segmentProgress(entry, 0, mid)).toBeLessThan(0.4);
    expect(segmentProgress(entry, 0, entry.bounds[0])).toBe(1);
    // notes shorter than FULL_IMPACT_NOTE hit in proportion: the 1/8-beat note half as hard as the 1/4-beat one
    const note = (i: number) => entry.bounds[i] - entry.onsets[i];
    expect(motifRingsAt(fast, entry.bounds[0] + 0.01)[0].impact!.size).toBeCloseTo(Math.min(1, note(0) / FULL_IMPACT_NOTE));
    expect(motifRingsAt(fast, entry.bounds[1] + 0.01)[0].impact!.size).toBeCloseTo(Math.min(1, note(1) / FULL_IMPACT_NOTE));
    expect(note(1)).toBeCloseTo(note(0) / 2);
  });

  it("puts corners at note boundaries", () => {
    const e = buildMotifRingIndex(infoMap, map(motif("fast", [occ("vc")]))).entries[0];
    const ring = { shape: "corners" as const, segments: e.segments, corners: e.corners };
    const [x0, y0] = unitPoint(ring, 0, 0);
    expect(x0).toBeCloseTo(0);
    expect(y0).toBeCloseTo(-1);
    // the end of one edge is the start of the next
    expect(unitPoint(ring, 0, 1)[0]).toBeCloseTo(unitPoint(ring, 1, 0)[0]);
    expect(unitPoint(ring, 0, 1)[1]).toBeCloseTo(unitPoint(ring, 1, 0)[1]);
  });

  it("marks the closest match of a doubled statement as the lead", () => {
    const doubled = buildMotifRingIndex(
      infoMap,
      map(motif("d", [occ("vc", { statementId: "x", similarity: 0.9 }), occ("cb", { statementId: "x", similarity: 1 }), occ("fg", { statementId: "x", similarity: 0.8 })])),
    );
    expect(doubled.entries.find((e) => e.lead)!.partId).toBe("cb");
    expect(doubled.entries.every((e) => e.doublings === 3)).toBe(true);
  });
});

describe("motif key", () => {
  it("lists kept motifs, lights the playing one and counts statements", () => {
    const index = buildMotifRingIndex(infoMap, slow);
    expect(motifKeyAt(index, -1)).toEqual([expect.objectContaining({ motifId: "slow", active: false, count: 0 })]);
    expect(motifKeyAt(index, 1)[0]).toMatchObject({ active: true, count: 1 });
    expect(motifKeyAt(index, 7)[0]).toMatchObject({ active: false, count: 1 });
    expect(motifKeyAt(index, 9)[0]).toMatchObject({ active: true, count: 2 });
  });
});

describe("effects placed on the stage (ADR 0039)", () => {
  const fx = buildMotifFx(infoMap, slow);
  const src = { fx, layers: null };
  const at = (display: ReturnType<typeof defaultDisplay>, time: number, reducedMotion = false, offset?: { x: number; y: number }) =>
    effectSprites(infoMap, display, src, fakeComposed(infoMap, display, { offset }), { time, reducedMotion });

  it("adds rings where the part's glow is drawn", () => {
    const display = defaultDisplay(infoMap);
    const sprites = at(display, 1.05);
    expect(sprites.rings).toHaveLength(1);
    expect(sprites.rings[0]).toMatchObject({ partId: "vln", x: display.positions.vln.x, y: display.positions.vln.y });
    // a pull or transform moves the glow: the ring follows the drawn position, not the seat
    const moved = at(display, 1.05, false, { x: 0.1, y: -0.05 });
    expect(moved.rings[0].x).toBeCloseTo(display.positions.vln.x + 0.1);
    expect(moved.rings[0].y).toBeCloseTo(display.positions.vln.y - 0.05);
  });

  it("drops rings for hidden parts and when Show motifs is off, and particles with reduced motion", () => {
    const display = defaultDisplay(infoMap);
    expect(at({ ...display, visibleParts: ["vla"] }, 1.05).rings).toHaveLength(0);
    expect(at({ ...display, showMotifs: false }, 1.05).rings).toHaveLength(0);
    expect(at(display, 6.05).particles.length).toBeGreaterThan(0);
    expect(at(display, 6.05, true).particles).toHaveLength(0);
  });

  it("swells and shrinks the ring with its blob, damped, and keeps it clear of the core", () => {
    const display = defaultDisplay(infoMap);
    const ringAt = (radius: number, breath?: number) =>
      effectSprites(infoMap, display, src, fakeComposed(infoMap, display, { radius, breath }), { time: 1.05, reducedMotion: false }).rings[0].r;
    const base = ringRadius(infoMap.instruments.length, display.glowScale);
    const ref = (base * RING_REF_CORE_PX) / RING_DESIGN_PX;
    // at the reference core the ring keeps its base radius
    expect(ringAt(ref)).toBeCloseTo(base);
    // a bigger blob (louder, the recording swelling, a note's attack) pushes the ring out, by RING_FOLLOW of the change
    expect(ringAt(ref * 1.2)).toBeCloseTo(base * (1 + RING_FOLLOW * 0.2));
    expect(ringAt(ref * 0.8)).toBeLessThan(base);
    // the shader's breathing on held notes counts as size
    expect(ringAt(ref, 1.04)).toBeCloseTo(ringAt(ref * 1.04));
    // a huge core never swallows the ring
    expect(followRing(base, base * 2)).toBeCloseTo(base * 2 * RING_CLEARANCE);
  });

  it("orbits motif particles on the followed ring", () => {
    const display = defaultDisplay(infoMap);
    const spread = (radius: number) => {
      const ps = effectSprites(infoMap, display, src, fakeComposed(infoMap, display, { radius }), { time: 6.05, reducedMotion: false }).particles;
      const seat = display.positions.vln;
      return Math.max(...ps.map((p) => Math.hypot(p.x - seat.x, p.y - seat.y)));
    };
    expect(spread(0.08)).toBeGreaterThan(spread(0.02));
  });

  it("matches the orb shader's breath, and holds still with reduced motion", () => {
    expect(orbBreath(0, 1, 3, 2)).toBe(1);
    expect(orbBreath(1, 0, 3, 2)).toBe(1);
    expect(orbBreath(1, 1, 3, 2)).toBeCloseTo(1 + 0.045 * Math.sin(3 * 2.8 + 2 * 1.719));
  });
});
