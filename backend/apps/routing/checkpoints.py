"""Checkpoint sampling along real route geometry.

Checkpoints are placed by walking the provider's actual polyline, never by
interpolating a straight line between origin and destination. The origin and
destination are always included, and the final partial segment is preserved at
its true length rather than being rounded up to a full interval.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Optional

from common.geo import (
    Coordinate,
    cumulative_distances,
    locate_distance,
    bearing_degrees,
)

from .domain import ProviderRoute, elapsed_seconds_at_distance

VALID_INTERVALS_MILES = (10, 25, 50)


@dataclass(frozen=True)
class Checkpoint:
    """A sampling point along a route, with its estimated arrival time."""

    index: int
    longitude: float
    latitude: float
    distance_miles: float
    elapsed_seconds: float
    arrival_time_utc: datetime
    bearing: float
    is_origin: bool = False
    is_destination: bool = False

    @property
    def coordinate(self) -> Coordinate:
        return (self.longitude, self.latitude)


@dataclass(frozen=True)
class CheckpointPlan:
    """Checkpoints for one route plus the interval actually used."""

    checkpoints: list[Checkpoint]
    requested_interval_miles: int
    effective_interval_miles: float
    was_downsampled: bool


def effective_interval(
    distance_miles: float, requested_interval_miles: int, max_checkpoints: int
) -> tuple[float, bool]:
    """Widen the interval only if the request would blow the checkpoint budget.

    Returns ``(interval, was_widened)``. For every trip length this assessment
    targets, the requested interval is used unchanged; the guard exists so a
    transcontinental trip at 10-mile spacing cannot issue thousands of forecast
    lookups.
    """
    if requested_interval_miles <= 0:
        raise ValueError("Checkpoint interval must be positive.")
    if distance_miles <= 0 or max_checkpoints < 2:
        return float(requested_interval_miles), False

    # +1 for the origin, +1 for a possible partial final segment.
    projected = math.floor(distance_miles / requested_interval_miles) + 2
    if projected <= max_checkpoints:
        return float(requested_interval_miles), False

    widened = distance_miles / (max_checkpoints - 1)
    return widened, True


def generate_checkpoints(
    route: ProviderRoute,
    departure_utc: datetime,
    interval_miles: int,
    *,
    max_checkpoints: int = 160,
) -> CheckpointPlan:
    """Sample ``route`` every ``interval_miles`` along its real geometry."""
    coordinates = route.coordinates
    cumulative = cumulative_distances(coordinates)
    geometry_miles = cumulative[-1]

    # The provider's reported distance is authoritative for display, but
    # sampling must walk the geometry we actually have. They agree closely;
    # scaling keeps reported checkpoint distances consistent with the headline
    # route distance.
    scale = (
        route.distance_miles / geometry_miles
        if geometry_miles > 0 and route.distance_miles > 0
        else 1.0
    )

    interval, widened = effective_interval(
        route.distance_miles, interval_miles, max_checkpoints
    )

    targets: list[float] = []
    step = 0
    while True:
        marker = step * interval
        if marker >= route.distance_miles - 1e-9:
            break
        targets.append(marker)
        step += 1

    # Always finish exactly at the destination. When the last interval marker
    # lands very close to the end, it is replaced rather than duplicated, which
    # is what keeps the final partial segment honest.
    if targets and (route.distance_miles - targets[-1]) < interval * 0.05:
        targets[-1] = route.distance_miles
    else:
        targets.append(route.distance_miles)

    checkpoints: list[Checkpoint] = []
    last_index = len(targets) - 1
    for index, reported_miles in enumerate(targets):
        geometry_target = reported_miles / scale if scale else reported_miles
        point, segment_index, _ = locate_distance(
            coordinates, cumulative, geometry_target
        )
        elapsed = elapsed_seconds_at_distance(route, reported_miles)
        next_index = min(segment_index + 1, len(coordinates) - 1)
        heading = (
            bearing_degrees(coordinates[segment_index], coordinates[next_index])
            if len(coordinates) > 1
            else 0.0
        )
        checkpoints.append(
            Checkpoint(
                index=index,
                longitude=point[0],
                latitude=point[1],
                distance_miles=reported_miles,
                elapsed_seconds=elapsed,
                arrival_time_utc=departure_utc + timedelta(seconds=elapsed),
                bearing=heading,
                is_origin=index == 0,
                is_destination=index == last_index,
            )
        )

    return CheckpointPlan(
        checkpoints=checkpoints,
        requested_interval_miles=interval_miles,
        effective_interval_miles=interval,
        was_downsampled=widened,
    )


def segment_lengths(checkpoints: list[Checkpoint], total_miles: float) -> list[float]:
    """Distance covered by each checkpoint-to-checkpoint segment.

    There are ``len(checkpoints) - 1`` segments. The lengths always sum to
    ``total_miles``, including the final partial segment, which is simply
    shorter than the interval.
    """
    if len(checkpoints) < 2:
        return []
    lengths = [
        later.distance_miles - earlier.distance_miles
        for earlier, later in zip(checkpoints, checkpoints[1:])
    ]
    # Absorb floating-point drift into the final segment so the sum is exact.
    drift = total_miles - sum(lengths)
    if lengths:
        lengths[-1] = max(0.0, lengths[-1] + drift)
    return lengths


def checkpoint_at_time(
    checkpoints: list[Checkpoint], moment: datetime
) -> Optional[Checkpoint]:
    """The last checkpoint the truck has reached at ``moment`` (UTC)."""
    reached: Optional[Checkpoint] = None
    for checkpoint in checkpoints:
        if checkpoint.arrival_time_utc <= moment:
            reached = checkpoint
        else:
            break
    return reached
