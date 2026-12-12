"""Shared test fixtures.

Every test runs against recorded routing fixtures and a mocked Open-Meteo
endpoint. No test in the default run touches a live provider, so results are
deterministic - and a passing run proves RouteGuard's own logic, not external
API compatibility.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Callable, Iterator

import httpx
import pytest
import respx
from django.core.cache import cache

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

# Calm baseline: 10 mph wind, no precipitation, 50 F.
CALM = {"wind_kmh": 16.09344, "rain_mm": 0.0, "snow_cm": 0.0, "temp_c": 10.0}


@pytest.fixture(autouse=True)
def clear_cache() -> Iterator[None]:
    """Each test starts with an empty forecast/geocode cache."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def fixture_routing(settings) -> None:
    """Force the recorded routing provider for every test."""
    settings.ROUTEGUARD = {
        **settings.ROUTEGUARD,
        "ROUTING_PROVIDER": "fixture",
        "TOMTOM_API_KEY": "",
    }


@pytest.fixture
def departure() -> datetime:
    """A departure time comfortably inside the forecast horizon."""
    return (datetime.now(timezone.utc) + timedelta(hours=4)).replace(
        minute=0, second=0, microsecond=0
    )


def build_hourly(
    start: datetime,
    hours: int,
    *,
    wind_kmh: float = CALM["wind_kmh"],
    rain_mm: float = CALM["rain_mm"],
    snow_cm: float = CALM["snow_cm"],
    temp_c: float = CALM["temp_c"],
    missing: bool = False,
) -> dict:
    stamps = [
        (start + timedelta(hours=offset)).strftime("%Y-%m-%dT%H:00")
        for offset in range(hours)
    ]
    value = (lambda v: [None] * hours) if missing else (lambda v: [v] * hours)
    return {
        "time": stamps,
        "wind_speed_10m": value(wind_kmh),
        "wind_direction_10m": value(180.0),
        "rain": value(rain_mm),
        "snowfall": value(snow_cm),
        "temperature_2m": value(temp_c),
        "weather_code": value(0),
    }


@pytest.fixture
def mock_weather() -> Iterator[Callable[..., respx.MockRouter]]:
    """Mock Open-Meteo, echoing one document per requested coordinate."""

    def install(**overrides) -> respx.MockRouter:
        def responder(request: httpx.Request) -> httpx.Response:
            params = request.url.params
            latitudes = [float(v) for v in params["latitude"].split(",")]
            longitudes = [float(v) for v in params["longitude"].split(",")]
            start = datetime.fromisoformat(params["start_date"]).replace(
                tzinfo=timezone.utc
            )
            end = datetime.fromisoformat(params["end_date"]).replace(
                tzinfo=timezone.utc
            )
            hours = int((end - start).total_seconds() // 3600) + 24

            documents = [
                {
                    "latitude": latitude,
                    "longitude": longitude,
                    "hourly_units": {
                        "wind_speed_10m": "km/h",
                        "rain": "mm",
                        "snowfall": "cm",
                        "temperature_2m": "°C",
                    },
                    "hourly": build_hourly(start, hours, **overrides),
                }
                for latitude, longitude in zip(latitudes, longitudes)
            ]
            payload = documents if len(documents) > 1 else documents[0]
            return httpx.Response(200, json=payload)

        router = respx.mock(assert_all_called=False)
        router.get(url__startswith=FORECAST_URL).mock(side_effect=responder)
        router.start()
        return router

    routers: list[respx.MockRouter] = []

    def factory(**overrides) -> respx.MockRouter:
        router = install(**overrides)
        routers.append(router)
        return router

    yield factory

    for router in routers:
        router.stop()


@pytest.fixture
def chicago_indianapolis(departure: datetime) -> dict:
    """A valid plan request body for a corridor covered by the fixtures."""
    return {
        "origin": {
            "label": "Chicago, IL",
            "longitude": -87.6298,
            "latitude": 41.8781,
        },
        "destination": {
            "label": "Indianapolis, IN",
            "longitude": -86.1581,
            "latitude": 39.7684,
        },
        "departureTimeUtc": departure.isoformat().replace("+00:00", "Z"),
        "loadWeightLb": 42000,
        "checkpointIntervalMiles": 25,
    }
