import { describe, expect, it } from "vitest";
import { emptyMotifMap, type Motif, type MotifOccurrence } from "@/shared/motifs";
import { DEFAULT_MOTIF_EFFECTS, type MotifEffects } from "@/shared/motif-effects";
import { MEET_TRAVEL, PACE_RANGE, PARTICLE_CAP, buildMotifFx, motifParticlesAt, notePace, paceSize, type MotifFxEvent, type ParticleStage } from "@/lib/visualizer";
import { makeInfoMap, place, MOTIF } from "../motifs/helpers";

// a fast statement (0.25× the planted motif, 4 notes/s and up) doubled in three parts, starting at 0
const infoMap = makeInfoMap([
  { id: "a", notes: place(MOTIF, 60, 0, 0.25) },
  { id: "b", notes: place(MOTIF, 48, 0, 0.25) },
  { id: "c", notes: place(MOTIF, 72, 0, 0.25) },
]);
const end = 6 * 0.25;

function occ(partId: string, similarity = 1): MotifOccurrence {
  return {
    id: `${partId}.1:0`,
    partId,
    staff: 1,
    noteIndices: [0, 1, 2, 3, 4, 5],
    startTime: 0,
    endTime: end,
    startMeasure: 1,
    endMeasure: 1,
    transposition: 0,
    similarity,
    statementId: "one",
    status: "accepted",
  };
}
const motif: Motif = { id: "m", name: "Motif A", source: "auto", signature: "m", tokens: [{ interval: 7, rhythm: 0 }, { interval: -2, rhythm: -1 }, { interval: -1, rhythm: 0 }, { interval: 5, rhythm: 1 }, { interval: -7, rhythm: 0 }], referencePitch: 60, status: "accepted", occurrences: [occ("a", 1), occ("b", 0.9), occ("c", 0.8)] };
const motifs = { ...emptyMotifMap(), motifs: [motif] };

const seats: Record<string, { x: number; y: number }> = { a: { x: 0.3, y: 0.6 }, b: { x: 0.5, y: 0.4 }, c: { x: 0.7, y: 0.6 } };
const stage = (glows: ParticleStage["glows"] = []): ParticleStage => ({ aspect: 16 / 9, position: (id) => seats[id], ringRadius: () => 0.07, glows });

describe("motif particles", () => {
  it("bursts where the beam lands, and the same time always gives the same particles", () => {
    const fx = buildMotifFx(infoMap, motifs);
    const firstHit = fx.index.entries[0].bounds[0];
    expect(motifParticlesAt(fx.index, fx.events, firstHit - 0.01, stage())).toHaveLength(0);
    const at = motifParticlesAt(fx.index, fx.events, firstHit + 0.1, stage());
    expect(at.length).toBeGreaterThan(0);
    expect(motifParticlesAt(fx.index, fx.events, firstHit + 0.1, stage())).toEqual(at);
  });

  it("gives the lead part the full burst and doublings less", () => {
    const fx = buildMotifFx(infoMap, motifs, { ...DEFAULT_MOTIF_EFFECTS, meetOnDoublings: false });
    const hits = fx.events.filter((e) => e.kind === "hit" && e.segment === 0);
    const lead = hits.find((e) => e.entry.partId === "a")!;
    const other = hits.find((e) => e.entry.partId === "b")!;
    expect(other.strength).toBeLessThan(lead.strength);
  });

  it("sends the last hits of 3 doubled parts to one meeting point", () => {
    const fx = buildMotifFx(infoMap, motifs);
    expect(fx.events.filter((e) => e.kind === "streamer")).toHaveLength(3);
    expect(fx.events.filter((e) => e.kind === "final")).toHaveLength(0);
    const meet = fx.events.find((e) => e.kind === "meet")!;
    expect(meet.t).toBeCloseTo(end + MEET_TRAVEL);
    const off = buildMotifFx(infoMap, motifs, { ...DEFAULT_MOTIF_EFFECTS, meetOnDoublings: false });
    expect(off.events.some((e) => e.kind === "meet" || e.kind === "streamer")).toBe(false);
  });

  it("flies farther with a broader reach", () => {
    const spread = (effects: MotifEffects) => {
      const fx = buildMotifFx(infoMap, motifs, effects);
      const ps = motifParticlesAt(fx.index, fx.events, fx.index.entries[0].bounds[0] + 0.3, stage());
      return Math.max(...ps.map((p) => Math.hypot(p.x - 0.5, p.y - 0.5)));
    };
    expect(spread({ ...DEFAULT_MOTIF_EFFECTS, reach: "broad" })).toBeGreaterThan(spread({ ...DEFAULT_MOTIF_EFFECTS, reach: "close" }));
  });

  it("dims particles inside other playing glows when Fade over other glows is on", () => {
    const glows = [{ partId: "z", x: 0.5, y: 0.5, r: 2 }]; // one huge glow covering the stage
    const fx = buildMotifFx(infoMap, motifs);
    const t = fx.index.entries[0].bounds[0] + 0.1;
    const lit = motifParticlesAt(fx.index, fx.events, t, stage());
    const dimmed = motifParticlesAt(fx.index, fx.events, t, stage(glows));
    const sum = (ps: typeof lit) => ps.reduce((a, p) => a + p.alpha, 0);
    expect(sum(dimmed)).toBeLessThan(sum(lit) * 0.5);
    const off = buildMotifFx(infoMap, motifs, { ...DEFAULT_MOTIF_EFFECTS, fadeOverGlows: false });
    expect(sum(motifParticlesAt(off.index, off.events, t, stage(glows)))).toBeCloseTo(sum(motifParticlesAt(off.index, off.events, t, stage())));
  });

  it("paces each burst by its note: quick notes faster, long notes slower, against the motif's typical note", () => {
    const fx = buildMotifFx(infoMap, motifs);
    const entry = fx.index.entries[0];
    // the planted motif's notes are 1, ½, ½, 1, 1, 2 beats long; typical is 1
    expect(notePace(entry, 0)).toBeCloseTo(1);
    expect(notePace(entry, 1)).toBeCloseTo(Math.SQRT2);
    expect(notePace(entry, 5)).toBeCloseTo(Math.SQRT1_2);
    for (let i = 0; i < entry.onsets.length; i++) {
      expect(notePace(entry, i)).toBeGreaterThanOrEqual(PACE_RANGE.min);
      expect(notePace(entry, i)).toBeLessThanOrEqual(PACE_RANGE.max);
    }
    expect(paceSize(PACE_RANGE.max)).toBe(1);
    expect(paceSize(1)).toBe(1);
    expect(paceSize(PACE_RANGE.min)).toBeCloseTo(1.25);
  });

  it("lets a long note's burst drift farther in time, not in distance, with bigger particles", () => {
    // shards live 0.95 s × up to 1.3: gone by 1.6 s at pace 1, still flying at the slowest pace
    const fx = buildMotifFx(infoMap, motifs, { ...DEFAULT_MOTIF_EFFECTS, meetOnDoublings: false, styles: { m: { preset: "shards", effect: "burst" } } });
    const hit = fx.events.find((e) => e.kind === "hit" && e.entry.partId === "a")!;
    const at = (pace: number, age: number) => {
      const one: MotifFxEvent[] = [{ ...hit, pace }];
      return motifParticlesAt(fx.index, one, hit.t + age, stage());
    };
    const quick = at(1, 0.2);
    const slow = at(PACE_RANGE.min, 0.2);
    const reachOf = (ps: typeof quick) => Math.max(...ps.map((p) => Math.hypot(p.x - seats.a.x, p.y - seats.a.y)));
    // at the same moment the slow burst has covered less ground…
    expect(reachOf(slow)).toBeLessThan(reachOf(quick));
    // …but it is still alive after the quick one has faded, and its particles are bigger
    expect(at(1, 1.6)).toHaveLength(0);
    expect(at(PACE_RANGE.min, 1.6).length).toBeGreaterThan(0);
    const meanSize = (ps: typeof quick) => ps.reduce((a, p) => a + p.size, 0) / ps.length;
    expect(meanSize(slow)).toBeGreaterThan(meanSize(quick));
  });

  it("keeps the same particles from frame to frame when long-dead events leave the window", () => {
    // 24 parts shedding petal trails: far more events in the lifetime window than the cap,
    // which used to thin by a running count, so every dead event leaving shuffled who was drawn
    const ids = Array.from({ length: 24 }, (_, i) => `p${i}`);
    const dense = makeInfoMap(ids.map((id, i) => ({ id, notes: place(MOTIF, 48 + i, 0, 1) })));
    const many: Motif = { ...motif, occurrences: ids.map((id, i) => ({ ...occ(id, 1 - i * 0.01), endTime: 6 })) };
    const fx = buildMotifFx(dense, { ...emptyMotifMap(), motifs: [many] }, { ...DEFAULT_MOTIF_EFFECTS, meetOnDoublings: false, styles: { m: { preset: "petals", effect: "trail" } } });
    const seats = Object.fromEntries(ids.map((id, i) => [id, { x: 0.1 + (i % 8) * 0.1, y: 0.3 + Math.floor(i / 8) * 0.2 }]));
    const crowd: ParticleStage = { aspect: 16 / 9, position: (id) => seats[id], ringRadius: () => 0.04, glows: [] };
    const t = 2.5; // trail particles from the first 0.3 s (petals live at most ~2 s) are long gone
    const withoutDead = fx.events.filter((e) => e.t >= 0.3);
    expect(fx.events.length - withoutDead.length).toBeGreaterThan(0);
    expect(motifParticlesAt(fx.index, withoutDead, t, crowd)).toEqual(motifParticlesAt(fx.index, fx.events, t, crowd));
  });

  it("never draws more than the cap in one frame, and nothing for hidden parts", () => {
    const fx = buildMotifFx(infoMap, motifs);
    for (let t = 0; t < end + 2; t += 0.05) expect(motifParticlesAt(fx.index, fx.events, t, stage()).length).toBeLessThanOrEqual(PARTICLE_CAP);
    const hidden: ParticleStage = { ...stage(), position: () => undefined };
    expect(motifParticlesAt(fx.index, fx.events, fx.index.entries[0].bounds[0] + 0.1, hidden)).toHaveLength(0);
  });
});
