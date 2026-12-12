"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, X } from "lucide-react";
import { create } from "zustand";
import type { TourPage } from "@/shared/api";
import { usePreferences } from "@/lib/store/preferences";
import { cx } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { Tooltip } from "@/components/ui/Tooltip";
import type { TourStep } from "./steps";
import { MarkerGlyph } from "@/components/sync/markers/MarkerIcon";

/**
 * The spotlight walkthrough (ADR 0048): the page fades toward paper, one
 * feature keeps its ink inside a cut-out, and a small box beside it names it
 * in a sentence or two.
 * Back / Next / Skip, or ← → Enter Esc. The lit feature can be used while it
 * runs; the rest of the page can't be clicked. Spots appear in place (a short
 * fade), never sliding from the last one. It starts by itself on a user's first visit to the page
 * (remembered on the profile, `preferences.toursDone`) and again from the
 * ? button in the corner.
 *
 * Its look follows the "Paper and ink" design language: the veil is the
 * page's own paper, never a dark scrim; the ring and the tags use the one
 * functional blue for "look here" (`--mark`, or the accent where a theme
 * has no `--mark`); the box is a borderless sheet with one primary action.
 */
export const useTour = create<{ page: TourPage | null; start: (page: TourPage) => void; stop: () => void }>((set) => ({
  page: null,
  start: (page) => set({ page }),
  stop: () => set({ page: null }),
}));

const PAD = 6;
const GAP = 12;
const CARD_W = 300;
const MARGIN = 12;

/** What is not lit is washed toward the page's paper. A token mix, so it follows the theme. */
const VEIL = "color-mix(in srgb, var(--paper) 74%, transparent)";
/** "Look here": the ring around the lit feature and the tags on it. */
const MARK = "var(--mark, var(--brass))";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The lit area: every match joined, each clipped to what its scrolling ancestors show. */
function measure(selector: string): Rect | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
  let box: { l: number; t: number; r: number; b: number } | null = null;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    let l = r.left,
      t = r.top,
      rt = r.right,
      b = r.bottom;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (/(auto|scroll|hidden)/.test(st.overflowY + st.overflowX)) {
        const pr = p.getBoundingClientRect();
        l = Math.max(l, pr.left);
        t = Math.max(t, pr.top);
        rt = Math.min(rt, pr.right);
        b = Math.min(b, pr.bottom);
      }
    }
    l = Math.max(l, 0);
    t = Math.max(t, 0);
    rt = Math.min(rt, window.innerWidth);
    b = Math.min(b, window.innerHeight);
    if (rt - l < 2 || b - t < 2) continue;
    box = box ? { l: Math.min(box.l, l), t: Math.min(box.t, t), r: Math.max(box.r, rt), b: Math.max(box.b, b) } : { l, t, r: rt, b };
  }
  return box ? { x: box.l - PAD, y: box.t - PAD, w: box.r - box.l + PAD * 2, h: box.b - box.t + PAD * 2 } : null;
}

const same = (a: Rect | null, b: Rect | null) => a === b || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5);

type Side = "right" | "left" | "bottom" | "top";

/**
 * Where the box goes: the side with the most room that fits it, then kept on
 * screen. It sits a hair from the ring, which is what ties the two together.
 */
function place(target: Rect, card: { w: number; h: number }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const room: Record<Side, number> = {
    right: vw - (target.x + target.w) - GAP - MARGIN - card.w,
    left: target.x - GAP - MARGIN - card.w,
    bottom: vh - (target.y + target.h) - GAP - MARGIN - card.h,
    top: target.y - GAP - MARGIN - card.h,
  };
  const order: Side[] = ["right", "left", "bottom", "top"];
  const fits = order.filter((s) => room[s] >= 0);
  // nothing fits beside a big area (a whole panel): sit inside its corner instead
  const side: Side | "inside" = fits.length > 0 ? fits.reduce((a, b) => (room[b] > room[a] ? b : a)) : "inside";
  const cx = target.x + target.w / 2;
  const cy = target.y + target.h / 2;
  let x: number, y: number;
  if (side === "right") [x, y] = [target.x + target.w + GAP, cy - card.h / 2];
  else if (side === "left") [x, y] = [target.x - GAP - card.w, cy - card.h / 2];
  else if (side === "bottom") [x, y] = [cx - card.w / 2, target.y + target.h + GAP];
  else if (side === "top") [x, y] = [cx - card.w / 2, target.y - GAP - card.h];
  else [x, y] = [target.x + target.w - card.w - GAP, target.y + target.h - card.h - GAP];
  x = Math.max(MARGIN, Math.min(vw - card.w - MARGIN, x));
  y = Math.max(MARGIN, Math.min(vh - card.h - MARGIN, y));
  return { x, y };
}

export function Tour({ page, steps, ready = true, onStart, onEnd }: { page: TourPage; steps: TourStep[]; ready?: boolean; onStart?: () => void; onEnd?: () => void }) {
  const active = useTour((s) => s.page === page);
  const hydrated = usePreferences((s) => s.hydrated);
  const done = usePreferences((s) => s.toursDone.includes(page));

  // first visit: start by itself once the profile says it hasn't been seen (finishing or skipping saves that)
  useEffect(() => {
    if (!ready || !hydrated || done) return;
    useTour.getState().start(page);
  }, [ready, hydrated, done, page]);

  // leaving the page ends it
  useEffect(() => () => void (useTour.getState().page === page && useTour.getState().stop()), [page]);

  if (!active || !ready) return null;
  return <TourOverlay page={page} steps={steps} onStart={onStart} onEnd={onEnd} />;
}

function TourOverlay({ page, steps, onStart, onEnd }: { page: TourPage; steps: TourStep[]; onStart?: () => void; onEnd?: () => void }) {
  const [index, setIndex] = useState(0);
  const dir = useRef<1 | -1>(1);
  // the lit area, and the step it was found for (the box shows only once its own step is found)
  const [found, setFound] = useState<{ index: number; rect: Rect } | null>(null);
  const rect = found?.rect ?? null;
  const ready = found?.index === index;
  const [callouts, setCallouts] = useState<Array<{ x: number; y: number; label: string; kind: "label" | "marker" }>>([]);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [card, setCard] = useState({ w: CARD_W, h: 160 });
  const reduced = usePreferences((s) => s.reducedMotion);
  const step = steps[index];

  // once per run (the callbacks are module-level, stable)
  useEffect(() => {
    onStart?.();
    return () => onEnd?.();
  }, [onStart, onEnd]);

  const finish = () => {
    usePreferences.getState().setTourDone(page);
    useTour.getState().stop();
  };
  const go = (to: number) => {
    if (to >= steps.length) return finish();
    if (to < 0) return;
    dir.current = to >= index ? 1 : -1;
    setCallouts([]);
    setIndex(to);
  };

  // open what the step needs, then find it (a step with nothing to light is skipped)
  useEffect(() => {
    if (!step) return;
    step.prepare?.();
    let frames = 0;
    let raf = 0;
    let scrolled = false;
    const tick = () => {
      const first = document.querySelector<HTMLElement>(step.target.split(",")[0]!);
      if (first && !scrolled) {
        scrolled = true;
        first.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      const r = measure(step.target);
      if (r) {
        setFound((prev) => (prev && prev.index === index && same(prev.rect, r) ? prev : { index, rect: r }));
        const next = (step.callouts ?? []).flatMap((c) => {
          const el = document.querySelector<HTMLElement>(c.target);
          if (!el || getComputedStyle(el).opacity === "0") return [];
          const b = el.getBoundingClientRect();
          if (b.width === 0 && b.height === 0) return [];
          return [{ x: b.left + b.width / 2, y: b.top, label: c.label, kind: c.kind ?? "label" }];
        });
        setCallouts((prev) => (prev.length === next.length && prev.every((p, i) => Math.abs(p.x - next[i]!.x) < 0.5 && Math.abs(p.y - next[i]!.y) < 0.5) ? prev : next));
      } else if (++frames > 30) {
        const to = index + dir.current;
        if (to >= steps.length) return finish();
        if (to < 0) return go(index + 1);
        setIndex(to);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const r = { w: el.offsetWidth, h: el.offsetHeight };
    setCard((prev) => (prev.w === r.w && prev.h === r.h ? prev : r));
  }, [index, rect]);

  useEffect(() => {
    if (ready) nextRef.current?.focus({ preventScroll: true });
  }, [index, ready]);

  // its keys (← → Enter Esc) act unless you're working in the lit area or typing; everything else goes to the page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (cardRef.current?.contains(t)) {
        if (e.key === "Enter" || e.key === " ") return;
      } else {
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
        if (t && t !== document.body && step && Array.from(document.querySelectorAll(step.target)).some((el) => el.contains(t))) return;
      }
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight" || e.key === "Enter") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!step) return null;
  const pos = rect && ready ? place(rect, card) : null;
  // each spot appears where it is, no sliding: the ring and tags fade in, the box pops in
  const appear = reduced ? "" : "fade-in";
  const popIn = reduced ? "" : "pop-in";
  const vw = typeof window === "undefined" ? 0 : window.innerWidth;
  const vh = typeof window === "undefined" ? 0 : window.innerHeight;
  const last = index === steps.length - 1;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[80]" data-tour-overlay>
      {/* the page outside the lit area can't be clicked; inside it works as usual. The dimming is the cut-out's shadow. */}
      {rect ? (
        <>
          {[
            { left: 0, top: 0, width: vw, height: Math.max(0, rect.y) },
            { left: 0, top: rect.y + rect.h, width: vw, height: Math.max(0, vh - rect.y - rect.h) },
            { left: 0, top: rect.y, width: Math.max(0, rect.x), height: rect.h },
            { left: rect.x + rect.w, top: rect.y, width: Math.max(0, vw - rect.x - rect.w), height: rect.h },
          ].map((b, i) => (
            <div key={i} className="pointer-events-auto absolute" style={b} onPointerDown={(e) => e.preventDefault()} />
          ))}
          <div aria-hidden className="pointer-events-none absolute rounded-[10px]" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, boxShadow: `0 0 0 200vmax ${VEIL}` }} />
          {ready && (
            <div
              key={`ring-${index}`}
              aria-hidden
              className={cx("pointer-events-none absolute rounded-[10px]", appear)}
              style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, boxShadow: `0 0 0 1.5px ${MARK}, var(--shadow-lg)` }}
            />
          )}
        </>
      ) : (
        <div aria-hidden className="pointer-events-auto absolute inset-0" style={{ background: VEIL }} onPointerDown={(e) => e.preventDefault()} />
      )}
      {ready &&
        callouts.map((c) =>
          c.kind === "marker" ? (
            <div key={`${index}-${c.label}`} aria-hidden className={cx("pointer-events-none absolute flex items-start gap-1.5", appear)} style={{ left: c.x - 8, top: c.y + 2 }}>
              <MarkerGlyph state="pending" size={16} />
              <span className="mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-paper shadow-sm" style={{ background: MARK }}>
                {c.label}
              </span>
            </div>
          ) : (
            <span
              key={`${index}-${c.label}`}
              aria-hidden
              className={cx("pointer-events-none absolute rounded-full px-2 py-0.5 text-[11px] font-medium text-paper shadow-sm", appear)}
              style={{ left: c.x + 6, top: c.y + 8, background: MARK }}
            >
              ← {c.label}
            </span>
          ),
        )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        key={`card-${index}`}
        className={cx("pointer-events-auto absolute w-[300px] rounded-[var(--radius-lg)] bg-paper-2 p-4 shadow-[var(--shadow-lg)]", popIn, !pos && "invisible")}
        style={pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0 }}
      >
        <div className="flex items-start gap-2">
          <h2 id="tour-title" className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-ink">
            {step.title}
          </h2>
          {!last && (
            <button
              type="button"
              onClick={finish}
              aria-label="Skip walkthrough"
              title="Skip walkthrough"
              className="press focus-round -mr-1.5 -mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-paper-3 hover:text-ink"
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
        <p id="tour-text" className="mt-1 text-[13px] leading-relaxed text-ink-2">
          {step.text}
          {step.keys && (
            <span className="ml-1.5 inline-flex gap-1 align-middle">
              {step.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          )}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <p className="tnum whitespace-nowrap text-[11px] text-ink-3">
            {index + 1} of {steps.length}
          </p>
          <span className="ml-auto" />
          {index > 0 && (
            <Button size="sm" variant="ghost" onClick={() => go(index - 1)}>
              Back
            </Button>
          )}
          <Button ref={nextRef} size="sm" onClick={() => go(index + 1)}>
            {last ? "Done" : "Next"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The ? in the corner: replays this page's walkthrough. */
export function HelpButton({ page, className }: { page: TourPage; className?: string }) {
  return (
    <Tooltip label="Replay the walkthrough" side="left">
      <button
        type="button"
        data-tour="help"
        onClick={() => useTour.getState().start(page)}
        aria-label="Replay the walkthrough"
        className={cx(
          "press focus-round fixed bottom-4 right-4 z-40 grid h-9 w-9 place-items-center rounded-full bg-paper-2 text-ink-3 shadow-md transition-colors hover:text-ink",
          className,
        )}
      >
        <CircleHelp size={18} aria-hidden />
      </button>
    </Tooltip>
  );
}
