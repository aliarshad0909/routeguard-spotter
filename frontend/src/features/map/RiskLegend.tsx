import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTrip } from "@/app/trip-context";
import { HEATMAP_METRICS, legendStops } from "@/features/weather/heatmap";
import { useIsCompact } from "@/hooks/useMediaQuery";
import { cn } from "@/utils/cn";

/**
 * Risk legend and heatmap metric picker.
 *
 * The legend labels change with the metric so the colours always have a
 * stated meaning - a colour ramp without units is not a legend.
 */
export function RiskLegend({ hasCorridor }: { hasCorridor: boolean }) {
  const { heatmapMetric, dispatch, layers } = useTrip();
  const isCompact = useIsCompact();
  // On a phone the map is a narrow strip above the planner sheet, so the
  // legend starts collapsed rather than covering most of it.
  const [open, setOpen] = useState(false);
  const expanded = isCompact ? open : true;

  const stops = legendStops(heatmapMetric);
  const active = HEATMAP_METRICS.find(
    (metric) => metric.value === heatmapMetric,
  );

  return (
    <div
      className={cn(
        "pointer-events-auto absolute left-3 top-3 z-10 rounded-lg border border-line bg-white/95 p-2.5 shadow-sm backdrop-blur",
        expanded ? "w-[210px]" : "w-auto",
      )}
    >
      <div className={cn("flex items-center justify-between gap-2", expanded && "mb-2")}>
        {isCompact ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={expanded}
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted"
          >
            Legend
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3 transition-transform",
                expanded && "rotate-180",
              )}
            />
          </button>
        ) : (
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            Legend
          </p>
        )}
        {active?.unit && expanded ? (
          <span className="text-[10px] text-slate-400">{active.unit}</span>
        ) : null}
      </div>

      {!expanded ? null : (
        <>

      <label htmlFor="heatmap-metric" className="sr-only">
        Heatmap metric
      </label>
      <select
        id="heatmap-metric"
        value={heatmapMetric}
        disabled={!hasCorridor || !layers.heatmap}
        onChange={(event) =>
          dispatch({
            type: "setHeatmapMetric",
            metric: event.target.value as typeof heatmapMetric,
          })
        }
        className={cn(
          "mb-2.5 h-8 w-full rounded-md border border-line bg-white px-2 text-xs text-navy",
          "focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-brand/30",
          "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400",
        )}
      >
        {HEATMAP_METRICS.map((metric) => (
          <option key={metric.value} value={metric.value}>
            {metric.label}
          </option>
        ))}
      </select>

      <ul className="space-y-1">
        {stops.map((stop) => (
          <li key={stop.label} className="flex items-center gap-2 text-[11px]">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: stop.hex }}
            />
            <span className="tabular text-slate-600">{stop.label}</span>
          </li>
        ))}
        <li className="flex items-center gap-2 border-t border-line pt-1 text-[11px]">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm bg-[#94A3B8]"
          />
          <span className="text-slate-600">No forecast</span>
        </li>
          </ul>
        </>
      )}
    </div>
  );
}
