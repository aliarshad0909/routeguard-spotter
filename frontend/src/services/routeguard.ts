import { get, post } from "@/services/api";
import type {
  CorridorWeather,
  GeocodeResponse,
  HealthResponse,
  TripPlan,
} from "@/types";

export interface PlanTripInput {
  origin: { label: string; longitude: number; latitude: number };
  destination: { label: string; longitude: number; latitude: number };
  departureTimeUtc: string;
  loadWeightLb: number;
  checkpointIntervalMiles: number;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return get<HealthResponse>("/health/", undefined, { signal, timeoutMs: 8000 });
}

export function geocode(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResponse> {
  return get<GeocodeResponse>(
    "/geocode/",
    { q: query, limit: 6 },
    { signal, timeoutMs: 12_000 },
  );
}

export function planTrip(
  input: PlanTripInput,
  signal?: AbortSignal,
): Promise<TripPlan> {
  return post<TripPlan>("/trips/plan/", input, { signal, timeoutMs: 45_000 });
}

export interface CorridorInput {
  coordinates: [number, number][];
  referenceTimeUtc: string;
  loadWeightLb: number;
  hours?: number;
}

export function fetchCorridorWeather(
  input: CorridorInput,
  signal?: AbortSignal,
): Promise<CorridorWeather> {
  return post<CorridorWeather>(
    "/weather/corridor/",
    { hours: 48, ...input },
    { signal, timeoutMs: 45_000 },
  );
}
