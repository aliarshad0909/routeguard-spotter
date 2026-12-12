import { describe, expect, it } from "vitest";

import { makeRoute } from "@/tests/fixtures";
import {
  boundsOf,
  cumulativeMiles,
  elapsedSecondsAtDistance,
  haversineMiles,
  positionAtDistance,
  positionAtElapsedSeconds,
} from "./routePosition";

describe("geometry helpers", () => {
  it("measures a known distance", () => {
    // Chicago to Indianapolis, great-circle, is about 165 miles.
    const miles = haversineMiles([-87.6298, 41.8781], [-86.1581, 39.7684]);
    expect(miles).toBeGreaterThan(160);
    expect(miles).toBeLessThan(172);
  });

  it("accumulates distance monotonically from zero", () => {
    const running = cumulativeMiles([
      [-87.6, 41.9],
      [-87.0, 41.4],
      [-86.5, 40.9],
    ]);
    expect(running[0]).toBe(0);
    expect(running[1]).toBeGreaterThan(0);
    expect(running[2]).toBeGreaterThan(running[1]);
  });

  it("computes a bounding box", () => {
    expect(
      boundsOf([
        [-87.6, 41.9],
        [-86.1, 39.7],
      ]),
    ).toEqual([-87.6, 39.7, -86.1, 41.9]);
  });
});

describe("positionAtDistance", () => {
  const route = makeRoute();

  it("returns the origin at mile zero", () => {
    const position = positionAtDistance(route, 0);
    expect(position.longitude).toBeCloseTo(-87.6298, 3);
    expect(position.latitude).toBeCloseTo(41.8781, 3);
    expect(position.distanceMiles).toBe(0);
  });

  it("returns the destination at the full distance", () => {
    const position = positionAtDistance(route, route.distanceMiles);
    expect(position.longitude).toBeCloseTo(-86.1581, 3);
    expect(position.latitude).toBeCloseTo(39.7684, 3);
  });

  it("clamps out-of-range distances instead of extrapolating", () => {
    expect(positionAtDistance(route, -50).distanceMiles).toBe(0);
    expect(positionAtDistance(route, 10_000).distanceMiles).toBe(
      route.distanceMiles,
    );
  });

  it("moves monotonically along the route", () => {
    const quarter = positionAtDistance(route, route.distanceMiles * 0.25);
    const half = positionAtDistance(route, route.distanceMiles * 0.5);
    expect(half.latitude).toBeLessThan(quarter.latitude);
    expect(half.longitude).toBeGreaterThan(quarter.longitude);
  });

  it("supplies a bearing a vehicle could be oriented by", () => {
    const position = positionAtDistance(route, route.distanceMiles * 0.5);
    expect(position.bearing).toBeGreaterThanOrEqual(0);
    expect(position.bearing).toBeLessThan(360);
    // The route runs broadly south-east.
    expect(position.bearing).toBeGreaterThan(90);
    expect(position.bearing).toBeLessThan(200);
  });
});

describe("time and distance are inverses of each other", () => {
  const route = makeRoute();

  it("interpolates elapsed time from checkpoint ETAs", () => {
    expect(elapsedSecondsAtDistance(route, 0)).toBe(0);
    expect(elapsedSecondsAtDistance(route, 25)).toBeCloseTo(1500, 0);
    // Halfway between the 25 and 50 mile checkpoints.
    expect(elapsedSecondsAtDistance(route, 37.5)).toBeCloseTo(2250, 0);
  });

  it("resolves a position from elapsed time", () => {
    const byTime = positionAtElapsedSeconds(route, 1500);
    const byDistance = positionAtDistance(route, 25);
    expect(byTime.longitude).toBeCloseTo(byDistance.longitude, 4);
    expect(byTime.latitude).toBeCloseTo(byDistance.latitude, 4);
  });

  it("clamps playback time to the trip duration", () => {
    const end = positionAtElapsedSeconds(route, route.durationSeconds * 10);
    expect(end.distanceMiles).toBeCloseTo(route.distanceMiles, 3);
  });
});
