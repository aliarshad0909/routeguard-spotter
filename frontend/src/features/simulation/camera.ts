/**
 * Camera behaviour for the trip simulation.
 *
 * Two rules keep it comfortable rather than nauseating:
 *
 * 1. **Bearing is interpolated the short way round.** Following a route north
 *    through 359 -> 1 degrees must not spin the camera 358 degrees backwards,
 *    which is the classic wrap-around bug in a follow camera.
 * 2. **The camera trails, it does not snap.** Each frame moves a fraction of
 *    the way to the target, so a sharp turn in the geometry becomes a smooth
 *    sweep instead of a jolt.
 */
import type { Map as MapLibreMap } from "maplibre-gl";

import type { RoutePosition } from "@/types";

/** Pitch used while following, within the brief's 45-60 degree range. */
export const FOLLOW_PITCH = 55;
export const FOLLOW_ZOOM = 13.5;

/** Fraction of the remaining gap closed each frame. */
const BEARING_EASING = 0.08;

export interface CameraSnapshot {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

export function snapshotCamera(map: MapLibreMap): CameraSnapshot {
  const center = map.getCenter();
  return {
    center: [center.lng, center.lat],
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
  };
}

/**
 * Shortest signed angular difference, in degrees, within (-180, 180].
 *
 * This is what stops the camera unwinding the long way around north.
 */
export function shortestAngleDelta(from: number, to: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

/** Ease `from` toward `to` by `factor`, taking the short way round. */
export function easeBearing(from: number, to: number, factor: number): number {
  return from + shortestAngleDelta(from, to) * factor;
}

/**
 * Enter the perspective view.
 *
 * A single eased fly-to rather than a jump, because the transition from a flat
 * overhead map to a pitched chase view is the most disorienting moment in the
 * whole feature.
 */
export function enterFollowView(
  map: MapLibreMap,
  position: RoutePosition,
  options: { instant?: boolean } = {},
): void {
  map.easeTo({
    center: [position.longitude, position.latitude],
    zoom: FOLLOW_ZOOM,
    pitch: FOLLOW_PITCH,
    bearing: position.bearing,
    duration: options.instant ? 0 : 1400,
    essential: true,
  });
}

/**
 * Keep the camera with the vehicle.
 *
 * `jumpTo` rather than `easeTo`: this runs every frame, and starting a new
 * eased transition per frame fights the previous one and produces a visible
 * stutter. The smoothing is in the bearing interpolation instead.
 */
export function followVehicle(map: MapLibreMap, position: RoutePosition): void {
  const bearing = easeBearing(map.getBearing(), position.bearing, BEARING_EASING);
  map.jumpTo({
    center: [position.longitude, position.latitude],
    bearing,
  });
}

/** Restore the camera the user had before entering simulation. */
export function restoreCamera(map: MapLibreMap, snapshot: CameraSnapshot): void {
  map.easeTo({
    center: snapshot.center,
    zoom: snapshot.zoom,
    pitch: snapshot.pitch,
    bearing: snapshot.bearing,
    duration: 1000,
    essential: true,
  });
}
