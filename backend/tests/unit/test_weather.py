"""Weather unit conversion, series parsing, arrival-time lookup and corridor grids."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from apps.risk.engine import calculate_checkpoint_risk
from apps.risk.levels import RiskLevel
from apps.weather.provider import (
    ForecastSeries,
    HourlyForecast,
    _parse_series,
    grid_key,
)
from apps.weather.service import (
    build_corridor_grid,
    corridor_hours,
    sample_at_arrival,
)
from apps.weather.units import (
    celsius_to_fahrenheit,
    cm_to_inches,
    kmh_to_mph,
    mm_to_inches,
)
from common.geo import haversine_miles


class TestUnitConversions:
    @pytest.mark.parametrize(
        ("kmh", "mph"),
        [(0, 0.0), (1.609344, 1.0), (40.2336, 25.0), (56.32704, 35.0), (88.5139, 55.0)],
    )
    def test_wind_kmh_to_mph(self, kmh, mph):
        assert kmh_to_mph(kmh) == pytest.approx(mph, abs=1e-3)

    @pytest.mark.parametrize(
        ("mm", "inches"), [(0, 0.0), (25.4, 1.0), (2.54, 0.1), (6.35, 0.25)]
    )
    def test_rain_mm_to_inches(self, mm, inches):
        assert mm_to_inches(mm) == pytest.approx(inches, abs=1e-9)

    @pytest.mark.parametrize(
        ("cm", "inches"), [(0, 0.0), (2.54, 1.0), (1.27, 0.5), (7.62, 3.0)]
    )
    def test_snow_cm_to_inches(self, cm, inches):
        assert cm_to_inches(cm) == pytest.approx(inches, abs=1e-9)

    @pytest.mark.parametrize(
        ("celsius", "fahrenheit"), [(0, 32.0), (100, 212.0), (-40, -40.0), (20, 68.0)]
    )
    def test_temperature(self, celsius, fahrenheit):
        assert celsius_to_fahrenheit(celsius) == pytest.approx(fahrenheit)

    def test_none_passes_through(self):
        assert kmh_to_mph(None) is None
        assert mm_to_inches(None) is None
        assert cm_to_inches(None) is None
        assert celsius_to_fahrenheit(None) is None

    def test_converted_values_land_on_the_intended_risk_band(self):
        """A 56.4 km/h wind is 35.0 mph, which must classify as High."""
        from apps.risk.engine import classify_wind_risk

        assert classify_wind_risk(kmh_to_mph(56.33)) is RiskLevel.HIGH
        assert classify_wind_risk(kmh_to_mph(56.0)) is RiskLevel.MODERATE
        # 6.35 mm/hr of rain is exactly 0.25 in/hr -> High under the
        # higher-adjacent-band rule.
        from apps.risk.engine import classify_rain_risk

        assert classify_rain_risk(mm_to_inches(6.35)) is RiskLevel.HIGH


SAMPLE_DOCUMENT = {
    "latitude": 41.88,
    "longitude": -87.63,
    "hourly": {
        "time": [
            "2026-06-01T10:00",
            "2026-06-01T11:00",
            "2026-06-01T12:00",
        ],
        "wind_speed_10m": [16.09344, 56.32704, None],
        "wind_direction_10m": [180, 200, 220],
        "rain": [0.0, 6.35, 0.0],
        "snowfall": [0.0, 0.0, 0.0],
        "temperature_2m": [20.0, 21.0, 22.0],
        "weather_code": [0, 63, 3],
    },
}


class TestSeriesParsing:
    def test_values_are_normalized_to_us_customary(self):
        series = _parse_series(SAMPLE_DOCUMENT, datetime.now(timezone.utc))
        assert len(series.hours) == 3
        assert series.hours[0].wind_mph == pytest.approx(10.0, abs=1e-3)
        assert series.hours[1].wind_mph == pytest.approx(35.0, abs=1e-3)
        assert series.hours[1].rain_in_hr == pytest.approx(0.25, abs=1e-6)
        assert series.hours[0].temperature_f == pytest.approx(68.0)

    def test_missing_values_stay_none(self):
        series = _parse_series(SAMPLE_DOCUMENT, datetime.now(timezone.utc))
        assert series.hours[2].wind_mph is None

    def test_timestamps_are_timezone_aware_utc(self):
        series = _parse_series(SAMPLE_DOCUMENT, datetime.now(timezone.utc))
        assert series.hours[0].time_utc == datetime(
            2026, 6, 1, 10, 0, tzinfo=timezone.utc
        )

    def test_freshness_is_recorded(self):
        stamp = datetime(2026, 6, 1, 9, 30, tzinfo=timezone.utc)
        series = _parse_series(SAMPLE_DOCUMENT, stamp)
        assert series.retrieved_at_utc == stamp

    def test_short_columns_are_padded_rather_than_misaligned(self):
        document = {
            "latitude": 0,
            "longitude": 0,
            "hourly": {
                "time": ["2026-06-01T10:00", "2026-06-01T11:00"],
                "wind_speed_10m": [16.09344],
                "rain": [],
                "snowfall": [],
                "temperature_2m": [],
                "weather_code": [],
            },
        }
        series = _parse_series(document, datetime.now(timezone.utc))
        assert series.hours[0].wind_mph == pytest.approx(10.0, abs=1e-3)
        assert series.hours[1].wind_mph is None


def build_series(start: datetime, winds_mph: list[float]) -> ForecastSeries:
    return ForecastSeries(
        latitude=40.0,
        longitude=-90.0,
        hours=[
            HourlyForecast(
                time_utc=start + timedelta(hours=offset),
                wind_mph=wind,
                wind_direction_deg=180.0,
                rain_in_hr=0.0,
                snow_in_hr=0.0,
                temperature_f=50.0,
                weather_code=0,
            )
            for offset, wind in enumerate(winds_mph)
        ],
        retrieved_at_utc=start,
    )


class TestArrivalTimeLookup:
    """The assessment's central requirement: weather at the *arrival* hour."""

    def test_departure_hour_is_not_used_for_a_later_checkpoint(self):
        start = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
        # Calm at 08:00, gale at 11:00.
        series = build_series(start, [5.0, 5.0, 5.0, 48.0, 5.0])
        point = (-90.0, 40.0)
        mapping = {grid_key(point): series}

        departure_weather = sample_at_arrival(mapping, point, start)
        arrival_weather = sample_at_arrival(
            mapping, point, start + timedelta(hours=3)
        )

        assert departure_weather.sample.wind_mph == pytest.approx(5.0)
        assert arrival_weather.sample.wind_mph == pytest.approx(48.0)
        assert (
            calculate_checkpoint_risk(arrival_weather.sample, 20_000).level
            is RiskLevel.SEVERE
        )

    def test_a_timestamp_resolves_to_the_hour_it_falls_inside(self):
        start = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
        series = build_series(start, [5.0, 40.0, 5.0])
        point = (-90.0, 40.0)
        mapping = {grid_key(point): series}
        # 09:45 uses the 09:00 bucket, because hourly precipitation is the
        # accumulation over the preceding hour.
        weather = sample_at_arrival(
            mapping, point, start + timedelta(hours=1, minutes=45)
        )
        assert weather.sample.wind_mph == pytest.approx(40.0)

    def test_non_utc_arrival_times_are_converted_before_lookup(self):
        start = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
        series = build_series(start, [5.0, 5.0, 5.0, 42.0])
        point = (-90.0, 40.0)
        mapping = {grid_key(point): series}
        # 06:00 US Central (UTC-5) is 11:00 UTC: the gale hour.
        central = timezone(timedelta(hours=-5))
        arrival = datetime(2026, 6, 1, 6, 0, tzinfo=central)
        weather = sample_at_arrival(mapping, point, arrival)
        assert weather.sample.wind_mph == pytest.approx(42.0)

    def test_arrival_outside_the_series_is_missing_not_calm(self):
        start = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
        series = build_series(start, [5.0, 5.0])
        point = (-90.0, 40.0)
        mapping = {grid_key(point): series}
        weather = sample_at_arrival(mapping, point, start + timedelta(days=9))
        assert weather.covered is False
        assert weather.sample.wind_mph is None
        assert calculate_checkpoint_risk(weather.sample, 20_000).level is None

    def test_unknown_coordinate_is_missing_not_calm(self):
        weather = sample_at_arrival({}, (-90.0, 40.0), datetime.now(timezone.utc))
        assert weather.covered is False
        assert weather.sample.is_complete is False


class TestCorridorGrid:
    def test_grid_is_bounded_by_the_sample_budget(self):
        route = [(-90.0 + index * 0.05, 40.0) for index in range(400)]
        grid = build_corridor_grid(route, max_samples=180)
        assert 0 < len(grid) <= 180

    def test_grid_points_stay_near_the_route(self):
        route = [(-90.0 + index * 0.05, 40.0) for index in range(200)]
        grid = build_corridor_grid(route, max_samples=120)
        for longitude, latitude in grid:
            nearest = min(haversine_miles((longitude, latitude), point) for point in route)
            assert nearest < 40.0

    def test_grid_is_evenly_spaced_not_crowded_at_dense_vertices(self):
        """Dense geometry in one place must not create a hot spot of samples."""
        dense = [(-90.0 + index * 0.0005, 40.0) for index in range(300)]
        sparse = [(-89.85 + index * 0.05, 40.0) for index in range(1, 60)]
        grid = build_corridor_grid(dense + sparse, max_samples=90)

        spine = [point for point in grid if abs(point[1] - 40.0) < 1e-6]
        longitudes = sorted(longitude for longitude, _ in spine)
        gaps = [b - a for a, b in zip(longitudes, longitudes[1:])]
        assert gaps
        # No gap is wildly smaller than the median: spacing is roughly uniform.
        median = sorted(gaps)[len(gaps) // 2]
        assert min(gaps) > median * 0.3

    def test_degenerate_geometry_is_handled(self):
        assert build_corridor_grid([(-90.0, 40.0)]) == [(-90.0, 40.0)]
        assert build_corridor_grid([]) == []


class TestCorridorHours:
    def test_axis_covers_zero_to_forty_eight_hours_inclusive(self):
        reference = datetime(2026, 6, 1, 8, 30, tzinfo=timezone.utc)
        axis = corridor_hours(reference, 48)
        assert len(axis) == 49
        assert axis[0] == datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
        assert axis[-1] == axis[0] + timedelta(hours=48)
        assert all(
            later - earlier == timedelta(hours=1)
            for earlier, later in zip(axis, axis[1:])
        )
