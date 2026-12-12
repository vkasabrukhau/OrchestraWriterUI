import { cx } from "@/lib/utils/format";

/** Slow washes of the section hues: the stage's ink at rest. Purely decorative; respects reduced motion via CSS. */
export function Aurora({ subtle, className }: { subtle?: boolean; className?: string }) {
  return (
    <div className={cx("aurora", subtle && "opacity-25!", className)} aria-hidden>
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}
