import { describe, expect, it } from "vitest";
import { initialPhase, stackRows } from "@/lib/store/customize-ui";

describe("initialPhase", () => {
  it("opens the editor for confirmed setups and for projects from before the setup flow", () => {
    expect(initialPhase({ confirmed: true })).toBe("editor");
    expect(initialPhase(undefined)).toBe("editor");
  });

  it("opens Arrangement for a new project (no style chooser)", () => {
    expect(initialPhase({ confirmed: false })).toBe("arrangement");
  });
});

describe("stackRows", () => {
  it("puts overlapping clips on separate rows and reuses free rows", () => {
    const rows = stackRows([
      { id: "a", start: 0, end: 10 },
      { id: "b", start: 5, end: 15 },
      { id: "c", start: 12, end: 20 },
      { id: "d", start: 6, end: 8 },
    ]);
    expect(rows.get("a")).toBe(0);
    expect(rows.get("b")).toBe(1);
    expect(rows.get("d")).toBe(2);
    expect(rows.get("c")).toBe(0);
  });
});
