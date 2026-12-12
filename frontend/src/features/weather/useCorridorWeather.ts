import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchCorridorWeather } from "@/services/routeguard";
import type { CorridorWeather, TripPlan } from "@/types";

/**
 * Corridor forecast for the heatmap and the 0-48 hour slider.
 *
 * Fetched **once per plan** and held in the query cache. Moving the slider
 * only indexes into the already-downloaded matrix, so scrubbing and playback
 * never issue a network request.
 */
export function useCorridorWeather(plan: TripPlan | null) {
  // Sample the corridor from the recommended (or first) route's geometry.
  const basis = useMemo(() => {
    if (!plan || plan.routes.length === 0) return null;
    const route =
      plan.routes.find((candidate) => candidate.recommended) ?? plan.routes[0];
    return {
      routeId: route.id,
      coordinates: route.geometry.coordinates as [number, number][],
    };
  }, [plan]);

  const referenceTimeUtc = plan?.departureTimeUtc ?? null;
  const loadWeightLb = plan?.loadWeightLb ?? 0;

  return useQuery<CorridorWeather>({
    queryKey: [
      "corridor",
      basis?.routeId,
      referenceTimeUtc,
      loadWeightLb,
      basis?.coordinates.length,
    ],
    enabled: Boolean(basis && referenceTimeUtc),
    queryFn: ({ signal }) =>
      fetchCorridorWeather(
        {
          coordinates: basis!.coordinates,
          referenceTimeUtc: referenceTimeUtc!,
          loadWeightLb,
          hours: 48,
        },
        signal,
      ),
    // The forecast does not meaningfully change within a planning session.
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}
