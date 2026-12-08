import { describe, expect, it, vi } from "vitest";
import { beginDrag, cancelActiveDrag, dragActive, endDrag } from "@/lib/editor/drag";

describe("the active drag", () => {
  it("cancels once, and not after it ended", () => {
    const cancel = vi.fn();
    const t = beginDrag({ cancel });
    expect(dragActive()).toBe(true);
    expect(cancelActiveDrag()).toBe(true);
    expect(cancelActiveDrag()).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    endDrag(t);
    const u = beginDrag({ cancel });
    endDrag(u);
    expect(cancelActiveDrag()).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("a new drag cancels one left open; an old token can't end the new one", () => {
    const first = vi.fn();
    const a = beginDrag({ cancel: first });
    const b = beginDrag({ cancel: vi.fn() });
    expect(first).toHaveBeenCalledTimes(1);
    endDrag(a);
    expect(dragActive()).toBe(true);
    endDrag(b);
    expect(dragActive()).toBe(false);
  });
});
