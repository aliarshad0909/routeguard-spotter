"""Risk level vocabulary shared across the risk engine and the API layer."""
from __future__ import annotations

from enum import IntEnum


class RiskLevel(IntEnum):
    """Ordered weather-risk classification.

    Ordering matters: combined risk for a checkpoint is the *maximum* of the
    independently evaluated wind, rain, snow and load-adjusted risks, so the
    integer ordering must match increasing severity.
    """

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return _LABELS[self]

    @property
    def slug(self) -> str:
        return _SLUGS[self]

    @classmethod
    def from_slug(cls, slug: str) -> "RiskLevel":
        try:
            return _BY_SLUG[slug]
        except KeyError as exc:  # pragma: no cover - defensive
            raise ValueError(f"Unknown risk slug: {slug!r}") from exc


_LABELS = {
    RiskLevel.LOW: "Low",
    RiskLevel.MODERATE: "Moderate",
    RiskLevel.HIGH: "High",
    RiskLevel.SEVERE: "Severe",
    RiskLevel.NO_TRAVEL: "No Travel",
}

_SLUGS = {
    RiskLevel.LOW: "low",
    RiskLevel.MODERATE: "moderate",
    RiskLevel.HIGH: "high",
    RiskLevel.SEVERE: "severe",
    RiskLevel.NO_TRAVEL: "no_travel",
}

_BY_SLUG = {slug: level for level, slug in _SLUGS.items()}
