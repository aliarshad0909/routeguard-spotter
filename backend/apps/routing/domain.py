"""Provider-neutral routing domain types.

Nothing here mentions TomTom. A different routing provider only has to produce
these structures, which is what keeps the provider swappable.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Optional, Sequence

from common.geo import Coordinate, cumulative_distances

METERS_PER_MILE = 1609.344
POUNDS_PER_KILOGRAM = 2.2046226218

# A loaded tractor-trailer's *tare* weight: the rig itself, empty. The user
# enters cargo weight; routing providers expect gross vehicle weight, so the
# two must not be conflated. 32,000 lb is a standard tractor + 53 ft dry van
# combination and is used as a documented, configurable default.
DEFAULT_TARE_WEIGHT_LB = 32_000.0


@dataclass(frozen=True)
class GeoPoint:
    """A named location."""

    longitude: float
    latitude: float
    label: str = ""

    @property
    def coordinate(self) -> Coordinate:
        return (self.longitude, self.latitude)


@dataclass(frozen=True)
class RouteLeg:
    """A contiguous stretch of a route with provider-supplied travel time.

    ``start_index``/``end_index`` index into the parent route's coordinate list.
    When a provider supplies several legs, travel time is interpolated *within*
    each leg rather than across the whole route, which is materially more
    accurate where congestion is uneven.
    """

    start_index: int
    end_index: int
    distance_miles: float
    duration_seconds: float


@dataclass(frozen=True)
class ProviderRoute:
    """One route option exactly as the provider returned it."""

    coordinates: list[Coordinate]
    distance_miles: float
    duration_seconds: float
    legs: list[RouteLeg] = field(default_factory=list)
    name: str = ""
    major_roads: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if len(self.coordinates) < 2:
            raise ValueError("A route needs at least two coordinates.")

    @property
    def cumulative_miles(self) -> list[float]:
        return cumulative_distances(self.coordinates)


@dataclass(frozen=True)
class TruckProfile:
    """Vehicle parameters sent to the routing provider.

    ``cargo_weight_lb`` is what the driver typed. ``gross_weight_lb`` is what
    the provider is told, and is the one that affects bridge and road
    restrictions.
    """

    cargo_weight_lb: float
    tare_weight_lb: float = DEFAULT_TARE_WEIGHT_LB

    @property
    def gross_weight_lb(self) -> float:
        return self.cargo_weight_lb + self.tare_weight_lb

    @property
    def gross_weight_kg(self) -> int:
        return int(round(self.gross_weight_lb / POUNDS_PER_KILOGRAM))


@dataclass(frozen=True)
class RouteRequest:
    """Everything the routing provider needs for one comparison."""

    origin: GeoPoint
    destination: GeoPoint
    departure_time_utc: datetime
    truck: TruckProfile
    max_alternatives: int = 2


@dataclass(frozen=True)
class GeocodeResult:
    """One geocoding candidate."""

    label: str
    longitude: float
    latitude: float
    kind: str = ""
    country_code: str = ""

    @property
    def point(self) -> GeoPoint:
        return GeoPoint(self.longitude, self.latitude, self.label)


def meters_to_miles(meters: float) -> float:
    return meters / METERS_PER_MILE


def elapsed_seconds_at_distance(
    route: ProviderRoute, target_miles: float
) -> float:
    """Travel time from departure to ``target_miles`` along the route.

    Segment-level travel times from the provider are used where available: the
    elapsed time is accumulated leg by leg, and only *within* the leg that
    contains the target is time interpolated, weighted by distance.

    Where a provider returns a single leg (the common case for a point-to-point
    truck route), this degrades to distance-weighted interpolation across the
    whole route - a documented approximation that assumes uniform average speed
    within the leg.
    """
    total_miles = route.distance_miles
    if total_miles <= 0:
        return 0.0
    target = max(0.0, min(total_miles, target_miles))

    if not route.legs:
        return route.duration_seconds * (target / total_miles)

    elapsed = 0.0
    covered = 0.0
    for leg in route.legs:
        if covered + leg.distance_miles >= target - 1e-9:
            remaining = target - covered
            fraction = 0.0 if leg.distance_miles <= 0 else remaining / leg.distance_miles
            return elapsed + leg.duration_seconds * max(0.0, min(1.0, fraction))
        elapsed += leg.duration_seconds
        covered += leg.distance_miles

    # Target sits beyond the summed leg distances (rounding); return the total.
    return route.duration_seconds


def arrival_time_at_distance(
    route: ProviderRoute, departure_utc: datetime, target_miles: float
) -> datetime:
    """Absolute UTC arrival time at a distance along the route."""
    return departure_utc + timedelta(
        seconds=elapsed_seconds_at_distance(route, target_miles)
    )


def summarise_road_names(names: Sequence[str], limit: int = 2) -> str:
    """Human-friendly route label such as ``"I-65 / I-70"``."""
    seen: list[str] = []
    for name in names:
        cleaned = (name or "").strip()
        if cleaned and cleaned not in seen:
            seen.append(cleaned)
        if len(seen) >= limit:
            break
    return " / ".join(seen)


def describe_route_label(route: ProviderRoute, fallback: str) -> str:
    label = summarise_road_names(route.major_roads)
    if label:
        return f"via {label}"
    return route.name or fallback


def coordinate_or_none(value: Optional[Sequence[float]]) -> Optional[Coordinate]:
    if value is None or len(value) < 2:
        return None
    return (float(value[0]), float(value[1]))
