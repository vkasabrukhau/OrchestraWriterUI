"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, CheckCircle2, Circle, CircleHelp, X } from "lucide-react";
import { appliedOf, pendingOf } from "@/shared/sync";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { usePreferences } from "@/lib/store/preferences";
import { useSyncUi } from "@/lib/store/sync-ui";
import { cx } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Collapsible } from "@/components/ui/Collapsible";
import { Dialog } from "@/components/ui/Dialog";
import { Kbd } from "@/components/ui/Kbd";
import type { TooltipSide } from "@/components/ui/Tooltip";
import { ToolButton } from "../workspace/tools";
import { GUIDE_INTRO, GUIDE_KEYS, GUIDE_STEPS, type GuideSnapshot } from "./content";
import { useMarkerGuide } from "./useMarkerGuide";

/** What the walkthrough watches: the selection, playback and the marker lists. */
export function useGuideSnapshot(): GuideSnapshot {
  const selected = useSyncUi((s) => s.selected);
  const playing = usePlayback((s) => s.playing);
  const sync = useProject((s) => s.sync);
  return useMemo(() => {
    const manual = sync?.manual ?? [];
    const applied = sync ? appliedOf(sync) : [];
    return {
      selected,
      playing,
      markers: manual.map((m) => ({ id: m.id, startSec: m.startSec })),
      pending: pendingOf(manual, applied).length,
      applied: applied.length,
    };
  }, [selected, playing, sync]);
}

/** The help button in the Sync sidebar: opens the whole guide. */
export function MarkerGuideButton({ side }: { side?: TooltipSide }) {
  const openReference = useMarkerGuide((s) => s.openReference);
  return (
    <ToolButton label="Marker guide" tip="Marker guide: how to place markers" size="md" side={side} onClick={openReference}>
      <CircleHelp size={15} />
    </ToolButton>
  );
}

/**
 * The guide's two dialogs. The intro opens by itself the first time a user
 * reaches the Sync workspace, and until they finish the walkthrough or say
 * they don't need it. The reference is the same guide to read.
 */
export function MarkerGuideDialogs() {
  const phase = useMarkerGuide((s) => s.phase);
  const { offer, begin, later, finish } = useMarkerGuide.getState();
  const hydrated = usePreferences((s) => s.hydrated);
  const done = usePreferences((s) => s.markerGuideDone);
  const now = useGuideSnapshot();

  // first visit: offer the walkthrough once the profile says whether it was done
  useEffect(() => {
    if (hydrated && !done) offer();
  }, [hydrated, done, offer]);
  // leaving Sync closes whatever was open; "Not now" is kept for the page session
  useEffect(() => () => useMarkerGuide.setState({ phase: "idle" }), []);

  return (
    <>
      <Dialog
        open={phase === "intro"}
        onClose={later}
        title={GUIDE_INTRO.title}
        description={GUIDE_INTRO.lead}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={finish}>
              Don&apos;t show again
            </Button>
            <Button variant="ghost" size="sm" onClick={later}>
              Not now
            </Button>
            <Button size="sm" onClick={() => begin(now)}>
              Start the walkthrough
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-ink-2">
          {GUIDE_INTRO.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <p className="mt-4 text-[12.5px] text-ink-3">You can open the guide again at any time with the help button at the top of the sidebar.</p>
      </Dialog>

      <Dialog
        open={phase === "reference"}
        onClose={() => useMarkerGuide.setState({ phase: "idle" })}
        width="lg"
        title="Marker guide"
        description={GUIDE_INTRO.lead}
        // the dialog's own close button closes it; the footer holds the one way forward
        footer={
          <Button size="sm" leading={<BookOpen size={13} />} onClick={() => begin(now)}>
            Start the walkthrough
          </Button>
        }
      >
        <div className="scroll-thin max-h-[56vh] space-y-5 overflow-y-auto pr-2 text-[13.5px] leading-relaxed text-ink-2">
          <ol className="space-y-5">
            {GUIDE_STEPS.map((s, i) => (
              <li key={s.id}>
                <h3 className="text-[14px] font-semibold text-ink">
                  <span className="tnum font-normal text-ink-3">{i + 1}.</span> {s.title}
                </h3>
                {s.body.map((p) => (
                  <p key={p} className="mt-1.5">
                    {p}
                  </p>
                ))}
                <p className="mt-1.5 text-ink">
                  <span className="font-medium">How:</span> {s.action}
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-ink-3">
                  {s.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          <section aria-labelledby="guide-keys">
            <h3 id="guide-keys" className="text-[14px] font-semibold text-ink">
              Keys
            </h3>
            <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[13px]">
              {GUIDE_KEYS.map((k) => (
                <div key={k.keys} className="contents">
                  <dt>
                    <Kbd>{k.keys}</Kbd>
                  </dt>
                  <dd>{k.does}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[12.5px] text-ink-3">A, P, [ and ] act on the note selected in the piano roll: click the roll first.</p>
          </section>
        </div>
      </Dialog>
    </>
  );
}

/**
 * The walkthrough, docked in the Sync sidebar so the score and the roll stay
 * free to work in. One step at a time: what it is about, the one thing to do,
 * and a tick when the user has done it. Steps can always be passed without
 * doing them; nothing here changes the project by itself.
 */
export function GuideCoach() {
  const phase = useMarkerGuide((s) => s.phase);
  const index = useMarkerGuide((s) => s.step);
  const completed = useMarkerGuide((s) => s.completed);
  const { go, observe, later, finish } = useMarkerGuide.getState();
  const now = useGuideSnapshot();
  const [tips, setTips] = useState(false);

  useEffect(() => {
    observe(now);
  }, [now, index, observe]);

  if (phase !== "coach") return null;
  const step = GUIDE_STEPS[index];
  const done = completed.includes(step.id);
  const last = index === GUIDE_STEPS.length - 1;
  const move = (to: number) => {
    setTips(false);
    go(to, now);
  };

  return (
    // the same blue wash as the part of the workspace the step outlines (globals.css, [data-guide-target])
    <section aria-label="Marker guide walkthrough" data-testid="marker-guide-coach" className="fade-up scroll-thin max-h-[46vh] overflow-y-auto rounded-[var(--radius)] bg-mark-soft p-3 text-[12.5px] leading-relaxed text-ink-2">
      <div className="flex items-center gap-2">
        <p className="text-[11px] text-ink-3">
          Marker guide · <span className="tnum">step {index + 1} of {GUIDE_STEPS.length}</span>
        </p>
        <ToolButton label="Exit guide" className="-mr-1 -mt-1 ml-auto" onClick={later}>
          <X size={13} />
        </ToolButton>
      </div>
      <div className="mt-1.5 flex gap-1" aria-hidden>
        {GUIDE_STEPS.map((s, i) => (
          <span key={s.id} className={cx("h-1 flex-1 rounded-full transition-colors", i < index || completed.includes(s.id) ? "bg-mark" : i === index ? "bg-mark/45" : "bg-line-strong")} />
        ))}
      </div>
      <h3 className="mt-2.5 text-[14px] font-semibold leading-snug text-ink">{step.title}</h3>
      {step.body.map((p) => (
        <p key={p} className="mt-1">
          {p}
        </p>
      ))}
      <p className="mt-2.5 flex items-start gap-2 rounded-[var(--radius-sm)] bg-paper-2 px-2.5 py-2 text-ink" role="status">
        {done ? <CheckCircle2 size={14} className="mt-[3px] shrink-0 text-ok" aria-hidden /> : <Circle size={14} className="mt-[3px] shrink-0 text-mark" aria-hidden />}
        <span>
          {done ? <span className="font-medium">Done. </span> : <span className="font-medium">Do this: </span>}
          {done ? step.doneText : step.action}
        </span>
      </p>
      <Collapsible open={tips} onOpenChange={setTips} trigger="Good to know" className="mt-1" triggerClassName="text-[12px] text-ink-3">
        <ul className="list-disc space-y-1 pl-4 text-[12px] text-ink-3">
          {step.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </Collapsible>
      {/* Continue stays the view's one primary action: the way on is a raised pill once the step is done, plain text while it is not */}
      <div className="mt-1.5 flex items-center gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => move(index - 1)} disabled={index === 0}>
          Back
        </Button>
        <span className="ml-auto" />
        {last ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              finish();
              useSyncUi.getState().announce("Marker guide finished.");
            }}
          >
            Finish
          </Button>
        ) : (
          <Button size="sm" variant={done ? "outline" : "ghost"} onClick={() => move(index + 1)}>
            {done ? "Next" : "Skip this step"}
          </Button>
        )}
      </div>
    </section>
  );
}
