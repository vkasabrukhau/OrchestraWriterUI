"use client";

import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/lib/utils/format";

/**
 * A drag-and-drop target. The parent owns the hidden `<input type="file">`
 * and passes `onOpen` so the same picker serves the dropzone and any
 * "Replace" / "Choose another file" buttons.
 *
 * It is a sheet of paper that rises to the pointer (`lift`). While a file is
 * held over it, it sinks to a well with a dashed outline, and children can
 * answer too through `group-data-[over]:`.
 */
export function Dropzone({
  label,
  onFile,
  onOpen,
  children,
  className,
}: {
  /** accessible name for the drop target */
  label: string;
  onFile: (file: File) => void;
  onOpen: () => void;
  children: ReactNode;
  className?: string;
}) {
  const [over, setOver] = useState(false);

  const onDrag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!over) setOver(true);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      onDragEnter={onDrag}
      onDragOver={onDrag}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      data-over={over || undefined}
      className={cx(
        // `lift` sets the shadow on focus as well as on hover; the ink ring has to win there
        "group lift relative cursor-pointer select-none overflow-hidden rounded-[var(--radius-lg)] shadow-sm outline-2 -outline-offset-[10px] outline-dashed focus-visible:shadow-[var(--focus)]!",
        over ? "bg-paper-3 outline-ink-3" : "bg-paper-2 outline-transparent",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** True when the filename ends in one of the given extensions (case-insensitive). */
export function hasExtension(name: string, extensions: string[]) {
  const lower = name.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext));
}
