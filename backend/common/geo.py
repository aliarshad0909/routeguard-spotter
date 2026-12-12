"""Geospatial primitives.

All coordinates are GeoJSON order: ``(longitude, latitude)`` in degrees.
Distances are statute miles.

This module is deliberately free of routing-provider and weather concerns so it
can be reused by checkpoint generation, corridor sampling, route summaries and
(in a later phase) vehicle playback along the route.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Optional, Sequence

EARTH_RADIUS_MILES = 3958.7613
Coordinate = tuple[float, float]


@dataclass(frozen=True)
class RoutePosition:
    """A resolved position along a route.

    Carries everything a 2D marker or a future animated vehicle needs: where it
    is, which way it faces, how far it has travelled and how long that took.
    """

    longitude: float
    latitude: float
    bearing: float
    distance_miles: float
    elapsed_seconds: float
    segment_index: int
    segment_fraction: float


def haversine_miles(start: Coordinate, end: Coordinate) -> float:
    """Great-circle distance between two lon/lat points, in miles."""
    lon1, lat1 = start
    lon2, lat2 = end
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(a)))


def bearing_degrees(start: Coordinate, end: Coordinate) -> float:
    """Initial compass bearing from ``start`` to ``end``, 0-360 degrees."""
    lon1, lat1 = start
    lon2, lat2 = end
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_lambda = math.radians(lon2 - lon1)

    x = math.sin(d_lambda) * math.cos(phi2)
    y = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(
        d_lambda
    )
    return (math.degrees(math.atan2(x, y)) + 360.0) % 360.0


def cumulative_distances(coordinates: Sequence[Coordinate]) -> list[float]:
    """Running distance in miles at each vertex, starting at 0.0."""
    if not coordinates:
        return []
    running = [0.0]
    total = 0.0
    for previous, current in zip(coordinates, coordinates[1:]):
        total += haversine_miles(previous, current)
        running.append(total)
    return running


def interpolate(start: Coordinate, end: Coordinate, fraction: float) -> Coordinate:
    """Linear interpolation between two coordinates.

    Over a single route vertex pair (tens to hundreds of metres) the difference
    between linear and great-circle interpolation is far below the resolution of
    the forecast grid, so linear interpolation is used for speed.
    """
    fraction = max(0.0, min(1.0, fraction))
    return (
        start[0] + (end[0] - start[0]) * fraction,
        start[1] + (end[1] - start[1]) * fraction,
    )


def locate_distance(
    coordinates: Sequence[Coordinate],
    cumulative: Sequence[float],
    target_miles: float,
) -> tuple[Coordinate, int, float]:
    """Resolve ``target_miles`` along the polyline.

    Returns the interpolated coordinate, the index of the segment it falls in,
    and the fraction travelled through that segment.
    """
    if not coordinates:
        raise ValueError("Cannot locate a distance on an empty geometry.")
    if len(coordinates) == 1:
        return coordinates[0], 0, 0.0

    total = cumulative[-1]
    target = max(0.0, min(total, target_miles))

    index = _upper_bound(cumulative, target)
    segment_start = index - 1
    span = cumulative[index] - cumulative[segment_start]
    fraction = 0.0 if span <= 0 else (target - cumulative[segment_start]) / span
    point = interpolate(coordinates[segment_start], coordinates[index], fraction)
    return point, segment_start, fraction


def _upper_bound(cumulative: Sequence[float], target: float) -> int:
    """Index of the first vertex whose cumulative distance is >= target (min 1)."""
    low, high = 1, len(cumulative) - 1
    while low < high:
        mid = (low + high) // 2
        if cumulative[mid] < target:
            low = mid + 1
        else:
            high = mid
    return max(1, low)


def position_at_distance(
    coordinates: Sequence[Coordinate],
    cumulative: Sequence[float],
    target_miles: float,
    *,
    elapsed_seconds: float = 0.0,
) -> RoutePosition:
    """Full :class:`RoutePosition` at a distance along the route."""
    point, segment_index, fraction = locate_distance(
        coordinates, cumulative, target_miles
    )
    if len(coordinates) > 1:
        next_index = min(segment_index + 1, len(coordinates) - 1)
        heading = bearing_degrees(coordinates[segment_index], coordinates[next_index])
    else:
        heading = 0.0
    return RoutePosition(
        longitude=point[0],
        latitude=point[1],
        bearing=heading,
        distance_miles=max(0.0, min(cumulative[-1], target_miles)),
        elapsed_seconds=elapsed_seconds,
        segment_index=segment_index,
        segment_fraction=fraction,
    )


def bounding_box(
    coordinates: Iterable[Coordinate], padding_miles: float = 0.0
) -> tuple[float, float, float, float]:
    """``(min_lon, min_lat, max_lon, max_lat)`` with optional padding."""
    points = list(coordinates)
    if not points:
        raise ValueError("Cannot compute a bounding box for no coordinates.")

    lons = [lon for lon, _ in points]
    lats = [lat for _, lat in points]
    min_lon, max_lon = min(lons), max(lons)
    min_lat, max_lat = min(lats), max(lats)

    if padding_miles > 0:
        lat_pad = miles_to_latitude_degrees(padding_miles)
        mid_lat = (min_lat + max_lat) / 2
        lon_pad = miles_to_longitude_degrees(padding_miles, mid_lat)
        min_lon -= lon_pad
        max_lon += lon_pad
        min_lat = max(-90.0, min_lat - lat_pad)
        max_lat = min(90.0, max_lat + lat_pad)

    return (min_lon, min_lat, max_lon, max_lat)


def miles_to_latitude_degrees(miles: float) -> float:
    return miles / 69.0547


def miles_to_longitude_degrees(miles: float, at_latitude: float) -> float:
    scale = math.cos(math.radians(max(-89.5, min(89.5, at_latitude))))
    if scale < 1e-6:
        return 180.0
    return miles / (69.0547 * scale)


def densify_to_spacing(
    coordinates: Sequence[Coordinate], spacing_miles: float
) -> list[Coordinate]:
    """Resample a polyline to roughly even spacing.

    Used for corridor sampling, where a provider's geometry has very uneven
    vertex density (dense at interchanges, sparse on open highway) and an even
    sample is wanted instead.
    """
    if spacing_miles <= 0:
        raise ValueError("spacing_miles must be positive.")
    if len(coordinates) < 2:
        return list(coordinates)

    cumulative = cumulative_distances(coordinates)
    total = cumulative[-1]
    if total <= 0:
        return [coordinates[0]]

    output: list[Coordinate] = []
    steps = int(total // spacing_miles)
    for step in range(steps + 1):
        point, _, _ = locate_distance(coordinates, cumulative, step * spacing_miles)
        output.append(point)
    if not _almost_equal(output[-1], coordinates[-1]):
        output.append(tuple(coordinates[-1]))  # type: ignore[arg-type]
    return output


def _almost_equal(a: Coordinate, b: Coordinate, tolerance: float = 1e-7) -> bool:
    return abs(a[0] - b[0]) < tolerance and abs(a[1] - b[1]) < tolerance


def round_coordinate(point: Coordinate, precision: int = 4) -> Coordinate:
    """Round a coordinate for cache keys and forecast-grid deduplication.

    4 decimal places is roughly 11 m, far finer than any forecast grid cell, and
    keeps cache keys stable across floating-point noise.
    """
    return (round(point[0], precision), round(point[1], precision))


def nearest_index(
    points: Sequence[Coordinate], target: Coordinate
) -> Optional[int]:
    """Index of the point closest to ``target``; ``None`` for an empty input."""
    if not points:
        return None
    best_index = 0
    best_distance = haversine_miles(points[0], target)
    for index in range(1, len(points)):
        distance = haversine_miles(points[index], target)
        if distance < best_distance:
            best_distance = distance
            best_index = index
    return best_index
