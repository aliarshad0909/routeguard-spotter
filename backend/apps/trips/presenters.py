"""Response shaping.

Keeps JSON construction out of the views and the domain layer, and is the
single place where the backend's snake_case domain becomes the frontend's
camelCase contract.
"""
from __future__ import annotations

from typing import Optional

from apps.risk.levels import RiskLevel
from apps.risk.summary import RouteRiskSummary

from .planner import PlannedRoute, ScoredCheckpoint, TripPlan, iso, sample_to_dict


def present_trip_plan(plan: TripPlan) -> dict:
    return {
        "origin": _present_point(plan.origin),
        "destination": _present_point(plan.destination),
        "departureTimeUtc": iso(plan.departure_utc),
        "loadWeightLb": plan.load_lb,
        "checkpointIntervalMiles": plan.interval_miles,
        "routes": [_present_route(route) for route in plan.routes],
        "recommendation": {
            "recommendedRouteId": plan.recommendation.recommended_id,
            "ranking": plan.recommendation.ranking,
            "explanation": plan.recommendation.explanation,
            "allRoutesProhibited": plan.recommendation.all_routes_prohibited,
        },
        "warnings": plan.warnings,
        "meta": {
            "routingProvider": plan.routing_provider,
            "routingIsLive": plan.routing_is_live,
            "weatherProvider": "open-meteo",
            "weatherRetrievedAt": iso(plan.weather_retrieved_at),
            "routeCount": len(plan.routes),
        },
    }


def _present_point(point) -> dict:
    return {
        "label": point.label,
        "longitude": point.longitude,
        "latitude": point.latitude,
    }


def _present_route(route: PlannedRoute) -> dict:
    return {
        "id": route.route_id,
        "label": route.label,
        "color": route.color,
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [round(lon, 5), round(lat, 5)] for lon, lat in route.route.coordinates
            ],
        },
        "distanceMiles": round(route.route.distance_miles, 1),
        "durationSeconds": round(route.route.duration_seconds),
        "departureTime": iso(route.departure_utc),
        "arrivalTime": iso(route.arrival_utc),
        "checkpoints": [
            _present_checkpoint(item) for item in route.scored
        ],
        "effectiveIntervalMiles": round(route.plan.effective_interval_miles, 2),
        "summary": _present_summary(route.summary),
        "recommended": route.recommended,
        "travelAllowed": route.travel_allowed,
    }


def _present_checkpoint(item: ScoredCheckpoint) -> dict:
    checkpoint = item.checkpoint
    level = item.assessment.level
    return {
        "index": checkpoint.index,
        "longitude": round(checkpoint.longitude, 5),
        "latitude": round(checkpoint.latitude, 5),
        "distanceMiles": round(checkpoint.distance_miles, 1),
        "elapsedSeconds": round(checkpoint.elapsed_seconds),
        "arrivalTime": iso(checkpoint.arrival_time_utc),
        "bearing": round(checkpoint.bearing, 1),
        "isOrigin": checkpoint.is_origin,
        "isDestination": checkpoint.is_destination,
        "weather": sample_to_dict(item.weather.sample),
        "forecastTime": iso(item.weather.forecast_time_utc),
        "weatherAvailable": item.weather.covered,
        "risk": _risk_slug(level),
        "riskLabel": level.label if level is not None else "Unknown",
        "riskExplanation": item.assessment.explanation,
    }


def _present_summary(summary: RouteRiskSummary) -> dict:
    miles = summary.miles_by_level
    return {
        "totalMiles": round(summary.total_miles, 1),
        "lowMiles": round(miles.get(RiskLevel.LOW, 0.0), 1),
        "moderateMiles": round(miles.get(RiskLevel.MODERATE, 0.0), 1),
        "highMiles": round(miles.get(RiskLevel.HIGH, 0.0), 1),
        "severeMiles": round(miles.get(RiskLevel.SEVERE, 0.0), 1),
        "noTravelMiles": round(miles.get(RiskLevel.NO_TRAVEL, 0.0), 1),
        "unknownMiles": round(summary.unknown_miles, 1),
        "averageRisk": (
            round(summary.average_risk, 3) if summary.average_risk is not None else None
        ),
        "maxRisk": _risk_slug(summary.max_risk),
        "maxRiskLabel": (
            summary.max_risk.label if summary.max_risk is not None else "Unknown"
        ),
        "weatherCoverage": round(summary.weather_coverage, 4),
        "hasCompleteWeather": summary.has_complete_weather,
    }


def _risk_slug(level: Optional[RiskLevel]) -> Optional[str]:
    return level.slug if level is not None else None
