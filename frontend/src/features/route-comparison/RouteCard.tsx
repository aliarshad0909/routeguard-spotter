import { AlertTriangle, Ban, Clock, Navigation, Star } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { TripRoute } from "@/types";
import { cn } from "@/utils/cn";
import {
  formatDuration,
  formatMiles,
  formatPercent,
  formatTime,
} from "@/utils/format";
import { riskStyle } from "@/utils/risk";
import { RiskBar } from "./RiskBar";

/**
 * One route option.
 *
 * Selected state and recommended state are visually independent: a route can
 * be recommended without being selected, and vice versa. Selection is a ring
 * plus a tinted surface; the recommendation is a badge.
 */
export function RouteCard({
  route,
  selected,
  onSelect,
}: {
  route: TripRoute;
  selected: boolean;
  onSelect: () => void;
}) {
  const style = riskStyle(route.summary.maxRisk);
  const blocked = !route.travelAllowed;
  const incomplete = !route.summary.hasCompleteWeather;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${route.label}, ${formatMiles(route.distanceMiles)}, ${formatDuration(
        route.durationSeconds,
      )}, ${route.summary.maxRiskLabel} risk${
        route.recommended ? ", recommended" : ""
      }`}
      className={cn(
        "w-full rounded-xl border p-3 text-left transition-all",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        selected
          ? "border-brand bg-brand-soft/40 shadow-sm ring-1 ring-brand/30"
          : "border-line bg-white hover:border-slate-300 hover:shadow-sm",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full ring-2 ring-white"
            style={{ backgroundColor: route.color }}
          />
          <span className="truncate text-sm font-semibold text-navy">
            {route.label}
          </span>
        </div>

        {route.recommended ? (
          <Badge tone="brand" className="shrink-0">
            <Star className="size-3 fill-current" aria-hidden="true" />
            Recommended
          </Badge>
        ) : blocked ? (
          <Badge className="shrink-0 bg-[#7F1D1D]/10 text-[#7F1D1D]">
            <Ban className="size-3" aria-hidden="true" />
            No travel
          </Badge>
        ) : null}
      </div>

      <dl className="mt-2.5 flex items-center gap-4 text-sm">
        <div className="flex items-center gap-1.5">
          <Navigation className="size-3.5 text-muted" aria-hidden="true" />
          <dt className="sr-only">Distance</dt>
          <dd className="tabular font-medium text-navy">
            {formatMiles(route.distanceMiles)}
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <Clock className="size-3.5 text-muted" aria-hidden="true" />
          <dt className="sr-only">Duration</dt>
          <dd className="tabular font-medium text-navy">
            {formatDuration(route.durationSeconds)}
          </dd>
        </div>
        <div className="ml-auto text-right">
          <dt className="sr-only">Estimated arrival</dt>
          <dd className="tabular text-xs text-muted">
            ETA {formatTime(route.arrivalTime)}
          </dd>
        </div>
      </dl>

      <div className="mt-3">
        <RiskBar summary={route.summary} />
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
            style.surface,
          )}
        >
          {route.summary.maxRiskLabel} risk
        </span>

        <span className="tabular text-[11px] text-muted">
          {route.summary.severeMiles > 0.05
            ? `${Math.round(route.summary.severeMiles)} mi severe`
            : route.summary.highMiles > 0.05
              ? `${Math.round(route.summary.highMiles)} mi high`
              : "No severe or high miles"}
        </span>
      </div>

      {incomplete ? (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-[#B45309]">
          <AlertTriangle
            className="mt-px size-3 shrink-0"
            aria-hidden="true"
          />
          Forecast covers {formatPercent(route.summary.weatherCoverage)} of
          checkpoints
        </p>
      ) : null}
    </button>
  );
}
