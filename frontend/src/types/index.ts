/**
 * The API contract, mirrored from the Django presenters.
 *
 * These types are the single source of truth for everything the UI renders.
 * The route model is deliberately shaped so a future 3D phase can animate a
 * vehicle along `geometry` using `checkpoints[].distanceMiles` and
 * `elapsedSeconds` without any change to the routing engine.
 */

export type RiskSlug =
  | "low"
  | "moderate"
  | "high"
  | "severe"
  | "no_travel";

export type RiskKey = RiskSlug | "unknown";

export interface GeoLocation {
  label: string;
  longitude: number;
  latitude: number;
}

export interface GeocodeCandidate extends GeoLocation {
  kind: string;
  countryCode: string;
}

export interface GeocodeResponse {
  results: GeocodeCandidate[];
  meta: { provider: string; isLive: boolean };
}

export interface WeatherReading {
  windMph: number | null;
  windDirectionDeg: number | null;
  rainInHr: number | null;
  snowInHr: number | null;
  temperatureF: number | null;
  weatherCode: number | null;
}

export interface Checkpoint {
  index: number;
  longitude: number;
  latitude: number;
  distanceMiles: number;
  elapsedSeconds: number;
  arrivalTime: string;
  bearing: number;
  isOrigin: boolean;
  isDestination: boolean;
  weather: WeatherReading;
  forecastTime: string | null;
  weatherAvailable: boolean;
  risk: RiskSlug | null;
  riskLabel: string;
  riskExplanation: string;
}

export interface RouteRiskSummary {
  totalMiles: number;
  lowMiles: number;
  moderateMiles: number;
  highMiles: number;
  severeMiles: number;
  noTravelMiles: number;
  unknownMiles: number;
  averageRisk: number | null;
  maxRisk: RiskSlug | null;
  maxRiskLabel: string;
  weatherCoverage: number;
  hasCompleteWeather: boolean;
}

export interface TripRoute {
  id: string;
  label: string;
  color: string;
  geometry: { type: "LineString"; coordinates: [number, number][] };
  distanceMiles: number;
  durationSeconds: number;
  departureTime: string;
  arrivalTime: string;
  checkpoints: Checkpoint[];
  effectiveIntervalMiles: number;
  summary: RouteRiskSummary;
  recommended: boolean;
  travelAllowed: boolean;
}

export interface TripRecommendation {
  recommendedRouteId: string | null;
  ranking: string[];
  explanation: string;
  allRoutesProhibited: boolean;
}

export interface TripPlanMeta {
  routingProvider: string;
  routingIsLive: boolean;
  weatherProvider: string;
  weatherRetrievedAt: string | null;
  routeCount: number;
  computeMs?: number;
}

export interface TripPlan {
  origin: GeoLocation;
  destination: GeoLocation;
  departureTimeUtc: string;
  loadWeightLb: number;
  checkpointIntervalMiles: number;
  routes: TripRoute[];
  recommendation: TripRecommendation;
  warnings: string[];
  meta: TripPlanMeta;
}

export interface CorridorWeather {
  referenceTimeUtc: string;
  hours: string[];
  points: [number, number][];
  series: {
    windMph: (number | null)[][];
    rainInHr: (number | null)[][];
    snowInHr: (number | null)[][];
    temperatureF: (number | null)[][];
    riskIndex: (number | null)[][];
  };
  meta: {
    provider: string;
    pointCount: number;
    hourCount: number;
    coverage: number;
    loadWeightLb: number;
    retrievedAt: string | null;
    isForecastPreview: boolean;
  };
}

export type ApiErrorCode =
  | "invalid_input"
  | "provider_not_configured"
  | "routing_provider_error"
  | "no_route_available"
  | "weather_provider_error"
  | "insufficient_forecast_coverage"
  | "rate_limited"
  | "geocoding_failed"
  | "request_failed"
  | "internal_error"
  | "network_error";

export interface ApiErrorBody {
  code: ApiErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  providers: {
    routing: string;
    routingConfigured: boolean;
    weather: string;
  };
}

/** Position of a vehicle along a route - reused by the future 3D phase. */
export interface RoutePosition {
  longitude: number;
  latitude: number;
  bearing: number;
  distanceMiles: number;
  elapsedSeconds: number;
}

export type HeatmapMetric = "riskIndex" | "windMph" | "rainInHr" | "snowInHr";
