import type { ProjectSummary } from "@/shared/domain";
import { SECTION_TOKEN } from "@/shared/sections";
import { cx } from "@/lib/utils/format";

/** Static snapshot of the stage for library cards: washes of ink on paper. Pure CSS; no canvas. */
export function StageThumb({ project, className }: { project: ProjectSummary; className?: string }) {
  return (
    <div className={cx("stage-frame relative aspect-[16/10] w-full overflow-hidden", className)} aria-hidden>
      {project.thumbnail.map((g, i) => (
        <span
          key={i}
          className="absolute rounded-full"
          style={{
            left: `${g.x * 100}%`,
            top: `${g.y * 100}%`,
            width: `${34 + g.level * 20}%`,
            height: `${34 + g.level * 20}%`,
            transform: "translate(-50%, -50%)",
            background: `radial-gradient(closest-side, ${SECTION_TOKEN[g.section]} 0%, ${SECTION_TOKEN[g.section]} 34%, transparent 74%)`,
            opacity: 0.22 + g.level * 0.45,
            filter: "blur(9px)",
          }}
        />
      ))}
      {project.thumbnail.length === 0 && (
        <span className="absolute inset-0 grid place-items-center text-[11px] text-stage-text-3">No preview</span>
      )}
      <span className="absolute bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-ink/20" />
    </div>
  );
}
