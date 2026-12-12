import type { RoutePosition, TripRoute } from "@/types";

/**
 * Route geometry helpers.
 *
 * Deliberately independent of React and of any rendering library. The 2D app
 * uses these to frame the camera and to resolve checkpoints; a later 3D phase
 * can drive a vehicle along the same geometry by calling
 * {@link positionAtElapsedSeconds} on each animation frame, with no change to
 * the routing engine.
 */

const EARTH_RADIUS_MILES = 3958.7613;

export type Coordinate = [number, number];

export function haversineMiles(a: Coordinate, b: Coordinate): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lon2 - lon1);
  const h =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLambda / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDegrees(a: Coordinate, b: Coordinate): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);
  const x = Math.sin(dLambda) * Math.cos(phi2);
  const y =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

/**
 * Cumulative distance at each vertex.
 *
 * Computing this is O(n) over a few hundred vertices, so it is cached per
 * route rather than recomputed on every render or animation frame.
 */
export function cumulativeMiles(coordinates: Coordinate[]): number[] {
  const running: number[] = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    running.push(
      running[index - 1] +
        haversineMiles(coordinates[index - 1], coordinates[index]),
    );
  }
  return running;
}

const cumulativeCache = new WeakMap<TripRoute, number[]>();

export function routeCumulativeMiles(route: TripRoute): number[] {
  const cached = cumulativeCache.get(route);
  if (cached) return cached;
  const computed = cumulativeMiles(route.geometry.coordinates as Coordinate[]);
  cumulativeCache.set(route, computed);
  return computed;
}

function upperBound(values: number[], target: number): number {
  let low = 1;
  let high = values.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid] < target) low = mid + 1;
    else high = mid;
  }
  return Math.max(1, low);
}

/** Resolve a position a given number of miles along the route. */
export function positionAtDistance(
  route: TripRoute,
  distanceMiles: number,
): RoutePosition {
  const coordinates = route.geometry.coordinates as Coordinate[];
  const cumulative = routeCumulativeMiles(route);
  const total = cumulative[cumulative.length - 1];

  if (coordinates.length < 2 || total <= 0) {
    const [longitude, latitude] = coordinates[0] ?? [0, 0];
    return {
      longitude,
      latitude,
      bearing: 0,
      distanceMiles: 0,
      elapsedSeconds: 0,
    };
  }

  // Geometry length and the provider's reported distance differ slightly;
  // scaling keeps "mile 90 of 180" meaning the same thing in both.
  const scale = route.distanceMiles > 0 ? total / route.distanceMiles : 1;
  const target = Math.max(0, Math.min(total, distanceMiles * scale));

  const index = upperBound(cumulative, target);
  const start = coordinates[index - 1];
  const end = coordinates[index];
  const span = cumulative[index] - cumulative[index - 1];
  const fraction = span <= 0 ? 0 : (target - cumulative[index - 1]) / span;

  return {
    longitude: start[0] + (end[0] - start[0]) * fraction,
    latitude: start[1] + (end[1] - start[1]) * fraction,
    bearing: bearingDegrees(start, end),
    distanceMiles: Math.max(0, Math.min(route.distanceMiles, distanceMiles)),
    elapsedSeconds: elapsedSecondsAtDistance(route, distanceMiles),
  };
}

/**
 * Travel time to a distance along the route, using the checkpoint ETAs the
 * backend already computed from provider segment times.
 */
export function elapsedSecondsAtDistance(
  route: TripRoute,
  distanceMiles: number,
): number {
  const checkpoints = route.checkpoints;
  if (checkpoints.length < 2) {
    return route.distanceMiles > 0
      ? (distanceMiles / route.distanceMiles) * route.durationSeconds
      : 0;
  }

  const target = Math.max(0, Math.min(route.distanceMiles, distanceMiles));
  for (let index = 1; index < checkpoints.length; index += 1) {
    const previous = checkpoints[index - 1];
    const current = checkpoints[index];
    if (target <= current.distanceMiles) {
      const span = current.distanceMiles - previous.distanceMiles;
      const fraction = span <= 0 ? 0 : (target - previous.distanceMiles) / span;
      return (
        previous.elapsedSeconds +
        (current.elapsedSeconds - previous.elapsedSeconds) * fraction
      );
    }
  }
  return route.durationSeconds;
}

/** Inverse of {@link elapsedSecondsAtDistance} - where the truck is at time T. */
export function positionAtElapsedSeconds(
  route: TripRoute,
  elapsedSeconds: number,
): RoutePosition {
  const checkpoints = route.checkpoints;
  const clamped = Math.max(0, Math.min(route.durationSeconds, elapsedSeconds));

  if (checkpoints.length < 2) {
    const fraction =
      route.durationSeconds > 0 ? clamped / route.durationSeconds : 0;
    return positionAtDistance(route, fraction * route.distanceMiles);
  }

  for (let index = 1; index < checkpoints.length; index += 1) {
    const previous = checkpoints[index - 1];
    const current = checkpoints[index];
    if (clamped <= current.elapsedSeconds) {
      const span = current.elapsedSeconds - previous.elapsedSeconds;
      const fraction = span <= 0 ? 0 : (clamped - previous.elapsedSeconds) / span;
      const miles =
        previous.distanceMiles +
        (current.distanceMiles - previous.distanceMiles) * fraction;
      return positionAtDistance(route, miles);
    }
  }
  return positionAtDistance(route, route.distanceMiles);
}

/** Bounding box `[west, south, east, north]` over any set of coordinates. */
export function boundsOf(coordinates: Coordinate[]): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [longitude, latitude] of coordinates) {
    if (longitude < west) west = longitude;
    if (longitude > east) east = longitude;
    if (latitude < south) south = latitude;
    if (latitude > north) north = latitude;
  }
  return [west, south, east, north];
}

export function boundsOfRoutes(routes: TripRoute[]): [number, number, number, number] | null {
  const all = routes.flatMap(
    (route) => route.geometry.coordinates as Coordinate[],
  );
  if (all.length === 0) return null;
  return boundsOf(all);
}
