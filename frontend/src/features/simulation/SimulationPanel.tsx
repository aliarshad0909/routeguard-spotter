import {
  Gauge,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Video,
  VideoOff,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { TripRoute } from "@/types";
import { cn } from "@/utils/cn";
import { formatDuration, formatMiles, formatTime } from "@/utils/format";
import { RISK_STYLES } from "@/utils/risk";

import {
  SPEED_OPTIONS,
  type SimulationControls,
  type SimulationSpeed,
  type SimulationState,
} from "./useSimulation";

interface SimulationPanelProps {
  route: TripRoute;
  state: SimulationState;
  controls: SimulationControls;
  onExit: () => void;
  /** Rendered geometry stats, shown only in development. */
  diagnostics?: { triangles: number; drawCalls: number } | null;
}

function speedLabel(speed: SimulationSpeed): string {
  return `${speed / 60}x`;
}

/**
 * Compact journey readout for the simulation.
 *
 * Everything here describes the *simulated* vehicle. The arrival time is the
 * route's real planned arrival, not a recomputed one, so the panel can never
 * imply the simulation has re-planned anything.
 */
export function SimulationPanel({
  route,
  state,
  controls,
  onExit,
  diagnostics,
}: SimulationPanelProps) {
  const risk = state.currentCheckpoint?.risk ?? null;
  const riskStyle = risk ? RISK_STYLES[risk] : null;
  const percent = Math.round(state.progress * 100);

  return (
    <section
      aria-label="Trip simulation"
      className="pointer-events-auto w-[min(23rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur"
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex shrink-0 items-center rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-brand">
            Simulation
          </span>
          <span className="truncate text-sm font-medium text-navy" title={route.label}>
            {route.label}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onExit}
          aria-label="Exit simulation"
          className="shrink-0"
        >
          <X className="size-4" />
        </Button>
      </header>

      <div className="px-3 pt-2">
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Journey progress"
        >
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-150 ease-linear"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">Travelled</dt>
          <dd className="font-medium text-navy tabular-nums">
            {formatMiles(state.distanceTravelledMiles)} ({percent}%)
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Remaining</dt>
          <dd className="font-medium text-navy tabular-nums">
            {formatMiles(state.distanceRemainingMiles)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Simulated time</dt>
          <dd className="font-medium text-navy tabular-nums">
            {formatDuration(state.elapsedSeconds)} / {formatDuration(route.durationSeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Planned arrival</dt>
          <dd className="font-medium text-navy tabular-nums">
            {formatTime(route.arrivalTime)}
          </dd>
        </div>

        <div className="col-span-2 flex items-center gap-2 border-t border-slate-100 pt-2">
          <dt className="text-xs text-slate-500">Weather risk here</dt>
          <dd className="flex items-center gap-1.5">
            {riskStyle ? (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold",
                  riskStyle.chip,
                )}
              >
                {riskStyle.label}
              </span>
            ) : (
              <span className="text-xs text-slate-500">No forecast</span>
            )}
          </dd>
        </div>

        <div className="col-span-2 flex items-start gap-1.5">
          <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
          <div className="min-w-0">
            <dt className="sr-only">Next checkpoint</dt>
            <dd className="truncate text-xs text-slate-600">
              {state.nextCheckpoint ? (
                <>
                  Next checkpoint at {formatMiles(state.nextCheckpoint.distanceMiles)} ·{" "}
                  {formatTime(state.nextCheckpoint.arrivalTime)}
                </>
              ) : (
                "Destination reached"
              )}
            </dd>
          </div>
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2">
        <Button
          type="button"
          size="sm"
          onClick={controls.toggle}
          aria-label={state.running ? "Pause simulation" : "Play simulation"}
        >
          {state.running ? <Pause className="size-4" /> : <Play className="size-4" />}
          <span className="ml-1">{state.running ? "Pause" : "Play"}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={controls.restart}
          aria-label="Restart simulation"
        >
          <RotateCcw className="size-4" />
        </Button>

        <label className="flex items-center gap-1 text-xs text-slate-600">
          <Gauge className="size-3.5 text-slate-400" />
          <span className="sr-only">Playback speed</span>
          <select
            className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
            value={state.speed}
            onChange={(event) =>
              controls.setSpeed(Number(event.target.value) as SimulationSpeed)
            }
            aria-label="Playback speed"
          >
            {SPEED_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {speedLabel(option)}
              </option>
            ))}
          </select>
        </label>

        <Button
          type="button"
          size="sm"
          variant={state.followCamera ? "primary" : "secondary"}
          onClick={() => controls.setFollowCamera(!state.followCamera)}
          aria-pressed={state.followCamera}
          aria-label={
            state.followCamera ? "Disable camera following" : "Enable camera following"
          }
        >
          {state.followCamera ? (
            <Video className="size-4" />
          ) : (
            <VideoOff className="size-4" />
          )}
          <span className="ml-1 hidden sm:inline">Follow</span>
        </Button>
      </div>

      {diagnostics ? (
        <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-400 tabular-nums">
          {diagnostics.triangles.toLocaleString()} triangles ·{" "}
          {diagnostics.drawCalls} draw calls
        </p>
      ) : null}
    </section>
  );
}
