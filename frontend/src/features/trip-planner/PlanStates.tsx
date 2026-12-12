import {
  CloudOff,
  KeyRound,
  MapPinOff,
  Route as RouteIcon,
  TimerReset,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/services/api";

/** The first thing a driver sees, before any trip is planned. */
export function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-line bg-white/60 p-5 text-center">
      <span
        aria-hidden="true"
        className="mx-auto grid size-10 place-items-center rounded-full bg-brand-soft text-brand"
      >
        <RouteIcon className="size-5" />
      </span>
      <p className="mt-3 text-sm font-semibold text-navy">
        Plan a weather-aware trip
      </p>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        Enter an origin, destination, departure time and load weight.
        RouteGuard compares up to three truck routes and scores the weather
        forecast at every checkpoint&apos;s estimated arrival time.
      </p>
    </div>
  );
}

/**
 * Staged progress.
 *
 * The backend does routing, forecasting and scoring in one request, so the
 * stages advance on a timer calibrated to the typical request. They describe
 * what the server is doing rather than claiming precise completion - which is
 * still far more informative than an indefinite spinner.
 */
const STAGES = [
  "Resolving locations...",
  "Calculating truck routes...",
  "Sampling checkpoints along each route...",
  "Fetching arrival-time forecasts...",
  "Scoring weather risk and ranking routes...",
];

export function PlanProgress() {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStage((current) => Math.min(current + 1, STAGES.length - 1));
    }, 1100);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-3 rounded-xl border border-line bg-white p-4"
    >
      <p className="text-sm font-medium text-navy">{STAGES[stage]}</p>
      <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-700 ease-out"
          style={{ width: `${((stage + 1) / STAGES.length) * 100}%` }}
        />
      </div>
      <div className="space-y-2 pt-1">
        {[0, 1, 2].map((row) => (
          <div key={row} className="space-y-1.5">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-1.5 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

interface ErrorPresentation {
  title: string;
  body: string;
  icon: typeof CloudOff;
  tone: "warning" | "danger";
  canRetry: boolean;
}

function present(error: unknown): ErrorPresentation {
  if (!(error instanceof ApiError)) {
    return {
      title: "Something went wrong",
      body:
        error instanceof Error
          ? error.message
          : "An unexpected error occurred while planning the trip.",
      icon: CloudOff,
      tone: "danger",
      canRetry: true,
    };
  }

  switch (error.code) {
    case "network_error":
      return {
        title: "Cannot reach the API",
        body: "The RouteGuard backend did not respond. Check that it is running on port 8000, then try again.",
        icon: WifiOff,
        tone: "danger",
        canRetry: true,
      };
    case "provider_not_configured":
      return {
        title: "Routing provider not configured",
        body: error.message,
        icon: KeyRound,
        tone: "warning",
        canRetry: false,
      };
    case "no_route_available":
      return {
        title: "No truck route found",
        body: `${error.message} Try nearby towns or a different pair of locations.`,
        icon: MapPinOff,
        tone: "warning",
        canRetry: false,
      };
    case "rate_limited":
      return {
        title: "Provider rate limit reached",
        body: "An upstream provider is throttling requests. Wait a moment and try again.",
        icon: TimerReset,
        tone: "warning",
        canRetry: true,
      };
    case "routing_provider_error":
      return {
        title: "Routing provider unavailable",
        body: "The routing provider could not be reached. This is usually temporary.",
        icon: CloudOff,
        tone: "danger",
        canRetry: true,
      };
    case "weather_provider_error":
      return {
        title: "Weather provider unavailable",
        body: "Forecasts could not be retrieved, so weather risk cannot be assessed. Try again shortly.",
        icon: CloudOff,
        tone: "danger",
        canRetry: true,
      };
    case "insufficient_forecast_coverage":
      return {
        title: "Forecast does not cover this trip",
        body: error.message,
        icon: CloudOff,
        tone: "warning",
        canRetry: false,
      };
    case "invalid_input":
      return {
        title: "Check the trip details",
        body:
          Object.values(error.fieldErrors)[0] ??
          "Some of the trip details were rejected by the server.",
        icon: MapPinOff,
        tone: "warning",
        canRetry: false,
      };
    default:
      return {
        title: "Could not compare routes",
        body: error.message,
        icon: CloudOff,
        tone: "danger",
        canRetry: true,
      };
  }
}

export function PlanError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const { title, body, tone, canRetry } = present(error);

  return (
    <Alert
      tone={tone}
      title={title}
      action={
        canRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        ) : null
      }
    >
      {body}
    </Alert>
  );
}
