import { describe, expect, it } from "vitest";
import type { Instrument } from "@/shared/info-map";
import { ARRANGEMENT_PRESET_IDS } from "@/shared/arrangement";
import { sectionForInstrumentName } from "@/shared/sections";
import { arrangementPositions, detectArrangement } from "@/lib/visualizer/arrangements";
import { CONDUCTOR, STAGE_SAFE, defaultPositions, fitToStage } from "@/lib/visualizer/seating";
import { LEGEND_METRICS, legendBounds } from "@/lib/visualizer/labels";
import { parseOk } from "../score/helpers";

/** Instruments from names, with the parser's section rule. */
const parts = (...names: string[]): Instrument[] => names.map((name, i) => ({ id: `P${i + 1}`, name, shortName: name, section: sectionForInstrumentName(name), notes: [] }));

const SYMPHONY = parts(
  "Flute 1", "Flute 2", "Oboe 1", "Oboe 2", "Clarinet 1", "Clarinet 2", "Bassoon 1", "Bassoon 2",
  "Horn 1", "Horn 2", "Horn 3", "Horn 4", "Trumpet 1", "Trumpet 2", "Trombone 1", "Trombone 2", "Bass Trombone", "Tuba",
  "Timpani", "Violin I", "Violin II", "Viola", "Cello", "Contrabass",
);

describe("detectArrangement", () => {
  it.each([
    ["string quartet", parts("Violin I", "Violin II", "Viola", "Cello"), "chamber-group"],
    ["piano-less quintet", parts("Flute", "Oboe", "Clarinet", "Horn", "Bassoon"), "small-ensemble"],
    ["string orchestra", parts("Violin I", "Violin II", "Viola", "Cello", "Contrabass", "Violin III"), "string-orchestra"],
    ["wind band", parts("Flute", "Oboe", "Clarinet 1", "Clarinet 2", "Bass Clarinet", "Alto Sax", "Tenor Sax", "Horn", "Trumpet 1", "Trumpet 2", "Trombone", "Tuba", "Snare Drum", "Bass Drum"), "wind-symphony"],
    ["brass quintet", parts("Trumpet 1", "Trumpet 2", "Horn", "Trombone", "Tuba"), "brass-ensemble"],
    ["percussion ensemble", parts("Marimba", "Vibraphone", "Snare Drum", "Timpani"), "percussion-ensemble"],
    ["mixed septet", parts("Clarinet", "Bassoon", "Horn", "Violin", "Viola", "Cello", "Contrabass"), "small-ensemble"],
    ["classical orchestra", parts("Flute", "Oboe", "Clarinet", "Bassoon", "Horn 1", "Horn 2", "Trumpet", "Timpani", "Violin I", "Violin II", "Viola", "Cello", "Contrabass"), "chamber-orchestra"],
    ["full symphony", SYMPHONY, "symphony"],
  ])("%s → %s", (_label, instruments, preset) => {
    expect(detectArrangement(instruments)).toBe(preset);
  });

  it("follows a user's section reassignment", () => {
    const strings = parts("Violin I", "Violin II", "Viola", "Cello", "Contrabass", "Synth");
    expect(detectArrangement(strings)).toBe("small-ensemble");
    expect(detectArrangement(strings, { P6: "Strings" })).toBe("string-orchestra");
  });

  it("suggests a symphony orchestra for the Tchaikovsky 6 sample", () => {
    const { infoMap } = parseOk("../sample/tchaikovsky-6-mvt1.mxl");
    expect(detectArrangement(infoMap.instruments)).toBe("symphony");
  });
});

describe("arrangementPositions", () => {
  const original = Object.fromEntries(SYMPHONY.map((p) => [p.id, { x: 0.5, y: 0.5 }]));

  it.each(ARRANGEMENT_PRESET_IDS.filter((id) => id !== "original"))("%s seats every part on the stage", (preset) => {
    const seats = arrangementPositions(preset, SYMPHONY, undefined, original);
    for (const p of SYMPHONY) {
      const s = seats[p.id];
      expect(s, p.name).toBeDefined();
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(1);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThanOrEqual(1);
    }
  });

  it("symphony is the default seating plan", () => {
    expect(arrangementPositions("symphony", SYMPHONY, undefined, original)).toEqual(defaultPositions(SYMPHONY));
  });

  it("original returns the positions it was opened with", () => {
    expect(arrangementPositions("original", SYMPHONY, undefined, original)).toEqual(original);
  });

  it("presets place parts apart from each other", () => {
    for (const preset of ARRANGEMENT_PRESET_IDS.filter((id) => id !== "original")) {
      const seats = Object.values(arrangementPositions(preset, parts("Violin I", "Violin II", "Viola", "Cello"), undefined, {}));
      const keys = new Set(seats.map((s) => `${s.x.toFixed(3)},${s.y.toFixed(3)}`));
      expect(keys.size, preset).toBe(seats.length);
    }
  });
});

/** A realistic mixed score of n parts: strings, winds, brass, percussion and keyboards in proportion, with numbered doubles. */
function mixed(n: number): Instrument[] {
  const pool = [
    "Violin I", "Violin II", "Viola", "Cello", "Contrabass", "Flute", "Oboe", "Clarinet in Bb", "Bassoon",
    "Horn in F", "Trumpet in C", "Trombone", "Tuba", "Timpani", "Snare Drum", "Cymbals", "Harp", "Piano",
    "Celesta", "Piccolo", "English Horn", "Bass Clarinet", "Contrabassoon", "Glockenspiel", "Xylophone", "Organ",
  ];
  const names = Array.from({ length: n }, (_, i) => {
    const base = pool[i % pool.length];
    const round = Math.floor(i / pool.length);
    return round === 0 ? base : `${base} ${round + 1}`;
  });
  return parts(...names);
}

/** The export legend's corner box (ladder only, as drawn with labels on), normalized to the 1280 × 720 export stage. */
function legendBox() {
  // Lora italic glyphs at 15 px are about 0.55 em per letter; a fixed-width estimate is enough for a keep-out box
  const ctx = {
    font: "",
    save() {},
    restore() {},
    measureText: (t: string) => ({ width: t.length * 8.5 }),
  };
  // the corner now holds only the color key (the pp → fff ladder is gone, ADR 0049): measure it with every section listed
  const b = legendBounds(ctx as never, { width: 1280, height: 720, sectionColors: {} as never, sectionsPresent: ["Strings", "Woodwinds", "Brass", "Percussion"] });
  return { right: (b.x + b.width) / 1280, bottom: (b.y + b.height) / 720 };
}

describe("seats stay on the stage", () => {
  const presets = ARRANGEMENT_PRESET_IDS.filter((id) => id !== "original");
  const box = legendBox();

  it("the legend box is the top-left corner", () => {
    expect(box.right).toBeGreaterThan(LEGEND_METRICS.x / 1280);
    // a four-section key ends a few pixels below the safe area's top edge, so the corner is checked seat by seat below
    expect(box.bottom).toBeLessThan(STAGE_SAFE.top + 0.03);
  });

  describe.each([1, 14, 64])("%i parts", (n) => {
    const instruments = mixed(n);
    it.each(presets)("%s: inside STAGE_SAFE, no shared seats, clear of the legend", (preset) => {
      const seats = arrangementPositions(preset, instruments, undefined, {});
      const list = instruments.map((p) => seats[p.id]);
      for (const [i, s] of list.entries()) {
        expect(s, instruments[i].name).toBeDefined();
        expect(s.x, instruments[i].name).toBeGreaterThanOrEqual(STAGE_SAFE.left - 1e-9);
        expect(s.x, instruments[i].name).toBeLessThanOrEqual(STAGE_SAFE.right + 1e-9);
        expect(s.y, instruments[i].name).toBeGreaterThanOrEqual(STAGE_SAFE.top - 1e-9);
        expect(s.y, instruments[i].name).toBeLessThanOrEqual(STAGE_SAFE.bottom + 1e-9);
        expect(s.x < box.right && s.y < box.bottom, `${instruments[i].name} under the legend`).toBe(false);
      }
      const keys = new Set(list.map((s) => `${s.x.toFixed(3)},${s.y.toFixed(3)}`));
      expect(keys.size).toBe(list.length);
    });
  });

  it("gives a second part with a fixed seat's name its own seat", () => {
    const seats = defaultPositions(parts("Violin I", "Violin I", "Cello 1", "Cello 2", "Cello 3"));
    const keys = new Set(Object.values(seats).map((s) => `${s.x.toFixed(3)},${s.y.toFixed(3)}`));
    expect(keys.size).toBe(5);
  });

  it("seats Other parts beside the strings, not stacked on the edge", () => {
    const seats = defaultPositions(parts("Violin I", "Violin II", "Viola", "Cello", "Harp", "Piano", "Synth", "Organ"));
    const others = ["P5", "P6", "P7", "P8"].map((id) => seats[id]);
    const xs = new Set(others.map((s) => s.x.toFixed(3)));
    expect(xs.size).toBe(4);
    for (const s of others) {
      expect(s.x).toBeLessThan(0.5);
      expect(s.x).toBeGreaterThan(STAGE_SAFE.left);
    }
  });

  it("fits a layout as a whole, keeping its shape", () => {
    const raw = { a: { x: -0.2, y: 0.5 }, b: { x: 0.5, y: 0.1 }, c: { x: 0.8, y: 0.8 } };
    const fit = fitToStage(raw);
    // one uniform scale (and a shift): ratios of distances are kept
    const d = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);
    expect(d(fit.a, fit.b) / d(fit.b, fit.c)).toBeCloseTo(d(raw.a, raw.b) / d(raw.b, raw.c), 6);
    for (const p of Object.values(fit)) {
      expect(p.x).toBeGreaterThanOrEqual(STAGE_SAFE.left - 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(STAGE_SAFE.top - 1e-9);
    }
    // a layout already inside comes back as is
    const inside = { a: { x: 0.4, y: 0.5 }, b: { x: CONDUCTOR.x, y: 0.8 } };
    expect(fitToStage(inside)).toBe(inside);
  });

  it("keeps the full symphony at its drawn size (the guide arcs match the seats)", () => {
    const seats = defaultPositions(SYMPHONY);
    const violin = seats.P20;
    // Violin I's fixed seat: radius 0.3 at -0.95 rad, unscaled
    expect(violin.x).toBeCloseTo(0.5 - Math.sin(0.95) * 0.3, 6);
  });
});
