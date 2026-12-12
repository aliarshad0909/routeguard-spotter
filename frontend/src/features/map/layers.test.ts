import { describe, expect, it } from "vitest";

import type { Checkpoint, TripRoute } from "@/types";

import {
  ICON_RAIN,
  ICON_SNOW,
  ICON_WARNING,
  ICON_WIND,
} from "./icons";
import { conditionIconFor, conditionsToGeoJson } from "./layers";

function checkpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    index: 1,
    longitude: -87.6,
    latitude: 41.8,
    distanceMiles: 25,
    elapsedSeconds: 1500,
    arrivalTime: "2026-12-12T20:25:00Z",
    bearing: 90,
    isOrigin: false,
    isDestination: false,
    weather: {
      windMph: 10,
      windDirectionDeg: 180,
      rainInHr: 0,
      snowInHr: 0,
      temperatureF: 50,
      weatherCode: 0,
    },
    forecastTime: "2026-12-12T20:00:00Z",
    weatherAvailable: true,
    risk: "moderate",
    riskLabel: "Moderate",
    riskExplanation: "",
    ...overrides,
  };
}

describe("conditionIconFor", () => {
  it("shows no badge when weather is unavailable", () => {
    // The brief forbids presenting missing data as a known condition.
    expect(
      conditionIconFor(checkpoint({ weatherAvailable: false, risk: null })),
    ).toBeNull();
  });

  it("shows no badge when risk is unknown even if a reading exists", () => {
    expect(conditionIconFor(checkpoint({ risk: null }))).toBeNull();
  });

  it("leaves low-risk checkpoints unbadged to avoid clutter", () => {
    expect(conditionIconFor(checkpoint({ risk: "low" }))).toBeNull();
  });

  it("uses the warning glyph for severe risk", () => {
    expect(conditionIconFor(checkpoint({ risk: "severe" }))).toBe(ICON_WARNING);
  });

  it("uses the warning glyph for no-travel risk", () => {
    expect(conditionIconFor(checkpoint({ risk: "no_travel" }))).toBe(
      ICON_WARNING,
    );
  });

  it("prefers snow over rain when both are falling", () => {
    const point = checkpoint({
      risk: "high",
      weather: { ...checkpoint().weather, snowInHr: 0.5, rainInHr: 0.5 },
    });
    expect(conditionIconFor(point)).toBe(ICON_SNOW);
  });

  it("uses the rain glyph for meaningful rainfall", () => {
    const point = checkpoint({
      risk: "moderate",
      weather: { ...checkpoint().weather, rainInHr: 0.2 },
    });
    expect(conditionIconFor(point)).toBe(ICON_RAIN);
  });

  it("falls back to the wind glyph when precipitation is negligible", () => {
    const point = checkpoint({
      risk: "moderate",
      weather: { ...checkpoint().weather, windMph: 30, rainInHr: 0.01 },
    });
    expect(conditionIconFor(point)).toBe(ICON_WIND);
  });

  it("treats null precipitation as absent rather than as a value", () => {
    const point = checkpoint({
      risk: "moderate",
      weather: { ...checkpoint().weather, rainInHr: null, snowInHr: null },
    });
    expect(conditionIconFor(point)).toBe(ICON_WIND);
  });
});

function route(id: string, checkpoints: Checkpoint[]): TripRoute {
  return {
    id,
    label: id,
    color: "#000000",
    geometry: { type: "LineString", coordinates: [] },
    distanceMiles: 100,
    durationSeconds: 3600,
    departureTime: "2026-12-12T20:00:00Z",
    arrivalTime: "2026-12-12T21:00:00Z",
    checkpoints,
    effectiveIntervalMiles: 25,
    summary: {
      totalMiles: 100,
      lowMiles: 100,
      moderateMiles: 0,
      highMiles: 0,
      severeMiles: 0,
      noTravelMiles: 0,
      unknownMiles: 0,
      averageRisk: 0,
      maxRisk: "low",
      maxRiskLabel: "Low",
      weatherCoverage: 1,
      hasCompleteWeather: true,
    },
    recommended: false,
    travelAllowed: true,
  } as TripRoute;
}

describe("conditionsToGeoJson", () => {
  it("emits badges only for the selected route", () => {
    const routes = [
      route("route-1", [checkpoint({ risk: "high" })]),
      route("route-2", [checkpoint({ risk: "high" })]),
    ];

    const collection = conditionsToGeoJson(routes, "route-1");
    expect(collection.features).toHaveLength(1);
  });

  it("returns nothing when no route is selected", () => {
    const routes = [route("route-1", [checkpoint({ risk: "high" })])];
    expect(conditionsToGeoJson(routes, null).features).toHaveLength(0);
  });

  it("omits low-risk and uncovered checkpoints", () => {
    const routes = [
      route("route-1", [
        checkpoint({ risk: "low" }),
        checkpoint({ risk: null, weatherAvailable: false }),
        checkpoint({ risk: "high" }),
      ]),
    ];
    expect(conditionsToGeoJson(routes, "route-1").features).toHaveLength(1);
  });

  it("ranks severe warnings above weather badges for placement", () => {
    const routes = [
      route("route-1", [
        checkpoint({ risk: "moderate" }),
        checkpoint({ risk: "severe" }),
      ]),
    ];
    const [weather, warning] = conditionsToGeoJson(
      routes,
      "route-1",
    ).features;

    expect(weather.properties?.priority).toBe(1);
    expect(warning.properties?.priority).toBe(2);
  });
});
