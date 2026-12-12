import { ChevronUp } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/utils/cn";

/** Height of the collapsed handle, in pixels. Shared with the map overlay. */
export const COLLAPSED_SHEET_HEIGHT = 104;

/**
 * Bottom sheet for narrow viewports.
 *
 * On phones the map stays dominant and the planner collapses to a handle the
 * driver can drag up. The desktop sidebar is never simply squeezed into a
 * phone-width column, which would make the form unusable.
 */
export function MobileSheet({
  children,
  summary,
  expanded,
  onToggle,
}: {
  children: ReactNode;
  summary: ReactNode;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <section
      aria-label="Trip planner"
      className={cn(
        "absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t border-line bg-canvas shadow-[0_-8px_28px_-12px_rgb(16_24_40/0.25)]",
        "transition-[max-height] duration-300 ease-out",
        // Kept in step with COLLAPSED_SHEET_HEIGHT; Tailwind needs a literal.
        expanded ? "max-h-[72svh]" : "max-h-[104px]",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-2.5 text-left"
      >
        <span className="min-w-0 flex-1">
          <span
            aria-hidden="true"
            className="mx-auto mb-2 block h-1 w-9 rounded-full bg-slate-300"
          />
          <span className="block truncate text-sm font-semibold text-navy">
            {summary}
          </span>
        </span>
        <ChevronUp
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform duration-300",
            expanded && "rotate-180",
          )}
        />
        <span className="sr-only">
          {expanded ? "Collapse trip planner" : "Expand trip planner"}
        </span>
      </button>

      <div
        className={cn(
          "rg-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4",
          !expanded && "pointer-events-none opacity-0",
        )}
      >
        {children}
      </div>
    </section>
  );
}
