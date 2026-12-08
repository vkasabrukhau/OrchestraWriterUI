import { describe, expect, it } from "vitest";
import type { InfoMap, Instrument, Note } from "@/shared/info-map";
import { soundingTranspose } from "@/shared/score";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { parseOk } from "../score/helpers";
import {
  composeFrame,
  displayLayer,
  familyOf,
  featuresFromRms,
  GlowTrack,
  NEUTRAL_DRIVE,
  NEUTRAL_VOLUME,
  prepareEvents,
  driveVolume,
  swellAges,
  F,
  FIELDS,
  type AudioDrive,
} from "@/lib/visualizer/glow";
import { findPeaks, gaussianSmooth } from "@/lib/visualizer/glow/signal";
import { analyzeRecording, featuresFor } from "@/lib/visualizer/glow/features";

const Q = "quirks/";

function note(time: number, duration: number, pitch: number, extra: Partial<Note> = {}): Note {
  return { time, duration, pitch, dynamics: "mf", styleMarking: null, measure: 1, ...extra };
}

function inst(id: string, section: Instrument["section"], notes: Note[], extra: Partial<Instrument> = {}): Instrument {
  return { id, name: id, shortName: id, section, notes, ...extra };
}

function map(instruments: Instrument[], duration = 20): InfoMap {
  return {
    instruments,
    measures: [{ number: 1, startTime: 0, duration }],
    duration,
    tempo: 120,
    timeSignature: "4/4",
    warnings: [],
  };
}

const quiet = (sec: number, rate = 8000) => ({
  sampleRate: rate,
  length: Math.round(sec * rate),
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(Math.round(sec * rate)),
});

describe("signal helpers (scipy equivalents)", () => {
  it("gaussian smoothing preserves a constant and reflects at the edges", () => {
    const y = gaussianSmooth(new Float64Array(50).fill(0.7), 6);
    for (const v of y) expect(v).toBeCloseTo(0.7, 12);
    // scipy.ndimage.gaussian_filter1d([0,0,1,0,0], 1) → [0.0584, 0.2421, 0.3989, 0.2421, 0.0584]
    const z = gaussianSmooth([0, 0, 1, 0, 0], 1);
    expect(Array.from(z).map((v) => +v.toFixed(4))).toEqual([0.0584, 0.2421, 0.3989, 0.2421, 0.0584]);
  });

  it("find_peaks honors height, distance and prominence", () => {
    const x = [0, 0.8, 0.79, 0.81, 0, 0, 0.9, 0, 0.5, 0.75, 0.74, 0];
    // distance 3 keeps 0.81 over its neighbor 0.8; 0.75 has prominence 0.75 > 0.12
    expect(findPeaks(x, { height: 0.72, prominence: 0.12, distance: 3 })).toEqual([3, 6, 9]);
    expect(findPeaks(x, { height: 0.85, prominence: 0.12, distance: 1 })).toEqual([6]);
  });
});

describe("musical preparation", () => {
  it("derives the family from the parsed section, not display re-assignment, with a name fallback for legacy maps", () => {
    expect(familyOf({ section: "Brass", name: "Horn" })).toBe("brass");
    expect(familyOf({ section: undefined as never, name: "Violoncello" })).toBe("strings");
    expect(familyOf({ section: "Bogus" as never, name: "Theremin" })).toBe("other");
  });

  it("uses merged tie durations, one event per polyphonic note", () => {
    const { infoMap } = parseOk(Q + "ties-across-barline.musicxml");
    const events = prepareEvents(infoMap, null);
    const total = infoMap.instruments.reduce((n, i) => n + i.notes.length, 0);
    expect(events.parts.reduce((n, p) => n + p.notes.length, 0)).toBe(total);
    for (const [p, part] of events.parts.entries()) {
      part.notes.forEach((n) => {
        const src = infoMap.instruments[p].notes.find((s) => Math.abs(s.time - n.start) < 1e-9 && Math.abs(s.time + s.duration - n.end) < 1e-9);
        expect(src).toBeTruthy();
      });
    }
  });

  it("applies the written-to-sounding transposition exactly once", () => {
    const { infoMap } = parseOk(Q + "transposing-clarinet.musicxml");
    const events = prepareEvents(infoMap, null);
    infoMap.instruments.forEach((inst, p) => {
      const shift = soundingTranspose(inst);
      const written = inst.notes.filter((n) => !n.unpitched).map((n) => n.pitch);
      expect(events.parts[p].notes.map((n) => n.pitch)).toEqual(written.map((w) => w + shift));
    });
    expect(infoMap.instruments.some((i) => soundingTranspose(i) !== 0)).toBe(true);
  });

  it("keeps unpitched placeholders out of pitch, register and harmony", () => {
    const { infoMap } = parseOk(Q + "hairpins.musicxml");
    const events = prepareEvents(infoMap, null);
    const drum = infoMap.instruments.findIndex((i) => i.notes.some((n) => n.unpitched));
    expect(drum).toBeGreaterThanOrEqual(0);
    expect(events.parts[drum].notes.every((n) => n.pitch === null)).toBe(true);
    expect([events.parts[drum].lo, events.parts[drum].hi]).toEqual([40, 80]);
  });

  it("gives every repeat pass its own events", () => {
    const { infoMap } = parseOk(Q + "repeats.musicxml");
    const events = prepareEvents(infoMap, null);
    const starts = events.parts[0].notes.map((n) => n.start);
    expect(new Set(starts).size).toBe(starts.length);
    expect(infoMap.measures.length).toBeGreaterThan(new Set(infoMap.measures.map((m) => m.writtenIndex ?? m.number - 1)).size);
  });

  it("maps note endpoints through the recording alignment", () => {
    const m = map([inst("V", "Strings", [note(1, 2, 60)])]);
    const events = prepareEvents(m, (s) => 10 + s * 2);
    expect(events.parts[0].notes[0]).toMatchObject({ start: 12, end: 16 });
    expect(events.domain).toBe("recording");
  });

  it("applies hairpins to the dynamic scalar", () => {
    const m = map([inst("V", "Strings", [note(0, 1, 60), note(2, 1, 60)])]);
    m.timing = { tempo: [{ time: 0, bpm: 120 }], fermatas: [], expression: [{ part: "V", staff: 1, dynamics: [], hairpins: [{ start: 0, end: 2, crescendo: true }] }] };
    const [a, b] = prepareEvents(m, null).parts[0].notes;
    expect(a.dyn).toBeCloseTo(0.58);
    expect(b.dyn).toBeCloseTo(0.58 * 1.23);
  });
});

describe("recording features", () => {
  it("an uploaded silent recording is zero intensity, distinct from neutral", async () => {
    const f = await analyzeRecording(quiet(3));
    expect(Math.max(...f.volume)).toBe(0);
    expect(driveVolume(f, 1)).toBe(0);
    expect(driveVolume(NEUTRAL_DRIVE, 1)).toBe(NEUTRAL_VOLUME);
    expect(swellAges(NEUTRAL_DRIVE, 5)).toEqual([9, 9]);
  });

  it("normalizes to the 94th percentile and finds swells", () => {
    // 10 s: quiet, then two loud bursts 4 s apart
    const hop = 0.02;
    const rms = Array.from({ length: 500 }, (_, k) => {
      const t = k * hop;
      return 0.05 + 0.5 * Math.exp(-(((t - 3) / 0.3) ** 2)) + 0.5 * Math.exp(-(((t - 7) / 0.3) ** 2));
    });
    const f = featuresFromRms(rms, hop, 10);
    expect(f.volume.length).toBe(600);
    expect(Math.max(...f.volume)).toBeLessThanOrEqual(1.3 ** 0.65 + 1e-6);
    expect(Array.from(f.swells).map((s) => Math.round(s))).toEqual([3, 7]);
    expect(swellAges(f, 8)[0]).toBeCloseTo(1, 1);
    expect(swellAges(f, 8)[1]).toBeCloseTo(5, 1);
  });

  it("caches per decoded buffer and analyzes once", async () => {
    const buf = quiet(1);
    const [a, b] = await Promise.all([featuresFor(buf), featuresFor(buf)]);
    expect(a).toBe(b);
    const other = await featuresFor(quiet(1));
    expect(other).not.toBe(a);
  });

  it("an aborted analysis is not cached", async () => {
    const buf = quiet(2);
    const c = new AbortController();
    const p = featuresFor(buf, c.signal);
    c.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    const again = await featuresFor(buf);
    expect(again.kind).toBe("recording");
  });
});

describe("scene track", () => {
  const instruments = [
    inst("V1", "Strings", [note(0.5, 4, 67, { dynamics: "ff" }), note(6, 0.3, 69, { styleMarking: "Staccato" })]),
    inst("V2", "Strings", [note(0.5, 4, 64), note(5, 3, 72, { styleMarking: "Slur" })]),
    inst("Fl", "Woodwinds", [note(2, 1, 79, { styleMarking: "Accent" }), note(9, 2, 81)]),
    inst("Perc", "Percussion", [note(3, 0.2, 60, { unpitched: true })]),
  ];
  const infoMap = map(instruments, 14);
  const events = prepareEvents(infoMap, null);
  const drive: AudioDrive = featuresFromRms(
    Array.from({ length: 700 }, (_, k) => 0.1 + 0.05 * Math.sin(k / 9)),
    0.02,
    14,
  );

  it("seeking anywhere gives the same values as continuous evaluation", () => {
    const a = new GlowTrack(events, drive);
    const seq: Float32Array[] = [];
    for (let k = 0; k < 14 * 60; k++) seq.push(Float32Array.from(a.sample(k / 60).parts));
    const b = new GlowTrack(events, drive, { maxBlocks: 1 });
    for (const k of [700, 3, 400, 239, 240, 241, 120, 839, 0, 480]) {
      expect(Array.from(b.sample(k / 60).parts)).toEqual(Array.from(seq[k]));
    }
  });

  it("a note held across a seek point is lit after the seek", () => {
    const track = new GlowTrack(events, drive);
    const c = composeFrame(events, drive, track, displayLayer(infoMap, defaultDisplay(infoMap)), { time: 3.9, reducedMotion: false });
    const v1 = c.activity.find((a) => a.id === "V1")!;
    expect(v1).toMatchObject({ playing: true, dynamic: "ff" });
    expect(v1.level).toBeGreaterThan(0.3);
  });

  it("is independent of display edits: positions, colors, visibility and size only change composition", () => {
    const track = new GlowTrack(events, drive);
    const display = defaultDisplay(infoMap);
    const base = composeFrame(events, drive, track, displayLayer(infoMap, display), { time: 2.2, reducedMotion: false });
    const edited = { ...display, glowScale: 1.3, visibleParts: display.visibleParts.filter((id) => id !== "V2"), colors: { V1: "#00ff00" } };
    const after = composeFrame(events, drive, track, displayLayer(infoMap, edited), { time: 2.2, reducedMotion: false });
    const o1 = base.frame.orbs.find((o) => o.id === "V1")!;
    const o2 = after.frame.orbs.find((o) => o.id === "V1")!;
    // size scales radii, not brightness or movement
    expect(o2.radius).toBeCloseTo(o1.radius * 1.3, 4);
    expect(o2.haloRadius).toBeCloseTo(o1.haloRadius * 1.3, 4);
    expect(o2.opacity).toBe(o1.opacity);
    expect(o2.volume).toBe(o1.volume);
    // a hidden part draws nothing and its link is not re-routed; indexes and seeds stay
    expect(after.frame.orbs.map((o) => o.id)).toEqual(["V1", "Fl", "Perc"]);
    expect(after.frame.orbs.map((o) => o.index)).toEqual([0, 2, 3]);
    expect(after.frame.links).toEqual([]);
    expect(base.frame.links.length).toBe(1);
  });

  it("a held (dragged) part stays exactly at base + the offset it was grabbed with, link drift included", () => {
    const track = new GlowTrack(events, drive);
    const layer = displayLayer(infoMap, defaultDisplay(infoMap));
    expect(events.links.length).toBeGreaterThan(0);
    const grab = composeFrame(events, drive, track, layer, { time: 1.5, reducedMotion: false });
    const off = grab.offsets.get("V1")!;
    const held = new Map([["V1", off]]);
    for (const time of [1.5, 2.7, 4.2]) {
      const c = composeFrame(events, drive, track, layer, { time, reducedMotion: false, held });
      expect(c.frame.orbs[0].center[0]).toBeCloseTo(layer.base[0][0] + off.dx, 6);
      expect(c.frame.orbs[0].center[1]).toBeCloseTo(layer.base[0][1] + off.dy, 6);
    }
  });

  it("reduced motion stops decorative motion but keeps note and recording intensity", () => {
    const track = new GlowTrack(events, drive);
    const layer = displayLayer(infoMap, defaultDisplay(infoMap));
    const on = composeFrame(events, drive, track, layer, { time: 3.1, reducedMotion: false });
    const off = composeFrame(events, drive, track, layer, { time: 3.1, reducedMotion: true });
    const a = on.frame.orbs[0];
    const b = off.frame.orbs[0];
    expect(b.volume).toBe(a.volume);
    expect(b.opacity).toBe(a.opacity);
    expect(b.center).toEqual(layer.base[0]);
    expect(b.halo).toEqual(b.center);
    expect(b.ripples).toEqual([9, 9, 9]);
    expect(off.frame.style.motion).toBe(0);
    expect(off.frame.time).toBe(0);
    expect(off.frame.level).toBe(on.frame.level);
  });

  it("paused Customize lights every shown part at 0.55 at its base position, even over a silent recording", async () => {
    const silent = await analyzeRecording(quiet(14));
    const track = new GlowTrack(events, silent);
    const layer = displayLayer(infoMap, defaultDisplay(infoMap));
    const c = composeFrame(events, silent, track, layer, { time: 11, reducedMotion: false, previewAll: true });
    expect(c.frame.orbs).toHaveLength(4);
    for (const [i, o] of c.frame.orbs.entries()) {
      expect(o.volume).toBe(0.55);
      expect(o.center).toEqual(layer.base[i]);
    }
    expect(c.frame.level).toBe(0);
  });

  it("all parts hidden: no orbs, neutral tint, the recording response stays", () => {
    const track = new GlowTrack(events, drive);
    const display = { ...defaultDisplay(infoMap), visibleParts: [] };
    const c = composeFrame(events, drive, track, displayLayer(infoMap, display), { time: 2, reducedMotion: false });
    expect(c.frame.orbs).toEqual([]);
    expect(c.frame.tint).toEqual([0.62, 0.66, 0.77]);
    expect(c.frame.level).toBeGreaterThan(0);
  });

  it("rest radius after silence follows the carried pitch across a block boundary", () => {
    // V1 silent from ~7 s to the end: the carried pitch must survive into the next 4 s block
    const track = new GlowTrack(events, drive);
    const r1 = track.sample(7.9).parts[0 * FIELDS + F.radiusPre];
    const r2 = new GlowTrack(events, drive).sample(8.1).parts[0 * FIELDS + F.radiusPre];
    expect(Math.abs(r1 - r2)).toBeLessThan(0.05);
  });
});
