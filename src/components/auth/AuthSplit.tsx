"use client";

import { useCallback, useMemo, useRef } from "react";
import { Logo } from "@/components/brand/Logo";
import { Aurora } from "@/components/brand/Aurora";
import { Stage } from "@/components/visualizer/Stage";
import { buildMockInfoMap } from "@/lib/mock/info-map";
import { BEETHOVEN_5 } from "@/lib/mock/scores";
import { defaultDisplay } from "@/lib/store/project";
import { Dyn } from "@/components/music/Dyn";

/**
 * Auth frame: the form on paper, the stage alive beside it and the larger of
 * the two. The demo stage loops a stretch of the mock Beethoven info map with
 * an ambient clock (on purpose: it is decoration, not the visitor's data).
 */
export function AuthSplit({ children }: { children: React.ReactNode }) {
  const infoMap = useMemo(() => buildMockInfoMap({ ...BEETHOVEN_5, measures: 160, durationSec: 140 }), []);
  const display = useMemo(() => ({ ...defaultDisplay(infoMap), labelMode: "sections" as const }), [infoMap]);
  const startRef = useRef<number | null>(null);
  const clock = useCallback(() => {
    if (startRef.current === null) startRef.current = performance.now();
    return ((performance.now() - startRef.current) / 1000 + 12) % 140;
  }, []);

  return (
    <div className="relative grid min-h-screen flex-1 overflow-hidden lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
      <Aurora subtle />
      <div className="relative z-10 flex flex-col px-6 py-6 md:px-12">
        <Logo href="/sign-in" />
        <div className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-sm lg:mx-0">{children}</div>
        </div>
        <p className="text-xs text-ink-3">© 2026 Orchestra Visualizer</p>
      </div>

      <div className="relative z-10 hidden flex-col justify-center py-10 pr-10 lg:flex xl:py-14 xl:pr-14">
        <Stage infoMap={infoMap} display={display} clock={clock} showLegend />
        <p className="mt-5 text-[13px] leading-relaxed text-ink-3">
          Color deepens with the written dynamic, <Dyn value="pp" size="sm" className="text-ink-2" /> to <Dyn value="fff" size="sm" className="text-ink-2" />; hue names the
          section.
        </p>
      </div>
    </div>
  );
}
