"use client";

import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { Toaster as Sonner } from "sonner";
import { Spinner } from "./Button";

/** Toast outlet; mount once in the root layout. Use `toast` from ./toast to show one. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      theme="light"
      gap={10}
      offset={16}
      icons={{
        success: <CircleCheck size={16} className="text-ok" />,
        error: <CircleAlert size={16} className="text-danger" />,
        warning: <TriangleAlert size={16} className="text-warn" />,
        info: <Info size={16} className="text-info" />,
        loading: <Spinner className="text-accent" />,
        close: <X size={12} />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "flex w-full items-start gap-3 rounded-lg bg-paper-2 px-4 py-3 font-sans text-sm text-ink shadow-lg",
          icon: "relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center",
          content: "flex min-w-0 flex-1 flex-col gap-0.5",
          title: "font-medium leading-snug text-ink",
          description: "text-xs leading-snug text-ink-3",
          actionButton: "focus-round inline-flex h-8 shrink-0 items-center rounded-full bg-accent px-3 text-[13px] font-medium text-paper hover:bg-accent-2",
          cancelButton: "focus-round inline-flex h-8 shrink-0 items-center rounded-full bg-paper-3 px-3 text-[13px] font-medium text-ink hover:bg-paper-4",
          closeButton:
            "focus-round absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-line bg-paper-2 text-ink-3 shadow-sm hover:text-ink",
        },
      }}
    />
  );
}
