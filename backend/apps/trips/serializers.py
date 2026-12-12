"""Request validation for the trip planning API."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from django.conf import settings
from rest_framework import serializers

from apps.routing.checkpoints import VALID_INTERVALS_MILES
from apps.routing.domain import GeoPoint
from common.geo import haversine_miles

# Two locations closer together than this cannot form a meaningful trip.
MIN_TRIP_SEPARATION_MILES = 1.0
# Open-Meteo publishes recent past hours too; a small grace window lets a
# driver plan a trip that departs "now" without tripping validation.
DEPARTURE_PAST_GRACE_MINUTES = 60


class LocationSerializer(serializers.Serializer):
    """A resolved location. The client geocodes first, then sends coordinates."""

    label = serializers.CharField(max_length=240)
    longitude = serializers.FloatField(min_value=-180.0, max_value=180.0)
    latitude = serializers.FloatField(min_value=-90.0, max_value=90.0)

    def to_point(self) -> GeoPoint:
        data = self.validated_data
        return GeoPoint(
            longitude=data["longitude"],
            latitude=data["latitude"],
            label=data["label"],
        )


class PlanTripSerializer(serializers.Serializer):
    """Validated ``POST /api/v1/trips/plan/`` payload."""

    origin = LocationSerializer()
    destination = LocationSerializer()
    departureTimeUtc = serializers.DateTimeField()
    loadWeightLb = serializers.FloatField(min_value=0.0)
    checkpointIntervalMiles = serializers.ChoiceField(
        choices=VALID_INTERVALS_MILES, default=25
    )

    def validate_departureTimeUtc(self, value: datetime) -> datetime:
        moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        moment = moment.astimezone(timezone.utc)
        now = datetime.now(timezone.utc)

        if moment < now - timedelta(minutes=DEPARTURE_PAST_GRACE_MINUTES):
            raise serializers.ValidationError(
                "Departure time is in the past. Choose a departure from now "
                "onwards so arrival-time forecasts are available."
            )

        horizon_hours = settings.ROUTEGUARD["FORECAST_HORIZON_HOURS"]
        if moment > now + timedelta(hours=horizon_hours):
            days = horizon_hours // 24
            raise serializers.ValidationError(
                f"Departure time is beyond the {horizon_hours}-hour "
                f"({days}-day) forecast horizon. Weather risk cannot be "
                "assessed that far ahead."
            )
        return moment

    def validate_loadWeightLb(self, value: float) -> float:
        maximum = settings.ROUTEGUARD["MAX_LOAD_LB"]
        if value > maximum:
            raise serializers.ValidationError(
                f"Load weight cannot exceed {maximum:,.0f} lb. Enter the cargo "
                "weight, not the gross vehicle weight."
            )
        return value

    def validate(self, attrs: dict) -> dict:
        origin = attrs["origin"]
        destination = attrs["destination"]
        separation = haversine_miles(
            (origin["longitude"], origin["latitude"]),
            (destination["longitude"], destination["latitude"]),
        )
        if separation < MIN_TRIP_SEPARATION_MILES:
            raise serializers.ValidationError(
                {
                    "destination": (
                        "Origin and destination are the same location. Choose "
                        "two different places."
                    )
                }
            )
        return attrs


class CorridorWeatherSerializer(serializers.Serializer):
    """Validated ``POST /api/v1/weather/corridor/`` payload."""

    coordinates = serializers.ListField(
        child=serializers.ListField(
            child=serializers.FloatField(), min_length=2, max_length=2
        ),
        min_length=2,
        max_length=20_000,
    )
    referenceTimeUtc = serializers.DateTimeField()
    loadWeightLb = serializers.FloatField(min_value=0.0, default=0.0)
    hours = serializers.IntegerField(min_value=1, max_value=48, default=48)

    def validate_coordinates(self, value: list[list[float]]) -> list[list[float]]:
        for longitude, latitude in value:
            if not (-180.0 <= longitude <= 180.0) or not (-90.0 <= latitude <= 90.0):
                raise serializers.ValidationError(
                    "Coordinates must be [longitude, latitude] pairs in degrees."
                )
        return value

    def validate_referenceTimeUtc(self, value: datetime) -> datetime:
        moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return moment.astimezone(timezone.utc)


class GeocodeQuerySerializer(serializers.Serializer):
    """Validated ``GET /api/v1/geocode/`` query string."""

    q = serializers.CharField(min_length=2, max_length=160, trim_whitespace=True)
    limit = serializers.IntegerField(min_value=1, max_value=10, default=5)
