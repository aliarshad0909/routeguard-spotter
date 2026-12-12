import type { ComponentProps } from "react";

import { cn } from "@/utils/cn";

export function Input({
  className,
  "aria-invalid": ariaInvalid,
  ...props
}: ComponentProps<"input">) {
  return (
    <input
      aria-invalid={ariaInvalid}
      className={cn(
        "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-navy",
        "placeholder:text-slate-400 transition-colors",
        "focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand/30",
        "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400",
        "aria-[invalid=true]:border-[#DC2626] aria-[invalid=true]:focus-visible:outline-[#DC2626]/25",
        className,
      )}
      {...props}
    />
  );
}
