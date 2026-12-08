import { describe, expect, it } from "vitest";
import type { InfoMap, Instrument, Note } from "@/shared/info-map";
import { flatRule, resolveGroups, type ColorRule, type Transform } from "@/shared/display";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { composeFrame, displayLayer, envelope, GlowTrack, hexToLch, lchToRgb, NEUTRAL_DRIVE, prepareEvents, ruleStrip, seatFor } from "@/lib/visualizer/glow";
import { hexToRgb01, rgbToLch } from "@/lib/visualizer/glow/color-rule";
import type { DisplaySettings } from "@/shared/project-file";

function note(time: number, duration: number, pitch: number, extra: Partial<Note> = {}): Note {
  return { time, duration, pitch, dynamics: "mf", styleMarking: null, measure: 1, ...extra };
}
const inst = (id: string, section: Instrument["section"], notes: Note[]): Instrument => ({ id, name: id, shortName: id, section, notes });
const map = (instruments: Instrument[]): InfoMap => ({ instruments, measures: [{ number: 1, startTime: 0, duration: 20 }], duration: 20, tempo: 120, timeSignature: "4/4", warnings: [] });

const infoMap = map([
  inst("low", "Strings", [note(0, 10, 40, { dynamics: "pp" })]),
  inst("high", "Strings", [note(0, 10, 84, { dynamics: "ff" })]),
  inst("tpt", "Brass", [note(0, 10, 67)]),
]);
const events = prepareEvents(infoMap, null);
const track = new GlowTrack(events, NEUTRAL_DRIVE);

const frame = (display: DisplaySettings, time = 5, extra: Partial<Parameters<typeof composeFrame>[4]> = {}) =>
  composeFrame(events, NEUTRAL_DRIVE, track, displayLayer(infoMap, display), { time, reducedMotion: false, ...extra });
const orb = (c: ReturnType<typeof frame>, id: string) => c.frame.orbs.find((o) => o.id === id)!;

const withGroups = (d: DisplaySettings, rule: (base: string) => ColorRule): DisplaySettings => {
  const { groups, groupOf } = resolveGroups(infoMap.instruments, d);
  return { ...d, groups: groups.map((g) => ({ ...g, rule: rule(g.rule.hue.base) })), groupOf };
};

describe("color rules in the renderer", () => {
  it("saved default groups draw exactly what no groups draw (the untouched path)", () => {
    const d = defaultDisplay(infoMap);
    const plain = frame(d);
    const saved = frame(withGroups(d, (b) => flatRule(b)));
    expect(saved.frame).toEqual(plain.frame);
    expect(plain.remapped.size).toBe(0);
  });

  it("hue by pitch spreads a group from low to high across the group's range", () => {
    const d = withGroups(defaultDisplay(infoMap), (b) => ({ ...flatRule(b), hue: { base: b, by: "pitch", spread: 40 } }));
    const c = frame(d);
    const base = hexToLch(d.groups![0].rule.hue.base)[2];
    const hue = (id: string) => rgbToLch(orb(c, id).color)[2];
    const diff = (a: number, b: number) => ((a - b + 540) % 360) - 180;
    expect(diff(hue("low"), base)).toBeLessThan(-30);
    expect(diff(hue("high"), base)).toBeGreaterThan(30);
    expect(c.colors.get("low")).toEqual(orb(c, "low").color);
  });

  it("fixed brightness evens out pp and ff, but a part that isn't playing stays at rest", () => {
    const d = withGroups(defaultDisplay(infoMap), (b) => ({ ...flatRule(b), brightness: { by: "none", from: 0.7, to: 0.7 } }));
    const playing = frame(d, 5);
    expect(orb(playing, "low").opacity).toBeCloseTo(orb(playing, "high").opacity, 2);
    expect(playing.remapped.has("low")).toBe(true);
    const plain = frame(defaultDisplay(infoMap), 5);
    expect(orb(plain, "low").opacity).toBeLessThan(orb(plain, "high").opacity - 0.2);
    const silent = frame(d, 15);
    expect(orb(silent, "low").opacity).toBeCloseTo(0.1, 2);
  });

  it("the preview strip runs from one end of the spread to the other", () => {
    const strip = ruleStrip({ ...flatRule("#e2b04c"), hue: { base: "#e2b04c", by: "pitch", spread: 30 } }, "#e2b04c", 3);
    expect(strip[1]).toBe("#e2b04c");
    expect(strip[0]).not.toBe(strip[2]);
  });

  it("OKLCH round-trips a hex color", () => {
    const rgb = hexToRgb01("#5cba9a");
    const back = lchToRgb(rgbToLch(rgb));
    back.forEach((v, i) => expect(v).toBeCloseTo(rgb[i], 6));
  });
});

const clip = (over: Partial<Transform>): Transform => ({ id: "t", name: "T", start: 2, end: 8, fadeIn: 1, fadeOut: 1, combine: "replace", targets: { kind: "all" }, ...over });

describe("transforms", () => {
  it("envelope: 0 outside, ramps over the fades, a step under reduced motion", () => {
    const t = clip({});
    expect(envelope(t, 1.9, false)).toBe(0);
    expect(envelope(t, 2.5, false)).toBeCloseTo(0.5);
    expect(envelope(t, 5, false)).toBe(1);
    expect(envelope(t, 7.5, false)).toBeCloseTo(0.5);
    expect(envelope(t, 8, false)).toBe(0);
    expect(envelope(t, 2.1, true)).toBe(1);
  });

  it("replace sets a color for its targets during the clip, by score time", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ targets: { kind: "parts", ids: ["tpt"] }, rule: { hue: { base: "#2040ff", by: "none", spread: 0 } } })] };
    const inside = frame(d, 5);
    expect(rgbToLch(orb(inside, "tpt").color)[2]).toBeCloseTo(hexToLch("#2040ff")[2], 0);
    expect(orb(inside, "low").color).toEqual(orb(frame(defaultDisplay(infoMap), 5), "low").color);
    // the same transport time, a score time outside the clip: no change
    const outside = frame(d, 5, { scoreTime: 12 });
    expect(orb(outside, "tpt").color).toEqual(orb(frame(defaultDisplay(infoMap), 5), "tpt").color);
  });

  it("add shifts the hue on top of what's below", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", shift: { hue: 60, saturation: 0, brightness: 0 } })] };
    const c = frame(d, 5);
    const before = rgbToLch(orb(frame(defaultDisplay(infoMap), 5), "tpt").color)[2];
    const diff = ((rgbToLch(orb(c, "tpt").color)[2] - before + 540) % 360) - 180;
    // sRGB clipping can bend a strong shift by a few degrees
    expect(Math.abs(diff - 60)).toBeLessThan(4);
  });

  it("size multiplies the glow while the clip is on", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", size: 2 })] };
    expect(orb(frame(d, 5), "tpt").radius).toBeCloseTo(orb(frame(defaultDisplay(infoMap), 5), "tpt").radius * 2, 6);
  });
});

describe("pull toward a point", () => {
  const point = { x: 0.5, y: 0.3, strength: 1 };

  it("moves a part 60 % of the way at full strength, and a drag can invert it exactly", () => {
    const d0 = defaultDisplay(infoMap);
    const d = { ...d0, reducedMotion: true, movement: { shake: 1, together: 1, pull: point } };
    const c = frame(d, 5, { reducedMotion: true });
    const seat = d.positions.tpt;
    const pull = c.pulls.get("tpt")!;
    expect(pull.a).toBeCloseTo(0.4);
    const drawn = { x: pull.a * seat.x + pull.bx, y: pull.a * seat.y + pull.by };
    expect(drawn.x).toBeCloseTo(seat.x + 0.6 * (point.x - seat.x), 6);
    expect(drawn.y).toBeCloseTo(seat.y + 0.6 * (point.y - seat.y), 6);
    const back = seatFor(drawn, pull.a, pull.bx, pull.by);
    expect(back.x).toBeCloseTo(seat.x, 9);
    expect(back.y).toBeCloseTo(seat.y, 9);
    const r = c.rendered.find((x) => x.id === "tpt")!;
    expect(r.x).toBeCloseTo(drawn.x, 6);
  });

  it("only moves its targets, and a transform's pull fades with the clip", () => {
    const d = { ...defaultDisplay(infoMap), movement: { shake: 1, together: 1, pull: point, pullTargets: { kind: "sections" as const, ids: ["Brass" as const] } } };
    const c = frame(d, 5);
    expect(c.pulls.has("tpt")).toBe(true);
    expect(c.pulls.has("low")).toBe(false);
    const t = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", movement: { pull: point } })] };
    expect(frame(t, 2.5).pulls.get("tpt")!.a).toBeCloseTo(1 - 0.6 * 0.5);
    expect(frame(t, 9).pulls.has("tpt")).toBe(false);
  });
});
