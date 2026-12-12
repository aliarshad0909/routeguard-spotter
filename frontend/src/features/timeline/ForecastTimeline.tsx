import { Pause, Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { useTrip } from "@/app/trip-context";
import { Button } from "@/components/ui/button";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import type { CorridorWeather } from "@/types";
import { cn } from "@/utils/cn";
import { formatDayTime, timeZoneAbbreviation } from "@/utils/format";

/** Hour offsets that get a labelled tick. */
const MARKERS = [0, 12, 24, 36, 48];
/** Milliseconds per forecast hour during playback. */
const FRAME_MS = 420;

/**
 * Forecast timeline.
 *
 * This is a **preview** of the corridor forecast on an absolute clock. It is
 * deliberately decoupled from the trip plan: scrubbing or playing never
 * re-plans the trip, never changes the departure time and never alters the
 * recommendation, which stays fixed to each checkpoint's arrival time.
 *
 * Playback advances on a timer rather than per animation frame, and all
 * forecast hours are already in memory, so stepping a timestep costs one array
 * index - no fetch, no layer rebuild.
 */
export function ForecastTimeline({
  corridor,
}: {
  corridor: CorridorWeather | null;
}) {
  const { timeline, dispatch, layers } = useTrip();
  const reducedMotion = usePrefersReducedMotion();
  const timerRef = useRef<number | null>(null);

  const hours = corridor?.hours ?? [];
  const maxIndex = Math.max(0, hours.length - 1);
  const disabled = hours.length === 0 || !layers.heatmap;
  const currentStamp = hours[timeline.hourIndex] ?? null;

  const stop = useCallback(() => {
    dispatch({ type: "setPlaying", playing: false });
  }, [dispatch]);

  // Playback loop. Cleared on pause, on unmount and whenever the data changes,
  // so no timer can outlive the component.
  useEffect(() => {
    if (!timeline.playing || disabled) return;

    timerRef.current = window.setInterval(() => {
      dispatch({
        type: "setHour",
        hourIndex: (timeline.hourIndex + 1) % (maxIndex + 1),
      });
    }, reducedMotion ? FRAME_MS * 2 : FRAME_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [
    timeline.playing,
    timeline.hourIndex,
    maxIndex,
    disabled,
    reducedMotion,
    dispatch,
  ]);

  // Pause if the heatmap is switched off - playing an invisible layer would
  // burn CPU for nothing.
  useEffect(() => {
    if (!layers.heatmap && timeline.playing) stop();
  }, [layers.heatmap, timeline.playing, stop]);

  return (
    <div
      className={cn(
        "pointer-events-auto rounded-xl border border-line bg-white/95 px-3 py-2.5 shadow-lg backdrop-blur",
        "sm:px-4 sm:py-3",
      )}
    >
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant={timeline.playing ? "subtle" : "primary"}
            size="icon"
            disabled={disabled}
            aria-label={
              timeline.playing ? "Pause forecast playback" : "Play forecast"
            }
            aria-pressed={timeline.playing}
            onClick={() =>
              dispatch({ type: "setPlaying", playing: !timeline.playing })
            }
          >
            {timeline.playing ? (
              <Pause className="fill-current" />
            ) : (
              <Play className="fill-current" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled || timeline.hourIndex === 0}
            aria-label="Reset forecast to the departure hour"
            onClick={() => {
              stop();
              dispatch({ type: "setHour", hourIndex: 0 });
            }}
          >
            <RotateCcw />
          </Button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <label
              htmlFor="forecast-slider"
              className="text-[11px] font-medium uppercase tracking-wide text-muted"
            >
              Forecast preview
            </label>
            <output
              htmlFor="forecast-slider"
              className="tabular truncate text-xs font-semibold text-navy"
            >
              {currentStamp
                ? `${formatDayTime(currentStamp)} ${timeZoneAbbreviation()}`
                : "No forecast loaded"}
              {currentStamp ? (
                <span className="ml-1.5 font-normal text-muted">
                  +{timeline.hourIndex}h
                </span>
              ) : null}
            </output>
          </div>

          <input
            id="forecast-slider"
            type="range"
            min={0}
            max={maxIndex}
            step={1}
            value={timeline.hourIndex}
            disabled={disabled}
            aria-valuetext={
              currentStamp
                ? `${formatDayTime(currentStamp)}, ${timeline.hourIndex} hours from the departure hour`
                : "No forecast loaded"
            }
            onChange={(event) => {
              stop();
              dispatch({
                type: "setHour",
                hourIndex: Number(event.target.value),
              });
            }}
            className={cn(
              "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-brand",
              "disabled:cursor-not-allowed disabled:opacity-50",
              "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand",
              "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-3.5",
              "[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-brand",
              "[&::-webkit-slider-thumb]:shadow [&::-webkit-slider-thumb]:ring-2 [&::-webkit-slider-thumb]:ring-white",
              "[&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full",
              "[&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-brand",
            )}
          />

          <div
            aria-hidden="true"
            className="relative mt-1 h-3 select-none text-[10px] text-slate-400"
          >
            {MARKERS.filter((marker) => marker <= maxIndex).map((marker) => (
              <span
                key={marker}
                className="absolute -translate-x-1/2 tabular"
                style={{ left: `${(marker / Math.max(1, maxIndex)) * 100}%` }}
              >
                {marker}h
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="mt-1.5 text-[10px] leading-snug text-slate-400">
        Preview only - the route recommendation uses each checkpoint&apos;s own
        arrival time and does not change as you scrub.
      </p>
    </div>
  );
}
