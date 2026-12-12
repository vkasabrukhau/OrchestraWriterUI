"use client";

import { useEffect } from "react";
import { usePreferences } from "@/lib/store/preferences";

/** Mirrors the reduced-motion preference onto <html>, where globals.css turns fades into switches. */
export function ThemeSync() {
  const reducedMotion = usePreferences((s) => s.reducedMotion);
  useEffect(() => {
    document.documentElement.setAttribute("data-reduced-motion", String(reducedMotion));
  }, [reducedMotion]);
  return null;
}
