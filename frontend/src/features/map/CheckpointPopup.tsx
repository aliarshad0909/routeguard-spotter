import { Droplets, Snowflake, Thermometer, Wind } from "lucide-react";

import type { Checkpoint, TripRoute } from "@/types";
import { cn } from "@/utils/cn";
import {
  formatBearing,
  formatDayTime,
  formatMiles,
  formatPrecip,
  formatTemperature,
  formatWind,
  timeZoneAbbreviation,
} from "@/utils/format";
import { riskStyle } from "@/utils/risk";

/** Detail card shown when a checkpoint is selected on the map. */
export function CheckpointPopup({
  checkpoint,
  route,
}: {
  checkpoint: Checkpoint;
  route: TripRoute;
}) {
  const style = riskStyle(checkpoint.risk);
  const { weather } = checkpoint;

  return (
    <article className="w-[272px] bg-white text-navy">
      <header
        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
        style={{ backgroundColor: `${style.hex}14` }}
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
            Checkpoint {checkpoint.index}
          </p>
          <p className="truncate text-sm font-semibold">
            {formatMiles(checkpoint.distanceMiles)} from departure
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
            style.chip,
          )}
        >
          {checkpoint.riskLabel}
        </span>
      </header>

      <div className="space-y-2.5 px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted">Estimated arrival</span>
          <span className="tabular font-semibold">
            {formatDayTime(checkpoint.arrivalTime)} {timeZoneAbbreviation()}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line pt-2.5 text-xs">
          <Metric
            icon={<Wind className="size-3.5" />}
            label="Wind"
            value={`${formatWind(weather.windMph)}${
              weather.windDirectionDeg !== null
                ? ` ${formatBearing(weather.windDirectionDeg)}`
                : ""
            }`}
          />
          <Metric
            icon={<Thermometer className="size-3.5" />}
            label="Temp"
            value={formatTemperature(weather.temperatureF)}
          />
          <Metric
            icon={<Droplets className="size-3.5" />}
            label="Rain"
            value={formatPrecip(weather.rainInHr)}
          />
          <Metric
            icon={<Snowflake className="size-3.5" />}
            label="Snow"
            value={formatPrecip(weather.snowInHr)}
          />
        </dl>

        <p className="border-t border-line pt-2.5 text-[11px] leading-relaxed text-muted">
          {checkpoint.riskExplanation}
        </p>

        <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full"
            style={{ backgroundColor: route.color }}
          />
          {route.label}
        </p>
      </div>
    </article>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-[10px] uppercase tracking-wide text-muted">
          {label}
        </dt>
        <dd className="tabular truncate font-semibold">{value}</dd>
      </div>
    </div>
  );
}
