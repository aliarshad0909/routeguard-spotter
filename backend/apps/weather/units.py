"""Unit conversions for Open-Meteo forecast data.

Source units, verified against a live response from
``https://api.open-meteo.com/v1/forecast`` (``hourly_units`` block):

=================  ==========  ===============================================
Field              Source      Meaning
=================  ==========  ===============================================
wind_speed_10m     km/h        Instantaneous wind speed at the stamped hour
wind_direction_10m degrees      Direction the wind blows *from*
rain               mm          Accumulation during the **preceding hour**
snowfall           cm          Accumulation during the **preceding hour**
temperature_2m     degC        Instantaneous temperature at the stamped hour
=================  ==========  ===============================================

Because the hourly series is a one-hour accumulation, ``mm`` and ``cm`` values
convert directly to inches **per hour** with no time scaling. This is the
assumption the risk thresholds depend on, so it is asserted in the unit tests.

RouteGuard deliberately converts in its own code rather than asking the API for
imperial units: the conversion is then covered by tests and cannot change
silently underneath the risk thresholds.
"""
from __future__ import annotations

from typing import Optional

KM_PER_HOUR_TO_MPH = 0.621371192
MM_TO_INCHES = 1.0 / 25.4
CM_TO_INCHES = 1.0 / 2.54


def kmh_to_mph(value: Optional[float]) -> Optional[float]:
    """Convert km/h to mph. ``None`` passes through as ``None``."""
    if value is None:
        return None
    return float(value) * KM_PER_HOUR_TO_MPH


def mm_to_inches(value: Optional[float]) -> Optional[float]:
    """Convert millimetres to inches (per hour, given hourly accumulation)."""
    if value is None:
        return None
    return float(value) * MM_TO_INCHES


def cm_to_inches(value: Optional[float]) -> Optional[float]:
    """Convert centimetres to inches (per hour, given hourly accumulation)."""
    if value is None:
        return None
    return float(value) * CM_TO_INCHES


def celsius_to_fahrenheit(value: Optional[float]) -> Optional[float]:
    if value is None:
        return None
    return float(value) * 9.0 / 5.0 + 32.0
