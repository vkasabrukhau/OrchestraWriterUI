"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

export interface Thumb {
  left: number;
  width: number;
}

/**
 * Where the selected item sits inside `root`, for one raised thumb that slides
 * to it (Segmented, the app's tabs, the project steps). `root` must be
 * positioned. Null until measured, when nothing matches `selector`, and where
 * there is no layout (a hidden panel, a test DOM): the caller then gives the
 * selected item the thumb's look itself.
 *
 * `key` is whatever changes the selection or the items' widths.
 */
export function useThumb(root: RefObject<HTMLElement | null>, selector: string, key: unknown): Thumb | null {
  const [thumb, setThumb] = useState<Thumb | null>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>(selector);
      let next: Thumb | null = null;
      if (on && on.offsetWidth > 0) {
        // layout boxes, not painted ones: an item scaled while it is pressed must not move the thumb
        let left = 0;
        let node: HTMLElement | null = on;
        while (node && node !== el) {
          left += node.offsetLeft;
          node = node.offsetParent as HTMLElement | null;
        }
        if (node === el) next = { left, width: on.offsetWidth };
      }
      setThumb((prev) => (prev?.left === next?.left && prev?.width === next?.width ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [root, selector, key]);

  return thumb;
}
