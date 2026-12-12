"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { useThumb } from "@/components/ui/useThumb";
import { cx } from "@/lib/utils/format";
import { UserMenu } from "./UserMenu";

const LINKS = [
  { href: "/library", label: "Library" },
  { href: "/programs", label: "Programs" },
];

/**
 * The header outside a project. The two tabs name the page, so the page
 * itself carries no visible title (ADR 0048): one raised thumb slides to the
 * open tab.
 */
export function AppNav() {
  const pathname = usePathname();
  const rail = useRef<HTMLElement>(null);
  const thumb = useThumb(rail, '[aria-current="page"]', pathname);
  return (
    <header className="sticky top-0 z-40 bg-paper/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-5 md:px-8">
        <Logo compact />
        <nav ref={rail} className="relative flex items-center rounded-full bg-paper-3 p-0.5" aria-label="Primary">
          {thumb && (
            <span
              aria-hidden
              className="pointer-events-none absolute bottom-0.5 top-0.5 rounded-full bg-paper-2 shadow-sm transition-[left,width] duration-300 ease-spring"
              style={{ left: thumb.left, width: thumb.width }}
            />
          )}
          {LINKS.map((l) => {
            const active = pathname === l.href || pathname.startsWith(l.href + "/");
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "press focus-round relative z-10 inline-flex h-8 items-center rounded-full px-3.5 text-[13px] font-medium",
                  active ? (thumb ? "text-ink" : "bg-paper-2 text-ink shadow-sm") : "text-ink-3 hover:text-ink",
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex-1" />
        <Tooltip label="New project" side="bottom">
          <Button href="/projects/new" variant="primary" size="icon-sm" aria-label="New project">
            <Plus size={16} aria-hidden />
          </Button>
        </Tooltip>
        <UserMenu />
      </div>
    </header>
  );
}
