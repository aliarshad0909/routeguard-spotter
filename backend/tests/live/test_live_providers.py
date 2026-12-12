"""Live provider smoke tests.

These are **excluded from the default test run** (`-m "not live"`). They are the
only tests that prove external API compatibility; everything else proves
RouteGuard's own logic against deterministic fixtures.

Run them explicitly::

    pytest -m live

TomTom tests skip themselves unless ``TOMTOM_API_KEY`` is set in the
environment.
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import pytest

from apps.routing.domain import GeoPoint, RouteRequest, TruckProfile
from apps.routing.providers.tomtom import TomTomProvider
from apps.weather.provider import OpenMeteoProvider, grid_key

pytestmark = pytest.mark.live

TOMTOM_KEY = os.environ.get("TOMTOM_API_KEY", "")
needs_tomtom = pytest.mark.skipif(
    not TOMTOM_KEY, reason="TOMTOM_API_KEY is not configured"
)

# Practical American test journeys from the assessment brief.
JOURNEYS = [
    ("Chicago", GeoPoint(-87.6298, 41.8781), "Indianapolis", GeoPoint(-86.1581, 39.7684)),
    ("Dallas", GeoPoint(-96.7970, 32.7767), "Houston", GeoPoint(-95.3698, 29.7604)),
    ("New York", GeoPoint(-74.0060, 40.7128), "Washington DC", GeoPoint(-77.0369, 38.9072)),
]


class TestOpenMeteoLive:
    def test_hourly_forecast_is_returned_and_normalized(self):
        provider = OpenMeteoProvider(max_retries=1)
        start = datetime.now(timezone.utc)
        end = start + timedelta(hours=24)
        point = (-87.6298, 41.8781)

        series = provider.fetch_series([point], start, end)
        forecast = series[grid_key(point)]

        assert forecast.hours, "Open-Meteo returned no hourly data"
        hour = forecast.at(start + timedelta(hours=3))
        assert hour is not None
        # Sanity-check the normalized ranges rather than exact values.
        assert 0 <= (hour.wind_mph or 0) < 250
        assert 0 <= (hour.rain_in_hr or 0) < 10
        assert -100 < (hour.temperature_f or 0) < 150

    def test_batched_request_returns_one_series_per_point(self):
        provider = OpenMeteoProvider(max_retries=1, batch_size=50)
        start = datetime.now(timezone.utc)
        points = [(-87.63 + index * 0.4, 41.88 - index * 0.2) for index in range(8)]
        series = provider.fetch_series(points, start, start + timedelta(hours=12))
        assert len(series) == len(points)


@needs_tomtom
class TestTomTomLive:
    def test_geocoding_resolves_a_us_city(self):
        provider = TomTomProvider(TOMTOM_KEY, max_retries=1)
        results = provider.geocode("Indianapolis, IN")
        assert results
        top = results[0]
        assert -87 < top.longitude < -85
        assert 39 < top.latitude < 41

    @pytest.mark.parametrize(
        ("origin_name", "origin", "destination_name", "destination"), JOURNEYS
    )
    def test_truck_routing_returns_distinct_alternatives(
        self, origin_name, origin, destination_name, destination
    ):
        provider = TomTomProvider(TOMTOM_KEY, max_retries=1)
        routes = provider.calculate_routes(
            RouteRequest(
                origin=origin,
                destination=destination,
                departure_time_utc=datetime.now(timezone.utc) + timedelta(hours=2),
                truck=TruckProfile(cargo_weight_lb=42_000),
                max_alternatives=2,
            )
        )

        assert routes, f"No truck route returned for {origin_name} -> {destination_name}"
        for route in routes:
            assert route.distance_miles > 50
            assert route.duration_seconds > 600
            assert len(route.coordinates) > 100

        # Alternatives must be genuinely distinct, never padded duplicates.
        distances = [round(route.distance_miles, 1) for route in routes]
        assert len(set(distances)) == len(distances)

        print(
            f"\n{origin_name} -> {destination_name}: {len(routes)} route(s) "
            + ", ".join(
                f"{route.distance_miles:.1f}mi/{route.duration_seconds / 3600:.2f}h"
                for route in routes
            )
        )
