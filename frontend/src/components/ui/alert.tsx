import { AlertTriangle, Info, OctagonAlert } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/utils/cn";

type AlertTone = "info" | "warning" | "danger";

const TONES: Record<
  AlertTone,
  { wrapper: string; icon: typeof Info; iconClass: string }
> = {
  info: {
    wrapper: "border-brand/25 bg-brand-soft text-[#0b5e59]",
    icon: Info,
    iconClass: "text-brand",
  },
  warning: {
    wrapper: "border-[#EAB308]/40 bg-[#EAB308]/10 text-[#854D0E]",
    icon: AlertTriangle,
    iconClass: "text-[#B45309]",
  },
  danger: {
    wrapper: "border-[#DC2626]/30 bg-[#DC2626]/8 text-[#991B1B]",
    icon: OctagonAlert,
    iconClass: "text-[#DC2626]",
  },
};

export function Alert({
  tone = "info",
  title,
  children,
  className,
  action,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const { wrapper, icon: Icon, iconClass } = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("rounded-lg border p-3 text-sm", wrapper, className)}
    >
      <div className="flex gap-2.5">
        <Icon className={cn("mt-0.5 size-4 shrink-0", iconClass)} />
        <div className="min-w-0 flex-1">
          {title ? <p className="font-semibold">{title}</p> : null}
          {children ? (
            <div className={cn("leading-relaxed", title && "mt-0.5")}>
              {children}
            </div>
          ) : null}
          {action ? <div className="mt-2">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}
