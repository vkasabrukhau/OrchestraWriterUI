import { describe, expect, it } from "vitest";
import type { Instrument } from "@/shared/info-map";
import { ARRANGEMENT_PRESET_IDS } from "@/shared/arrangement";
import { sectionForInstrumentName } from "@/shared/sections";
import { arrangementPositions, detectArrangement } from "@/lib/visualizer/arrangements";
import { defaultPositions } from "@/lib/visualizer/seating";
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
