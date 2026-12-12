"""Trip planning and health endpoints."""
from __future__ import annotations

import logging
import time

from django.conf import settings
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.routing.domain import GeoPoint
from apps.routing.registry import get_routing_provider, get_weather_provider
from common.exceptions import InvalidInputError

from .planner import plan_trip
from .presenters import present_trip_plan
from .serializers import PlanTripSerializer

logger = logging.getLogger("routeguard.api")


class HealthView(APIView):
    """Liveness probe plus a non-sensitive view of provider configuration."""

    def get(self, request: Request) -> Response:
        config = settings.ROUTEGUARD
        return Response(
            {
                "status": "ok",
                "service": "routeguard-api",
                "version": "1.0.0",
                "providers": {
                    "routing": config.get("ROUTING_PROVIDER", "tomtom"),
                    # Whether a key is present, never the key itself.
                    "routingConfigured": bool(config.get("TOMTOM_API_KEY"))
                    or config.get("ROUTING_PROVIDER") == "fixture",
                    "weather": "open-meteo",
                },
            }
        )


class PlanTripView(APIView):
    """``POST /api/v1/trips/plan/`` - compare weather-scored truck routes."""

    def post(self, request: Request) -> Response:
        serializer = PlanTripSerializer(data=request.data)
        if not serializer.is_valid():
            raise InvalidInputError(
                "Please correct the highlighted fields.",
                details=serializer.errors,
            )

        data = serializer.validated_data
        config = settings.ROUTEGUARD
        started = time.perf_counter()

        plan = plan_trip(
            routing_provider=get_routing_provider(),
            weather_provider=get_weather_provider(),
            origin=_to_point(data["origin"]),
            destination=_to_point(data["destination"]),
            departure_utc=data["departureTimeUtc"],
            load_lb=data["loadWeightLb"],
            interval_miles=int(data["checkpointIntervalMiles"]),
            max_alternatives=config["MAX_ALTERNATIVE_ROUTES"],
            max_checkpoints=config["MAX_CHECKPOINTS_PER_ROUTE"],
        )

        payload = present_trip_plan(plan)
        elapsed_ms = (time.perf_counter() - started) * 1000
        payload["meta"]["computeMs"] = round(elapsed_ms)

        logger.info(
            "Planned trip %s -> %s: %s route(s) in %.0f ms",
            plan.origin.label,
            plan.destination.label,
            len(plan.routes),
            elapsed_ms,
        )
        return Response(payload, status=status.HTTP_200_OK)


def _to_point(data: dict) -> GeoPoint:
    """Build a :class:`GeoPoint` from validated location data."""
    return GeoPoint(
        longitude=data["longitude"],
        latitude=data["latitude"],
        label=data["label"],
    )
