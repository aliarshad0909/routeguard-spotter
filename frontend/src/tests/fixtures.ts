import type {
  Checkpoint,
  CorridorWeather,
  TripPlan,
  TripRoute,
} from "@/types";

/**
 * Test fixtures.
 *
 * Isolated to the test suite - the application never ships mock data. Shapes
 * mirror the backend contract exactly so a change there surfaces here.
 */

const DEPARTURE = "2026-06-01T13:00:00Z";

function checkpoint(
  index: number,
  distanceMiles: number,
  risk: Checkpoint["risk"],
  overrides: Partial<Checkpoint> = {},
): Checkpoint {
  const elapsed = distanceMiles * 60;
  return {
    index,
    longitude: -87.6 + index * 0.3,
    latitude: 41.9 - index * 0.25,
    distanceMiles,
    elapsedSeconds: elapsed,
    arrivalTime: new Date(
      Date.parse(DEPARTURE) + elapsed * 1000,
    ).toISOString(),
    bearing: 160,
    isOrigin: index === 0,
    isDestination: false,
    weather: {
      windMph: 12.4,
      windDirectionDeg: 180,
      rainInHr: 0,
      snowInHr: 0,
      temperatureF: 58,
      weatherCode: 0,
    },
    forecastTime: DEPARTURE,
    weatherAvailable: true,
    risk,
    riskLabel: risk
      ? risk === "no_travel"
        ? "No Travel"
        : risk[0].toUpperCase() + risk.slice(1)
      : "Unknown",
    riskExplanation: `${risk ?? "Unknown"} risk because wind speed is 12.4 mph.`,
    ...overrides,
  };
}

export function makeRoute(overrides: Partial<TripRoute> = {}): TripRoute {
  const checkpoints = [
    checkpoint(0, 0, "low"),
    checkpoint(1, 25, "low"),
    checkpoint(2, 50, "moderate"),
    checkpoint(3, 75, "low"),
    { ...checkpoint(4, 90.5, "low"), isDestination: true },
  ];

  return {
    id: "route-1",
    label: "via I-65",
    color: "#008F88",
    geometry: {
      type: "LineString",
      coordinates: [
        [-87.6298, 41.8781],
        [-87.3, 41.4],
        [-86.9, 40.9],
        [-86.5, 40.3],
        [-86.1581, 39.7684],
      ],
    },
    distanceMiles: 90.5,
    durationSeconds: 5430,
    departureTime: DEPARTURE,
    arrivalTime: "2026-06-01T14:30:30Z",
    checkpoints,
    effectiveIntervalMiles: 25,
    summary: {
      totalMiles: 90.5,
      lowMiles: 65.5,
      moderateMiles: 25,
      highMiles: 0,
      severeMiles: 0,
      noTravelMiles: 0,
      unknownMiles: 0,
      averageRisk: 0.28,
      maxRisk: "moderate",
      maxRiskLabel: "Moderate",
      weatherCoverage: 1,
      hasCompleteWeather: true,
    },
    recommended: true,
    travelAllowed: true,
    ...overrides,
  };
}

export function makePlan(overrides: Partial<TripPlan> = {}): TripPlan {
  const routeOne = makeRoute();
  const routeTwo = makeRoute({
    id: "route-2",
    label: "via I-57 / I-74",
    color: "#4055E8",
    distanceMiles: 128.4,
    durationSeconds: 7800,
    recommended: false,
    summary: {
      ...routeOne.summary,
      totalMiles: 128.4,
      lowMiles: 70.4,
      moderateMiles: 30,
      highMiles: 18,
      severeMiles: 10,
      maxRisk: "severe",
      maxRiskLabel: "Severe",
      averageRisk: 0.94,
    },
  });
  const routeThree = makeRoute({
    id: "route-3",
    label: "via I-90 / I-69",
    color: "#9333EA",
    distanceMiles: 151.2,
    durationSeconds: 9600,
    recommended: false,
    summary: {
      ...routeOne.summary,
      totalMiles: 151.2,
      lowMiles: 151.2,
      moderateMiles: 0,
      maxRisk: "low",
      maxRiskLabel: "Low",
      averageRisk: 0,
    },
  });

  return {
    origin: { label: "Chicago, IL", longitude: -87.6298, latitude: 41.8781 },
    destination: {
      label: "Indianapolis, IN",
      longitude: -86.1581,
      latitude: 39.7684,
    },
    departureTimeUtc: DEPARTURE,
    loadWeightLb: 42000,
    checkpointIntervalMiles: 25,
    routes: [routeOne, routeTwo, routeThree],
    recommendation: {
      recommendedRouteId: "route-1",
      ranking: ["route-1", "route-3", "route-2"],
      explanation:
        "Recommended because this route avoids 10 miles of severe weather despite taking 8 minutes longer.",
      allRoutesProhibited: false,
    },
    warnings: [],
    meta: {
      routingProvider: "tomtom",
      routingIsLive: true,
      weatherProvider: "open-meteo",
      weatherRetrievedAt: DEPARTURE,
      routeCount: 3,
      computeMs: 820,
    },
    ...overrides,
  };
}

export function makeCorridor(
  overrides: Partial<CorridorWeather> = {},
): CorridorWeather {
  const hours = Array.from({ length: 49 }, (_, index) =>
    new Date(Date.parse(DEPARTURE) + index * 3_600_000).toISOString(),
  );
  const points: [number, number][] = [
    [-87.63, 41.88],
    [-87.0, 41.0],
    [-86.5, 40.3],
  ];
  const row = (value: number | null) => hours.map(() => value);

  return {
    referenceTimeUtc: DEPARTURE,
    hours,
    points,
    series: {
      windMph: [row(12), row(38), row(null)],
      rainInHr: [row(0), row(0.3), row(null)],
      snowInHr: [row(0), row(0), row(null)],
      temperatureF: [row(58), row(55), row(null)],
      riskIndex: [row(0), row(2), row(null)],
    },
    meta: {
      provider: "open-meteo",
      pointCount: points.length,
      hourCount: hours.length,
      coverage: 0.67,
      loadWeightLb: 42000,
      retrievedAt: DEPARTURE,
      isForecastPreview: true,
    },
    ...overrides,
  };
}
