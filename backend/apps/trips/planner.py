"""Trip planning orchestration.

Pulls together the four independent layers - routing, checkpoint sampling,
weather and risk - and produces a fully scored comparison. Each layer stays
unaware of the others; this module is the only place that knows the order of
operations.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Optional, Sequence

from apps.risk.engine import RiskAssessment, WeatherSample, calculate_checkpoint_risk
from apps.risk.levels import RiskLevel
from apps.risk.recommendation import (
    Recommendation,
    RouteCandidate,
    recommend_route,
)
from apps.risk.summary import CheckpointRisk, RouteRiskSummary, calculate_route_risk
from apps.routing.checkpoints import (
    Checkpoint,
    CheckpointPlan,
    generate_checkpoints,
    segment_lengths,
)
from apps.routing.domain import (
    GeoPoint,
    ProviderRoute,
    RouteRequest,
    TruckProfile,
    describe_route_label,
)
from apps.routing.providers.base import RoutingProvider
from apps.weather.provider import OpenMeteoProvider
from apps.weather.service import CheckpointWeather, sample_at_arrival
from common.exceptions import InsufficientForecastCoverageError, NoRouteAvailableError
from common.geo import Coordinate

logger = logging.getLogger("routeguard.trips")

ROUTE_COLORS = ("#008F88", "#4055E8", "#9333EA")


@dataclass(frozen=True)
class ScoredCheckpoint:
    """A checkpoint with its arrival-time weather and risk classification."""

    checkpoint: Checkpoint
    weather: CheckpointWeather
    assessment: RiskAssessment


@dataclass(frozen=True)
class PlannedRoute:
    """One fully scored route option."""

    route_id: str
    index: int
    label: str
    color: str
    route: ProviderRoute
    plan: CheckpointPlan
    scored: list[ScoredCheckpoint]
    summary: RouteRiskSummary
    departure_utc: datetime
    arrival_utc: datetime
    recommended: bool = False

    @property
    def travel_allowed(self) -> bool:
        return self.summary.travel_allowed


@dataclass(frozen=True)
class TripPlan:
    """The complete comparison returned to the client."""

    origin: GeoPoint
    destination: GeoPoint
    departure_utc: datetime
    load_lb: float
    interval_miles: int
    routes: list[PlannedRoute]
    recommendation: Recommendation
    routing_provider: str
    routing_is_live: bool
    weather_retrieved_at: Optional[datetime]
    warnings: list[str] = field(default_factory=list)


def plan_trip(
    *,
    routing_provider: RoutingProvider,
    weather_provider: OpenMeteoProvider,
    origin: GeoPoint,
    destination: GeoPoint,
    departure_utc: datetime,
    load_lb: float,
    interval_miles: int,
    max_alternatives: int = 2,
    max_checkpoints: int = 160,
    tare_weight_lb: Optional[float] = None,
) -> TripPlan:
    """Build, score and rank route options for one trip."""
    truck = (
        TruckProfile(cargo_weight_lb=load_lb)
        if tare_weight_lb is None
        else TruckProfile(cargo_weight_lb=load_lb, tare_weight_lb=tare_weight_lb)
    )

    routes = routing_provider.calculate_routes(
        RouteRequest(
            origin=origin,
            destination=destination,
            departure_time_utc=departure_utc,
            truck=truck,
            max_alternatives=max_alternatives,
        )
    )
    if not routes:
        raise NoRouteAvailableError()

    warnings: list[str] = []
    if len(routes) < 3:
        warnings.append(
            f"The routing provider returned {len(routes)} distinct truck "
            f"route{'s' if len(routes) != 1 else ''} for this trip. "
            "Near-identical alternatives are discarded rather than duplicated."
        )

    plans = [
        generate_checkpoints(
            route, departure_utc, interval_miles, max_checkpoints=max_checkpoints
        )
        for route in routes
    ]

    if any(plan.was_downsampled for plan in plans):
        warnings.append(
            "This trip is long enough that the checkpoint interval was widened "
            "to keep forecast lookups within the provider's limits."
        )

    # One batched weather fetch covering every checkpoint on every route.
    all_coordinates: list[Coordinate] = [
        checkpoint.coordinate for plan in plans for checkpoint in plan.checkpoints
    ]
    window_start = departure_utc
    window_end = max(
        plan.checkpoints[-1].arrival_time_utc for plan in plans if plan.checkpoints
    )

    series = weather_provider.fetch_series(all_coordinates, window_start, window_end)

    planned: list[PlannedRoute] = []
    retrieved_times: list[datetime] = []

    for index, (route, plan) in enumerate(zip(routes, plans)):
        scored: list[ScoredCheckpoint] = []
        for checkpoint in plan.checkpoints:
            weather = sample_at_arrival(
                series, checkpoint.coordinate, checkpoint.arrival_time_utc
            )
            if weather.retrieved_at_utc:
                retrieved_times.append(weather.retrieved_at_utc)
            assessment = calculate_checkpoint_risk(weather.sample, load_lb)
            scored.append(ScoredCheckpoint(checkpoint, weather, assessment))

        lengths = segment_lengths(plan.checkpoints, route.distance_miles)
        summary = calculate_route_risk(
            [
                CheckpointRisk(
                    distance_miles=item.checkpoint.distance_miles,
                    level=item.assessment.level,
                    covered=item.weather.covered,
                )
                for item in scored
            ],
            route.distance_miles,
            lengths,
        )

        arrival = departure_utc + timedelta(seconds=route.duration_seconds)
        planned.append(
            PlannedRoute(
                route_id=f"route-{index + 1}",
                index=index,
                label=describe_route_label(route, f"Route {index + 1}"),
                color=ROUTE_COLORS[index % len(ROUTE_COLORS)],
                route=route,
                plan=plan,
                scored=scored,
                summary=summary,
                departure_utc=departure_utc,
                arrival_utc=arrival,
            )
        )

    if all(route.summary.weather_coverage <= 0 for route in planned):
        raise InsufficientForecastCoverageError(
            "No forecast data was returned for any checkpoint on this trip, so "
            "weather risk cannot be assessed."
        )

    recommendation = recommend_route(
        [
            RouteCandidate(
                route_id=route.route_id,
                label=route.label,
                summary=route.summary,
                duration_seconds=route.route.duration_seconds,
                distance_miles=route.route.distance_miles,
            )
            for route in planned
        ]
    )

    planned = [
        PlannedRoute(
            route_id=route.route_id,
            index=route.index,
            label=route.label,
            color=route.color,
            route=route.route,
            plan=route.plan,
            scored=route.scored,
            summary=route.summary,
            departure_utc=route.departure_utc,
            arrival_utc=route.arrival_utc,
            recommended=route.route_id == recommendation.recommended_id,
        )
        for route in planned
    ]

    warnings.extend(recommendation.warnings)
    for route in planned:
        if not route.summary.has_complete_weather and route.summary.weather_coverage > 0:
            warnings.append(
                f"{route.label}: forecast covers "
                f"{route.summary.weather_coverage * 100:.0f}% of checkpoints."
            )

    return TripPlan(
        origin=origin,
        destination=destination,
        departure_utc=departure_utc,
        load_lb=load_lb,
        interval_miles=interval_miles,
        routes=planned,
        recommendation=recommendation,
        routing_provider=getattr(routing_provider, "name", "unknown"),
        routing_is_live=bool(getattr(routing_provider, "is_live", False)),
        weather_retrieved_at=max(retrieved_times) if retrieved_times else None,
        warnings=_dedupe(warnings),
    )


def _dedupe(values: Sequence[str]) -> list[str]:
    seen: dict[str, None] = {}
    for value in values:
        seen.setdefault(value, None)
    return list(seen.keys())


def risk_slug(level: Optional[RiskLevel]) -> Optional[str]:
    return level.slug if level is not None else None


def sample_to_dict(sample: WeatherSample) -> dict:
    return {
        "windMph": _round(sample.wind_mph, 1),
        "windDirectionDeg": _round(sample.wind_direction_deg, 0),
        "rainInHr": _round(sample.rain_in_hr, 3),
        "snowInHr": _round(sample.snow_in_hr, 3),
        "temperatureF": _round(sample.temperature_f, 1),
        "weatherCode": sample.weather_code,
    }


def _round(value: Optional[float], digits: int) -> Optional[float]:
    if value is None:
        return None
    return round(float(value), digits)


def iso(moment: Optional[datetime]) -> Optional[str]:
    if moment is None:
        return None
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
