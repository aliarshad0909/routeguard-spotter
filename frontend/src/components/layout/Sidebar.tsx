import type { ReactNode } from "react";

import { cn } from "@/utils/cn";

/**
 * The planning sidebar.
 *
 * Scrolls independently of the map so a long list of routes never pushes the
 * map off screen, and the map never grows a second scrollbar.
 */
export function Sidebar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <aside
      aria-label="Trip planner"
      className={cn(
        "flex w-full shrink-0 flex-col border-line bg-canvas",
        "lg:w-[356px] lg:border-r xl:w-[384px]",
        className,
      )}
    >
      <div className="rg-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
        {children}
      </div>
    </aside>
  );
}
