"""Deterministic weather + load risk engine.

Pure functions only: no Django, no I/O, no clock access. Every function here is
directly unit-testable and is the authoritative implementation of the
assessment's risk rules.

Threshold interpretation
------------------------
The assessment states thresholds as inclusive-looking ranges that share their
endpoints (e.g. rain "0.10-0.25" Moderate and "0.25-0.50" High). Two documented
rules resolve this:

1. **Shared endpoints resolve to the higher adjacent category.** A rain rate of
   exactly 0.25 in/hr is High, not Moderate.
2. **Explicit "No Travel" boundaries are preserved exactly as written.** Wind is
   ``>= 55`` mph, rain is ``> 1.00`` in/hr and snow is ``> 3.0`` in/hr. Because
   the rain/snow No Travel boundary is strict, rain of exactly 1.00 in/hr is
   Severe and snow of exactly 3.0 in/hr is Severe.

Bands are therefore continuous half-open intervals, which also gives
unambiguous answers for decimal readings (34.5 mph is Moderate, because the
Moderate band is [25, 35)).

Measurements are never rounded before classification.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Optional, Sequence

from .levels import RiskLevel

# --- Thresholds -------------------------------------------------------------
# (lower_bound, level) pairs, evaluated from the most severe band downwards.

WIND_MPH_BANDS: tuple[tuple[float, RiskLevel], ...] = (
    (55.0, RiskLevel.NO_TRAVEL),
    (45.0, RiskLevel.SEVERE),
    (35.0, RiskLevel.HIGH),
    (25.0, RiskLevel.MODERATE),
)

RAIN_IN_HR_BANDS: tuple[tuple[float, RiskLevel], ...] = (
    (0.50, RiskLevel.SEVERE),
    (0.25, RiskLevel.HIGH),
    (0.10, RiskLevel.MODERATE),
)
RAIN_NO_TRAVEL_ABOVE = 1.00  # strictly greater than

SNOW_IN_HR_BANDS: tuple[tuple[float, RiskLevel], ...] = (
    (2.0, RiskLevel.SEVERE),
    (1.0, RiskLevel.HIGH),
    (0.5, RiskLevel.MODERATE),
)
SNOW_NO_TRAVEL_ABOVE = 3.0  # strictly greater than

# Unit conversion makes exact threshold values land a hair off: 6.35 mm/hr is
# exactly 0.25 in/hr, but 6.35 / 25.4 evaluates to 0.24999999999999997 in IEEE
# 754 double precision. Without a tolerance that reading would be classified
# Moderate instead of High. The tolerance is ~1e-9, many orders of magnitude
# below forecast precision, so it only ever absorbs floating-point noise - it
# never moves a genuine measurement across a band.
BOUNDARY_EPSILON = 1e-9

# --- Load rules -------------------------------------------------------------
WIND_NO_TRAVEL_ANY_LOAD_MPH = 55.0
WIND_HEAVY_NO_TRAVEL_MIN_MPH = 45.0
WIND_HEAVY_NO_TRAVEL_MAX_MPH = 55.0  # exclusive
HEAVY_NO_TRAVEL_LOAD_LB = 30_000.0  # strictly greater than

WIND_SEVERE_LOAD_MIN_MPH = 35.0
WIND_SEVERE_LOAD_MAX_MPH = 45.0  # exclusive
SEVERE_LOAD_LB = 40_000.0  # strictly greater than


@dataclass(frozen=True)
class WeatherSample:
    """Normalized weather reading at one point in space and time.

    Units are already converted to US customary by the weather layer: wind in
    mph, rain and snow in inches per hour, temperature in Fahrenheit. ``None``
    means the provider returned no value - it is never treated as calm.
    """

    wind_mph: Optional[float] = None
    rain_in_hr: Optional[float] = None
    snow_in_hr: Optional[float] = None
    temperature_f: Optional[float] = None
    wind_direction_deg: Optional[float] = None
    weather_code: Optional[int] = None

    @property
    def is_complete(self) -> bool:
        """True when every risk-bearing measurement is present.

        Temperature, wind direction and the WMO code are informational only and
        do not participate in classification, so they do not affect coverage.
        """
        return (
            self.wind_mph is not None
            and self.rain_in_hr is not None
            and self.snow_in_hr is not None
        )


@dataclass(frozen=True)
class RiskAssessment:
    """Outcome of classifying a single checkpoint."""

    level: Optional[RiskLevel]
    explanation: str
    complete: bool
    contributors: tuple[str, ...] = ()

    @property
    def is_known(self) -> bool:
        return self.level is not None


def _band_lookup(value: float, bands: Sequence[tuple[float, RiskLevel]]) -> RiskLevel:
    for lower_bound, level in bands:
        if value >= lower_bound - BOUNDARY_EPSILON:
            return level
    return RiskLevel.LOW


def classify_wind_risk(wind_mph: Optional[float]) -> Optional[RiskLevel]:
    """Classify wind speed in mph. Returns None when the reading is missing."""
    if wind_mph is None:
        return None
    return _band_lookup(float(wind_mph), WIND_MPH_BANDS)


def classify_rain_risk(rain_in_hr: Optional[float]) -> Optional[RiskLevel]:
    """Classify rainfall rate in inches/hour. None when missing."""
    if rain_in_hr is None:
        return None
    value = float(rain_in_hr)
    if value > RAIN_NO_TRAVEL_ABOVE + BOUNDARY_EPSILON:
        return RiskLevel.NO_TRAVEL
    return _band_lookup(value, RAIN_IN_HR_BANDS)


def classify_snow_risk(snow_in_hr: Optional[float]) -> Optional[RiskLevel]:
    """Classify snowfall rate in inches/hour. None when missing."""
    if snow_in_hr is None:
        return None
    value = float(snow_in_hr)
    if value > SNOW_NO_TRAVEL_ABOVE + BOUNDARY_EPSILON:
        return RiskLevel.NO_TRAVEL
    return _band_lookup(value, SNOW_IN_HR_BANDS)


def apply_load_rules(wind_mph: Optional[float], load_lb: float) -> Optional[RiskLevel]:
    """Load-sensitive wind escalations from the assessment.

    * wind >= 55 mph -> No Travel for any load
    * 45 <= wind < 55 and load > 30,000 lb -> No Travel
    * 35 <= wind < 45 and load > 40,000 lb -> Severe

    Returns the escalated floor, or ``None`` when no load rule applies (or wind
    is unknown). This is a *floor*, never a cap: the caller takes the maximum of
    this and the independent weather classifications.
    """
    if wind_mph is None:
        return None
    wind = float(wind_mph)
    load = float(load_lb)

    if wind >= WIND_NO_TRAVEL_ANY_LOAD_MPH:
        return RiskLevel.NO_TRAVEL
    if (
        WIND_HEAVY_NO_TRAVEL_MIN_MPH <= wind < WIND_HEAVY_NO_TRAVEL_MAX_MPH
        and load > HEAVY_NO_TRAVEL_LOAD_LB
    ):
        return RiskLevel.NO_TRAVEL
    if (
        WIND_SEVERE_LOAD_MIN_MPH <= wind < WIND_SEVERE_LOAD_MAX_MPH
        and load > SEVERE_LOAD_LB
    ):
        return RiskLevel.SEVERE
    return None


def _format_measure(value: float, unit: str) -> str:
    """Round a measurement *for display only*.

    Classification always uses the unrounded value; this affects the sentence
    shown to the driver, where "39 mph" reads better than "38.9821 mph".
    """
    digits = 1 if unit == "mph" else 2
    text = f"{value:.{digits}f}".rstrip("0").rstrip(".")
    return f"{text or '0'} {unit}"


def calculate_checkpoint_risk(sample: WeatherSample, load_lb: float) -> RiskAssessment:
    """Combine wind, rain, snow and load rules into one classification.

    Each dimension is evaluated independently and the highest applicable risk
    wins. A missing risk-bearing measurement never resolves to Low: if nothing
    at all is known the assessment level is ``None`` and the checkpoint is
    reported as uncovered.
    """
    graded: list[tuple[RiskLevel, str]] = []

    wind_risk = classify_wind_risk(sample.wind_mph)
    if wind_risk is not None:
        graded.append(
            (
                wind_risk,
                f"wind speed is {_format_measure(float(sample.wind_mph), 'mph')}",
            )
        )

    rain_risk = classify_rain_risk(sample.rain_in_hr)
    if rain_risk is not None:
        graded.append(
            (
                rain_risk,
                f"rainfall is {_format_measure(float(sample.rain_in_hr), 'in/hr')}",
            )
        )

    snow_risk = classify_snow_risk(sample.snow_in_hr)
    if snow_risk is not None:
        graded.append(
            (
                snow_risk,
                f"snowfall is {_format_measure(float(sample.snow_in_hr), 'in/hr')}",
            )
        )

    load_risk = apply_load_rules(sample.wind_mph, load_lb)
    if load_risk is not None:
        graded.append(
            (
                load_risk,
                (
                    f"wind speed is {_format_measure(float(sample.wind_mph), 'mph')} "
                    f"and the load is {load_lb:,.0f} lb"
                ),
            )
        )

    complete = sample.is_complete

    if not graded:
        return RiskAssessment(
            level=None,
            explanation=(
                "Risk unknown because no wind, rain or snowfall forecast was "
                "available for this checkpoint."
            ),
            complete=False,
        )

    final = max(level for level, _ in graded)
    reasons = tuple(reason for level, reason in graded if level == final)

    explanation = f"{final.label} risk because " + _join(reasons) + "."
    if not complete:
        missing = _missing_fields(sample)
        explanation += (
            f" Forecast coverage is incomplete ({_join(missing)} unavailable), "
            "so the true risk may be higher."
        )

    return RiskAssessment(
        level=final,
        explanation=explanation,
        complete=complete,
        contributors=reasons,
    )


def _missing_fields(sample: WeatherSample) -> tuple[str, ...]:
    missing = []
    if sample.wind_mph is None:
        missing.append("wind")
    if sample.rain_in_hr is None:
        missing.append("rainfall")
    if sample.snow_in_hr is None:
        missing.append("snowfall")
    return tuple(missing)


def _join(parts: Iterable[str]) -> str:
    items = list(parts)
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    return ", ".join(items[:-1]) + " and " + items[-1]
