import { Alert } from "@/components/ui/alert";
import { useTrip } from "@/app/trip-context";
import type { TripPlan } from "@/types";
import { RouteCard } from "./RouteCard";

/** The sidebar's results section: ranked route cards plus the rationale. */
export function RouteComparison({ plan }: { plan: TripPlan }) {
  const { selectedRouteId, selectRoute, isStale } = useTrip();

  // Render in the backend's ranking order so the best option is always first.
  const ordered = plan.recommendation.ranking.length
    ? (plan.recommendation.ranking
        .map((id) => plan.routes.find((route) => route.id === id))
        .filter(Boolean) as TripPlan["routes"])
    : plan.routes;

  return (
    <section aria-label="Route comparison" className="space-y-3">
      <header className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-navy">
          {ordered.length} route{ordered.length === 1 ? "" : "s"} compared
        </h2>
        {isStale ? (
          <span className="text-[11px] font-medium text-[#B45309]">
            Updating...
          </span>
        ) : null}
      </header>

      {plan.recommendation.allRoutesProhibited ? (
        <Alert
          tone="danger"
          title="No route can be recommended"
          className="[&_svg]:size-4"
        >
          {plan.recommendation.explanation}
        </Alert>
      ) : (
        <Alert tone="info" title="Why this route">
          {plan.recommendation.explanation}
        </Alert>
      )}

      <div
        className={isStale ? "space-y-2.5 opacity-60 transition-opacity" : "space-y-2.5"}
      >
        {ordered.map((route) => (
          <RouteCard
            key={route.id}
            route={route}
            selected={route.id === selectedRouteId}
            onSelect={() => selectRoute(route.id)}
          />
        ))}
      </div>

      {plan.warnings.length > 0 ? (
        <Alert tone="warning" title="Things to know">
          <ul className="list-disc space-y-1 pl-4 marker:text-current/50">
            {plan.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </section>
  );
}
