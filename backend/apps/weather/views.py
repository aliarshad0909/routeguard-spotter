"""Corridor weather endpoint powering the heatmap and the 0-48 hour slider.

The response is **columnar**: one array of grid points, one array of hour
stamps, and parallel value matrices. This keeps the payload for ~180 points x
49 hours to a few hundred kilobytes instead of tens of thousands of JSON
objects, and lets the frontend index a timestep with a single array lookup
rather than a filter - which is what makes slider scrubbing and playback smooth
without re-fetching anything.
"""
from __future__ import annotations

import logging
from typing import Optional

from django.conf import settings
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.risk.engine import WeatherSample, calculate_checkpoint_risk
from apps.routing.registry import get_weather_provider
from apps.trips.planner import iso
from apps.trips.serializers import CorridorWeatherSerializer
from common.exceptions import InvalidInputError

from .provider import grid_key
from .service import fetch_corridor

logger = logging.getLogger("routeguard.api")


class CorridorWeatherView(APIView):
    """``POST /api/v1/weather/corridor/``.

    Takes route geometry and returns a bounded forecast grid over the trip
    corridor. This is a *preview* surface: it never alters the planned
    departure time or the route recommendation.
    """

    def post(self, request: Request) -> Response:
        serializer = CorridorWeatherSerializer(data=request.data)
        if not serializer.is_valid():
            raise InvalidInputError(
                "The corridor request was invalid.", details=serializer.errors
            )

        data = serializer.validated_data
        coordinates = [(float(lon), float(lat)) for lon, lat in data["coordinates"]]
        reference = data["referenceTimeUtc"]
        load_lb = float(data["loadWeightLb"])
        hours = int(data["hours"])

        config = settings.ROUTEGUARD
        grid, axis, series_by_point = fetch_corridor(
            get_weather_provider(),
            coordinates,
            reference,
            max_samples=config["HEATMAP_MAX_SAMPLES"],
            hours=hours,
        )

        wind: list[list[Optional[float]]] = []
        rain: list[list[Optional[float]]] = []
        snow: list[list[Optional[float]]] = []
        temperature: list[list[Optional[float]]] = []
        risk: list[list[Optional[int]]] = []

        covered_cells = 0
        total_cells = 0
        retrieved_at = None

        for point in grid:
            series = series_by_point.get(grid_key(point))
            if series is not None and series.retrieved_at_utc:
                retrieved_at = max(
                    retrieved_at or series.retrieved_at_utc, series.retrieved_at_utc
                )

            point_wind: list[Optional[float]] = []
            point_rain: list[Optional[float]] = []
            point_snow: list[Optional[float]] = []
            point_temperature: list[Optional[float]] = []
            point_risk: list[Optional[int]] = []

            for moment in axis:
                total_cells += 1
                hour = series.at(moment) if series is not None else None
                if hour is None:
                    point_wind.append(None)
                    point_rain.append(None)
                    point_snow.append(None)
                    point_temperature.append(None)
                    point_risk.append(None)
                    continue

                covered_cells += 1
                point_wind.append(_round(hour.wind_mph, 1))
                point_rain.append(_round(hour.rain_in_hr, 3))
                point_snow.append(_round(hour.snow_in_hr, 3))
                point_temperature.append(_round(hour.temperature_f, 1))

                assessment = calculate_checkpoint_risk(
                    WeatherSample(
                        wind_mph=hour.wind_mph,
                        rain_in_hr=hour.rain_in_hr,
                        snow_in_hr=hour.snow_in_hr,
                    ),
                    load_lb,
                )
                point_risk.append(
                    int(assessment.level) if assessment.level is not None else None
                )

            wind.append(point_wind)
            rain.append(point_rain)
            snow.append(point_snow)
            temperature.append(point_temperature)
            risk.append(point_risk)

        coverage = covered_cells / total_cells if total_cells else 0.0

        return Response(
            {
                "referenceTimeUtc": iso(axis[0]),
                "hours": [iso(moment) for moment in axis],
                "points": [[round(lon, 4), round(lat, 4)] for lon, lat in grid],
                "series": {
                    "windMph": wind,
                    "rainInHr": rain,
                    "snowInHr": snow,
                    "temperatureF": temperature,
                    "riskIndex": risk,
                },
                "meta": {
                    "provider": "open-meteo",
                    "pointCount": len(grid),
                    "hourCount": len(axis),
                    "coverage": round(coverage, 4),
                    "loadWeightLb": load_lb,
                    "retrievedAt": iso(retrieved_at),
                    "isForecastPreview": True,
                },
            }
        )


def _round(value: Optional[float], digits: int) -> Optional[float]:
    if value is None:
        return None
    return round(float(value), digits)
