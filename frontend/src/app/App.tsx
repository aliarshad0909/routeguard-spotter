import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  COLLAPSED_SHEET_HEIGHT,
  MobileSheet,
} from "@/components/layout/MobileSheet";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { useTrip } from "@/app/trip-context";
import { MapView } from "@/features/map/MapView";
import { RouteComparison } from "@/features/route-comparison/RouteComparison";
import { ForecastTimeline } from "@/features/timeline/ForecastTimeline";
import {
  EmptyState,
  PlanError,
  PlanProgress,
} from "@/features/trip-planner/PlanStates";
import { TripPlannerForm } from "@/features/trip-planner/TripPlannerForm";
import { toPlanRequest, type TripFormValues } from "@/features/trip-planner/schema";
import { useCorridorWeather } from "@/features/weather/useCorridorWeather";
import { useIsCompact } from "@/hooks/useMediaQuery";
import { planTrip } from "@/services/routeguard";
import type { TripPlan } from "@/types";
import { formatMiles } from "@/utils/format";

export function App() {
  const { plan, dispatch } = useTrip();
  const isCompact = useIsCompact();
  const lastRequest = useRef<ReturnType<typeof toPlanRequest> | null>(null);
  // On compact viewports the planner is a bottom sheet. Its state is owned
  // here because the forecast timeline has to move out of its way: an
  // expanded sheet covers the lower map, so showing the timeline underneath it
  // would leave a control the driver can see the edge of but never use.
  const [sheetExpanded, setSheetExpanded] = useState(true);

  const mutation = useMutation<TripPlan, unknown, ReturnType<typeof toPlanRequest>>({
    mutationFn: (input) => planTrip(input),
    onMutate: () => dispatch({ type: "planPending" }),
    onSuccess: (result) => dispatch({ type: "planLoaded", plan: result }),
  });

  const { data: corridor } = useCorridorWeather(plan);

  const submit = useCallback(
    (values: TripFormValues) => {
      const request = toPlanRequest(values);
      lastRequest.current = request;
      mutation.mutate(request);
    },
    [mutation],
  );

  const retry = useCallback(() => {
    if (lastRequest.current) mutation.mutate(lastRequest.current);
  }, [mutation]);

  // Keep the corridor forecast's reference hour as the slider's origin.
  useEffect(() => {
    if (corridor) dispatch({ type: "setHour", hourIndex: 0 });
  }, [corridor, dispatch]);

  const panel = (
    <div className="space-y-5">
      <div>
        <h1 className="text-base font-semibold tracking-tight text-navy">
          Plan trip
        </h1>
        <p className="mt-0.5 text-xs text-muted">
          Compare truck routes by weather risk, load and travel time.
        </p>
      </div>

      <TripPlannerForm onSubmit={submit} isSubmitting={mutation.isPending} />

      <div className="space-y-4 border-t border-line pt-5">
        {mutation.isPending && !plan ? <PlanProgress /> : null}

        {mutation.isError ? (
          <PlanError error={mutation.error} onRetry={retry} />
        ) : null}

        {plan ? (
          <RouteComparison plan={plan} />
        ) : !mutation.isPending && !mutation.isError ? (
          <EmptyState />
        ) : null}
      </div>
    </div>
  );

  // The handle summarises the route the driver would actually take.
  const headline =
    plan?.routes.find((route) => route.recommended) ?? plan?.routes[0] ?? null;
  const summary = plan
    ? `${plan.origin.label.split(",")[0]} to ${plan.destination.label.split(",")[0]} - ${formatMiles(
        headline?.distanceMiles ?? 0,
      )}`
    : "Plan trip";

  return (
    <div className="flex h-[100svh] flex-col overflow-hidden">
      <TopNav />

      <div className="relative flex min-h-0 flex-1 lg:flex-row">
        {!isCompact ? <Sidebar>{panel}</Sidebar> : null}

        <main className="relative min-h-0 min-w-0 flex-1">
          <MapView
            corridor={corridor ?? null}
            bottomInset={
              isCompact
                ? sheetExpanded
                  ? Math.round(window.innerHeight * 0.72)
                  : COLLAPSED_SHEET_HEIGHT
                : 0
            }
          />

          {!isCompact || !sheetExpanded ? (
            <div
              className={`pointer-events-none absolute inset-x-0 z-10 px-3 ${
                // Clear of the map's attribution and scale controls, which sit
                // along the very bottom edge and must stay visible.
                isCompact ? "bottom-[116px]" : "bottom-10 sm:px-6"
              }`}
            >
              <div className="mx-auto w-full max-w-3xl">
                <ForecastTimeline corridor={corridor ?? null} />
              </div>
            </div>
          ) : null}

          {isCompact ? (
            <MobileSheet
              summary={summary}
              expanded={sheetExpanded}
              onToggle={() => setSheetExpanded((open) => !open)}
            >
              {panel}
            </MobileSheet>
          ) : null}
        </main>
      </div>
    </div>
  );
}
