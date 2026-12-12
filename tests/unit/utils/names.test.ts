import { describe, expect, it } from "vitest";
import { nextFreeName, sameName } from "@/lib/utils/names";
import { nextClipName } from "@/lib/store/effect-clips";
import type { EffectClip } from "@/shared/effect-clips";

describe("nextFreeName", () => {
  it("starts at 1 and takes the lowest unused number", () => {
    expect(nextFreeName("Group", [])).toBe("Group 1");
    expect(nextFreeName("Group", ["Group 1", "Group 3"])).toBe("Group 2");
    expect(nextFreeName("Group", ["Group 1", "Group 2"])).toBe("Group 3");
  });

  it("never repeats a name still in use after others were deleted", () => {
    // 26 groups made, 1–25 deleted: a count-based name would be "Group 2", then "Group 26" twice
    expect(nextFreeName("Group", ["Strings", "Group 26"])).toBe("Group 1");
    const names = ["Group 26"];
    for (let i = 0; i < 30; i++) names.push(nextFreeName("Group", names));
    expect(new Set(names).size).toBe(names.length);
  });

  it("matches case-insensitively and ignores surrounding spaces, but only the exact pattern", () => {
    expect(nextFreeName("Group", ["group 1", " GROUP 2 "])).toBe("Group 3");
    expect(nextFreeName("Group", ["Group 1a", "My Group 1", "Group1", "Group  1"])).toBe("Group 1");
  });

  it("escapes the prefix", () => {
    expect(nextFreeName("A.b (x)", ["A.b (x) 1", "Axb (x) 2"])).toBe("A.b (x) 2");
  });

  it("names effect clips the same way", () => {
    const clip = (name: string) => ({ name }) as EffectClip;
    expect(nextClipName([clip("Effect 1"), clip("effect 2"), clip("Glow")])).toBe("Effect 3");
  });
});

describe("sameName", () => {
  it("is trimmed and case-insensitive", () => {
    expect(sameName(" strings", "Strings ")).toBe(true);
    expect(sameName("Strings", "String")).toBe(false);
  });
});
