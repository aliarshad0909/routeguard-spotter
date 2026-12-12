"""Risk engine unit tests.

The first test class reproduces the wind/load table given in the assessment
brief verbatim. The rest cover decimal boundaries, rain and snow bands,
combined risk, and missing-data behaviour.
"""
from __future__ import annotations

import pytest

from apps.risk.engine import (
    WeatherSample,
    apply_load_rules,
    calculate_checkpoint_risk,
    classify_rain_risk,
    classify_snow_risk,
    classify_wind_risk,
)
from apps.risk.levels import RiskLevel

CALM = {"rain_in_hr": 0.0, "snow_in_hr": 0.0}


def risk_for(wind_mph: float, load_lb: float) -> RiskLevel:
    sample = WeatherSample(wind_mph=wind_mph, **CALM)
    assessment = calculate_checkpoint_risk(sample, load_lb)
    assert assessment.level is not None
    return assessment.level


class TestAssessmentWindLoadTable:
    """The exact cases required by the assessment brief."""

    @pytest.mark.parametrize(
        ("wind_mph", "load_lb", "expected"),
        [
            (24, 20_000, RiskLevel.LOW),
            (25, 20_000, RiskLevel.MODERATE),
            (34, 20_000, RiskLevel.MODERATE),
            (35, 20_000, RiskLevel.HIGH),
            (35, 40_000, RiskLevel.HIGH),
            (35, 40_001, RiskLevel.SEVERE),
            (44, 41_000, RiskLevel.SEVERE),
            (45, 30_000, RiskLevel.SEVERE),
            (45, 30_001, RiskLevel.NO_TRAVEL),
            (54, 30_000, RiskLevel.SEVERE),
            (55, 10_000, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_wind_and_load_combinations(self, wind_mph, load_lb, expected):
        assert risk_for(wind_mph, load_lb) is expected


class TestWindBands:
    @pytest.mark.parametrize(
        ("wind_mph", "expected"),
        [
            (0, RiskLevel.LOW),
            (24.99, RiskLevel.LOW),
            (25.0, RiskLevel.MODERATE),
            (34.9, RiskLevel.MODERATE),
            (34.999, RiskLevel.MODERATE),
            (35.0, RiskLevel.HIGH),
            (44.9, RiskLevel.HIGH),
            (45.0, RiskLevel.SEVERE),
            (54.999, RiskLevel.SEVERE),
            (55.0, RiskLevel.NO_TRAVEL),
            (120.0, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_decimal_boundaries_are_continuous(self, wind_mph, expected):
        assert classify_wind_risk(wind_mph) is expected

    def test_missing_wind_is_unknown_not_low(self):
        assert classify_wind_risk(None) is None


class TestRainBands:
    @pytest.mark.parametrize(
        ("rain_in_hr", "expected"),
        [
            (0.0, RiskLevel.LOW),
            (0.099, RiskLevel.LOW),
            (0.10, RiskLevel.MODERATE),
            (0.249, RiskLevel.MODERATE),
            # Shared endpoint resolves to the higher adjacent band.
            (0.25, RiskLevel.HIGH),
            (0.499, RiskLevel.HIGH),
            (0.50, RiskLevel.SEVERE),
            (0.999, RiskLevel.SEVERE),
            # No Travel is strictly ">1.00", so exactly 1.00 stays Severe.
            (1.00, RiskLevel.SEVERE),
            (1.001, RiskLevel.NO_TRAVEL),
            (3.0, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_rain_boundaries(self, rain_in_hr, expected):
        assert classify_rain_risk(rain_in_hr) is expected

    def test_missing_rain_is_unknown(self):
        assert classify_rain_risk(None) is None


class TestSnowBands:
    @pytest.mark.parametrize(
        ("snow_in_hr", "expected"),
        [
            (0.0, RiskLevel.LOW),
            (0.49, RiskLevel.LOW),
            (0.5, RiskLevel.MODERATE),
            (0.99, RiskLevel.MODERATE),
            (1.0, RiskLevel.HIGH),
            (1.99, RiskLevel.HIGH),
            (2.0, RiskLevel.SEVERE),
            # No Travel is strictly ">3.0", so exactly 3.0 stays Severe.
            (3.0, RiskLevel.SEVERE),
            (3.01, RiskLevel.NO_TRAVEL),
        ],
    )
    def test_snow_boundaries(self, snow_in_hr, expected):
        assert classify_snow_risk(snow_in_hr) is expected

    def test_missing_snow_is_unknown(self):
        assert classify_snow_risk(None) is None


class TestLoadRules:
    @pytest.mark.parametrize(
        ("wind_mph", "load_lb", "expected"),
        [
            (55, 0, RiskLevel.NO_TRAVEL),
            (60, 80_000, RiskLevel.NO_TRAVEL),
            (45, 30_001, RiskLevel.NO_TRAVEL),
            (54.9, 30_001, RiskLevel.NO_TRAVEL),
            (45, 30_000, None),
            (35, 40_001, RiskLevel.SEVERE),
            (44.9, 40_001, RiskLevel.SEVERE),
            (35, 40_000, None),
            (34.9, 80_000, None),
            (10, 80_000, None),
        ],
    )
    def test_load_escalations(self, wind_mph, load_lb, expected):
        assert apply_load_rules(wind_mph, load_lb) is expected

    def test_unknown_wind_cannot_trigger_a_load_rule(self):
        assert apply_load_rules(None, 79_000) is None

    def test_load_rule_never_lowers_weather_risk(self):
        """A heavy load at 50 mph with torrential rain stays No Travel."""
        sample = WeatherSample(wind_mph=50.0, rain_in_hr=1.4, snow_in_hr=0.0)
        assert calculate_checkpoint_risk(sample, 10_000).level is RiskLevel.NO_TRAVEL


class TestCombinedRisk:
    def test_highest_dimension_wins(self):
        sample = WeatherSample(wind_mph=10.0, rain_in_hr=0.0, snow_in_hr=2.5)
        assessment = calculate_checkpoint_risk(sample, 5_000)
        assert assessment.level is RiskLevel.SEVERE
        assert "snowfall" in assessment.explanation

    def test_rain_can_outrank_wind(self):
        sample = WeatherSample(wind_mph=26.0, rain_in_hr=0.60, snow_in_hr=0.0)
        assessment = calculate_checkpoint_risk(sample, 5_000)
        assert assessment.level is RiskLevel.SEVERE
        assert "rainfall" in assessment.explanation

    def test_all_calm_is_low(self):
        sample = WeatherSample(
            wind_mph=4.0, rain_in_hr=0.0, snow_in_hr=0.0, temperature_f=52.0
        )
        assessment = calculate_checkpoint_risk(sample, 44_000)
        assert assessment.level is RiskLevel.LOW
        assert assessment.complete is True

    def test_explanation_is_human_readable_and_cites_measurements(self):
        sample = WeatherSample(wind_mph=39.0, rain_in_hr=0.0, snow_in_hr=0.0)
        assessment = calculate_checkpoint_risk(sample, 45_000)
        assert assessment.level is RiskLevel.SEVERE
        assert "39 mph" in assessment.explanation
        assert "45,000 lb" in assessment.explanation
        assert assessment.explanation.startswith("Severe risk because")
        assert assessment.explanation.endswith(".")

    def test_ties_mention_every_contributing_dimension(self):
        sample = WeatherSample(wind_mph=26.0, rain_in_hr=0.15, snow_in_hr=0.6)
        assessment = calculate_checkpoint_risk(sample, 1_000)
        assert assessment.level is RiskLevel.MODERATE
        assert "wind" in assessment.explanation
        assert "rainfall" in assessment.explanation
        assert "snowfall" in assessment.explanation


class TestMissingData:
    def test_fully_missing_sample_is_unknown_not_low(self):
        assessment = calculate_checkpoint_risk(WeatherSample(), 20_000)
        assert assessment.level is None
        assert assessment.complete is False
        assert assessment.is_known is False
        assert "unknown" in assessment.explanation.lower()

    def test_partial_sample_classifies_what_is_known_and_flags_the_gap(self):
        sample = WeatherSample(wind_mph=38.0, rain_in_hr=None, snow_in_hr=None)
        assessment = calculate_checkpoint_risk(sample, 20_000)
        assert assessment.level is RiskLevel.HIGH
        assert assessment.complete is False
        assert "incomplete" in assessment.explanation.lower()

    def test_missing_wind_with_calm_rain_and_snow_is_not_silently_low(self):
        sample = WeatherSample(wind_mph=None, rain_in_hr=0.0, snow_in_hr=0.0)
        assessment = calculate_checkpoint_risk(sample, 20_000)
        assert assessment.level is RiskLevel.LOW
        # Still flagged as incomplete so the UI never calls the route "safe".
        assert assessment.complete is False
