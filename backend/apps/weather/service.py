"""Weather services: checkpoint sampling and corridor grids.

Two distinct concerns live here, and the assessment is explicit that they must
not be conflated:

1. **Checkpoint weather** drives the risk calculation and the recommendation.
   It is evaluated at each checkpoint's *estimated arrival time*.
2. **Corridor weather** drives the heatmap and the 0-48 hour forecast slider.
   It is a visual preview on an absolute clock and never changes the
   recommendation.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from apps.risk.engine import WeatherSample
from common.geo import (
    Coordinate,
    bearing_degrees,
    cumulative_distances,
    densify_to_spacing,
    miles_to_latitude_degrees,
    miles_to_longitude_degrees,
)

from .provider import ForecastSeries, OpenMeteoProvider, grid_key

CORRIDOR_HOURS = 48
# Five lanes rather than three: the same sample budget spread over narrower
# lateral steps, so the rendered field reads as a continuous corridor instead
# of showing the individual sampling lanes as stripes.
CORRIDOR_LATERAL_OFFSETS_MILES = (-20.0, -10.0, 0.0, 10.0, 20.0)


@dataclass(frozen=True)
class CheckpointWeather:
    """A weather sample resolved at one checkpoint's arrival time."""

    sample: WeatherSample
    covered: bool
    forecast_time_utc: datetime | None
    retrieved_at_utc: datetime | None


def sample_at_arrival(
    series_by_point: dict[Coordinate, ForecastSeries],
    coordinate: Coordinate,
    arrival_utc: datetime,
) -> CheckpointWeather:
    """Resolve the forecast for one checkpoint at its arrival time.

    Missing data is reported as missing. It is never substituted with a calm
    reading, because the risk engine must be able to tell "no risk" apart from
    "unknown risk".
    """
    series = series_by_point.get(grid_key(coordinate))
    if series is None:
        return CheckpointWeather(WeatherSample(), False, None, None)

    hour = series.at(arrival_utc)
    if hour is None:
        return CheckpointWeather(
            WeatherSample(), False, None, series.retrieved_at_utc
        )

    return CheckpointWeather(
        sample=WeatherSample(
            wind_mph=hour.wind_mph,
            rain_in_hr=hour.rain_in_hr,
            snow_in_hr=hour.snow_in_hr,
            temperature_f=hour.temperature_f,
            wind_direction_deg=hour.wind_direction_deg,
            weather_code=hour.weather_code,
        ),
        covered=True,
        forecast_time_utc=hour.time_utc,
        retrieved_at_utc=series.retrieved_at_utc,
    )


def build_corridor_grid(
    coordinates: Sequence[Coordinate], *, max_samples: int = 180
) -> list[Coordinate]:
    """A bounded sampling grid hugging the route corridor.

    The grid is a ribbon: evenly spaced points along the route spine, plus
    lateral offsets perpendicular to the direction of travel. Even spacing
    matters - sampling the provider's raw vertices would crowd points at
    interchanges and make the heatmap imply intensity where there is only
    geometry detail.
    """
    if len(coordinates) < 2:
        return [tuple(point) for point in coordinates]  # type: ignore[misc]

    lanes = len(CORRIDOR_LATERAL_OFFSETS_MILES)
    spine_budget = max(2, max_samples // lanes)

    total_miles = cumulative_distances(coordinates)[-1]
    if total_miles <= 0:
        return [coordinates[0]]

    spacing = max(total_miles / (spine_budget - 1), 1.0)
    spine = densify_to_spacing(coordinates, spacing)
    if len(spine) > spine_budget:
        stride = math.ceil(len(spine) / spine_budget)
        trimmed = spine[::stride]
        if trimmed[-1] != spine[-1]:
            trimmed.append(spine[-1])
        spine = trimmed

    grid: list[Coordinate] = []
    seen: set[Coordinate] = set()
    for index, point in enumerate(spine):
        following = spine[min(index + 1, len(spine) - 1)]
        preceding = spine[max(index - 1, 0)]
        heading = bearing_degrees(preceding, following)
        for offset in CORRIDOR_LATERAL_OFFSETS_MILES:
            candidate = _offset_perpendicular(point, heading, offset)
            key = grid_key(candidate)
            if key in seen:
                continue
            seen.add(key)
            grid.append(candidate)

    return grid[:max_samples]


def _offset_perpendicular(
    point: Coordinate, heading_deg: float, offset_miles: float
) -> Coordinate:
    if offset_miles == 0:
        return point
    perpendicular = math.radians((heading_deg + 90.0) % 360.0)
    north_miles = math.cos(perpendicular) * offset_miles
    east_miles = math.sin(perpendicular) * offset_miles
    return (
        point[0] + miles_to_longitude_degrees(east_miles, point[1]),
        point[1] + miles_to_latitude_degrees(north_miles),
    )


def corridor_hours(reference_utc: datetime, hours: int = CORRIDOR_HOURS) -> list[datetime]:
    """Hourly timestamps from the reference hour to ``hours`` ahead, inclusive."""
    base = reference_utc.astimezone(UTC).replace(
        minute=0, second=0, microsecond=0
    )
    return [base + timedelta(hours=offset) for offset in range(hours + 1)]


def fetch_corridor(
    provider: OpenMeteoProvider,
    coordinates: Sequence[Coordinate],
    reference_utc: datetime,
    *,
    max_samples: int = 180,
    hours: int = CORRIDOR_HOURS,
) -> tuple[list[Coordinate], list[datetime], dict[Coordinate, ForecastSeries]]:
    """Grid, hour axis and forecast series for the corridor heatmap."""
    grid = build_corridor_grid(coordinates, max_samples=max_samples)
    axis = corridor_hours(reference_utc, hours)
    series = provider.fetch_series(grid, axis[0], axis[-1])
    return grid, axis, series
