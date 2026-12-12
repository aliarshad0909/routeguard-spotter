"""Open-Meteo forecast provider.

Open-Meteo needs no API key and accepts comma-separated coordinate lists, so a
whole corridor of sample points is fetched in a handful of requests rather than
one request per point.

Performance measures implemented here:

* **Batching** - up to ``WEATHER_BATCH_SIZE`` coordinates per HTTP request.
* **Deduplication** - coordinates are rounded to a cache grid first, so
  checkpoints that fall in the same forecast cell are fetched once.
* **Caching** - each point's hourly series is cached for the configured TTL.
* **Bounded concurrency** - batches run on a small thread pool.
* **Timeouts and bounded retries** - inherited from :class:`ProviderClient`.
* **Freshness tracking** - every series records when it was retrieved.
"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional, Sequence

from common.caching import get_or_set, make_key
from common.exceptions import WeatherProviderError
from common.geo import Coordinate
from common.http import ProviderClient

from .units import celsius_to_fahrenheit, cm_to_inches, kmh_to_mph, mm_to_inches

logger = logging.getLogger("routeguard.weather")

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

HOURLY_VARIABLES = (
    "wind_speed_10m",
    "wind_direction_10m",
    "rain",
    "snowfall",
    "temperature_2m",
    "weather_code",
)

# ~1.1 km. Finer than any operational forecast grid cell, so rounding to this
# precision never changes which cell a point falls in, but it collapses the
# many near-identical checkpoint coordinates into a handful of cache keys.
CACHE_GRID_DECIMALS = 2


@dataclass(frozen=True)
class HourlyForecast:
    """One hour of normalized weather at one location (US customary units)."""

    time_utc: datetime
    wind_mph: Optional[float]
    wind_direction_deg: Optional[float]
    rain_in_hr: Optional[float]
    snow_in_hr: Optional[float]
    temperature_f: Optional[float]
    weather_code: Optional[int]


@dataclass
class ForecastSeries:
    """An hourly series for one location."""

    latitude: float
    longitude: float
    hours: list[HourlyForecast] = field(default_factory=list)
    retrieved_at_utc: Optional[datetime] = None

    def at(self, moment: datetime) -> Optional[HourlyForecast]:
        """The forecast hour containing ``moment``.

        Precipitation values are accumulations over the preceding hour, so the
        hour a timestamp falls *inside* is the correct bucket: 11:45 uses the
        11:00 entry. Returns ``None`` when the moment is outside the series,
        which the caller must surface as missing coverage - never as calm.
        """
        if not self.hours:
            return None
        target = moment.astimezone(timezone.utc).replace(
            minute=0, second=0, microsecond=0
        )
        index = int((target - self.hours[0].time_utc).total_seconds() // 3600)
        if index < 0 or index >= len(self.hours):
            return None
        return self.hours[index]

    @property
    def covers(self) -> tuple[Optional[datetime], Optional[datetime]]:
        if not self.hours:
            return (None, None)
        return (self.hours[0].time_utc, self.hours[-1].time_utc)


class OpenMeteoProvider:
    """Fetches and normalizes hourly forecasts for many coordinates."""

    name = "open-meteo"

    def __init__(
        self,
        *,
        timeout_seconds: float = 12.0,
        max_retries: int = 2,
        batch_size: int = 50,
        max_concurrency: int = 4,
        cache_ttl_seconds: int = 900,
        client: Optional[ProviderClient] = None,
    ) -> None:
        self.batch_size = max(1, batch_size)
        self.max_concurrency = max(1, max_concurrency)
        self.cache_ttl_seconds = cache_ttl_seconds
        self._client = client or ProviderClient(
            name="Open-Meteo",
            error_class=WeatherProviderError,
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

    # --- Public API --------------------------------------------------------
    def fetch_series(
        self,
        coordinates: Sequence[Coordinate],
        start_utc: datetime,
        end_utc: datetime,
    ) -> dict[Coordinate, ForecastSeries]:
        """Fetch hourly forecasts covering ``start_utc``..``end_utc``.

        Returns a mapping keyed by the *cache-grid* coordinate. Use
        :func:`grid_key` to look a point up.
        """
        if not coordinates:
            return {}

        start_date, end_date = _date_window(start_utc, end_utc)
        wanted = _unique_grid_points(coordinates)

        results: dict[Coordinate, ForecastSeries] = {}
        missing: list[Coordinate] = []

        for point in wanted:
            cached = _cached_series(point, start_date, end_date)
            if cached is not None:
                results[point] = cached
            else:
                missing.append(point)

        if missing:
            batches = [
                missing[index : index + self.batch_size]
                for index in range(0, len(missing), self.batch_size)
            ]
            workers = min(self.max_concurrency, len(batches))
            if workers > 1:
                with ThreadPoolExecutor(max_workers=workers) as pool:
                    fetched = list(
                        pool.map(
                            lambda batch: self._fetch_batch(batch, start_date, end_date),
                            batches,
                        )
                    )
            else:
                fetched = [
                    self._fetch_batch(batch, start_date, end_date) for batch in batches
                ]
            for chunk in fetched:
                results.update(chunk)

        return results

    # --- Internals ---------------------------------------------------------
    def _fetch_batch(
        self, points: list[Coordinate], start_date: str, end_date: str
    ) -> dict[Coordinate, ForecastSeries]:
        params = {
            "latitude": ",".join(f"{lat:.4f}" for _, lat in points),
            "longitude": ",".join(f"{lon:.4f}" for lon, _ in points),
            "hourly": ",".join(HOURLY_VARIABLES),
            "start_date": start_date,
            "end_date": end_date,
            "timezone": "UTC",
            "wind_speed_unit": "kmh",
            "precipitation_unit": "mm",
            "temperature_unit": "celsius",
        }

        payload = self._client.get_json(
            FORECAST_URL, params=params, context=f"forecast x{len(points)}"
        )

        # A single coordinate returns an object; several return a list.
        documents = payload if isinstance(payload, list) else [payload]
        if len(documents) != len(points):
            logger.warning(
                "Open-Meteo returned %s documents for %s points",
                len(documents),
                len(points),
            )

        retrieved_at = datetime.now(timezone.utc)
        output: dict[Coordinate, ForecastSeries] = {}
        for point, document in zip(points, documents):
            series = _parse_series(document, retrieved_at)
            output[point] = series
            _store_series(point, start_date, end_date, series, self.cache_ttl_seconds)
        return output


# --- Module-level helpers ---------------------------------------------------


def grid_key(point: Coordinate) -> Coordinate:
    """Snap a coordinate onto the forecast cache grid."""
    return (
        round(point[0], CACHE_GRID_DECIMALS),
        round(point[1], CACHE_GRID_DECIMALS),
    )


def _unique_grid_points(coordinates: Iterable[Coordinate]) -> list[Coordinate]:
    seen: dict[Coordinate, None] = {}
    for point in coordinates:
        seen.setdefault(grid_key(point), None)
    return list(seen.keys())


def _date_window(start_utc: datetime, end_utc: datetime) -> tuple[str, str]:
    """Whole-day window covering the trip, with a day of slack at each end."""
    start = (start_utc.astimezone(timezone.utc) - timedelta(hours=1)).date()
    end = (end_utc.astimezone(timezone.utc) + timedelta(hours=1)).date()
    return (start.isoformat(), end.isoformat())


def _series_cache_key(point: Coordinate, start_date: str, end_date: str) -> str:
    return make_key(
        "openmeteo:series",
        {"lon": point[0], "lat": point[1], "from": start_date, "to": end_date},
    )


def _cached_series(
    point: Coordinate, start_date: str, end_date: str
) -> Optional[ForecastSeries]:
    from django.core.cache import cache

    return cache.get(_series_cache_key(point, start_date, end_date))


def _store_series(
    point: Coordinate,
    start_date: str,
    end_date: str,
    series: ForecastSeries,
    ttl_seconds: int,
) -> None:
    from django.core.cache import cache

    cache.set(_series_cache_key(point, start_date, end_date), series, ttl_seconds)


def warm_series(
    point: Coordinate,
    start_date: str,
    end_date: str,
    producer,
    ttl_seconds: int,
) -> ForecastSeries:
    """Cache-aside fetch for a single point, deduplicated across threads."""
    return get_or_set(
        _series_cache_key(point, start_date, end_date), producer, ttl_seconds
    )


def _parse_series(document: dict, retrieved_at: datetime) -> ForecastSeries:
    hourly = document.get("hourly") or {}
    times = hourly.get("time") or []

    def column(name: str) -> list:
        values = hourly.get(name) or []
        if len(values) < len(times):
            values = list(values) + [None] * (len(times) - len(values))
        return values

    winds = column("wind_speed_10m")
    directions = column("wind_direction_10m")
    rains = column("rain")
    snows = column("snowfall")
    temperatures = column("temperature_2m")
    codes = column("weather_code")

    hours: list[HourlyForecast] = []
    for index, stamp in enumerate(times):
        parsed_time = _parse_timestamp(stamp)
        if parsed_time is None:
            continue
        hours.append(
            HourlyForecast(
                time_utc=parsed_time,
                wind_mph=kmh_to_mph(_as_float(winds[index])),
                wind_direction_deg=_as_float(directions[index]),
                rain_in_hr=mm_to_inches(_as_float(rains[index])),
                snow_in_hr=cm_to_inches(_as_float(snows[index])),
                temperature_f=celsius_to_fahrenheit(_as_float(temperatures[index])),
                weather_code=_as_int(codes[index]),
            )
        )

    return ForecastSeries(
        latitude=float(document.get("latitude", 0.0) or 0.0),
        longitude=float(document.get("longitude", 0.0) or 0.0),
        hours=hours,
        retrieved_at_utc=retrieved_at,
    )


def _parse_timestamp(value) -> Optional[datetime]:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _as_float(value) -> Optional[float]:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _as_int(value) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None
