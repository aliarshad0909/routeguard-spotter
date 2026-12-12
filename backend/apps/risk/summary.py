"""Route-level risk aggregation.

Segment attribution method (one consistent, documented rule)
------------------------------------------------------------
A route's risk is assessed at discrete checkpoints, but miles are continuous.
RouteGuard assigns each checkpoint-to-checkpoint **segment** the *higher* risk
of its two bounding checkpoints. This is the conservative choice: a stretch of
road between a Low and a Severe checkpoint is counted as Severe miles.

Segment lengths come from the real cumulative distances along the route
geometry, so the final partial segment is counted at its true length and the
segment lengths always sum to the route's total distance. Checkpoint counts are
never multiplied by the requested interval.

A segment whose bounding checkpoints are both uncovered contributes to
``unknown_miles`` instead of any risk bucket, so an incomplete forecast can
never be presented as Low risk.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

from .levels import RiskLevel


@dataclass(frozen=True)
class CheckpointRisk:
    """Minimal view of a scored checkpoint needed for aggregation."""

    distance_miles: float
    level: Optional[RiskLevel]
    covered: bool


@dataclass(frozen=True)
class RouteRiskSummary:
    """Aggregated risk for one route option."""

    total_miles: float
    miles_by_level: dict[RiskLevel, float]
    unknown_miles: float
    average_risk: Optional[float]
    max_risk: Optional[RiskLevel]
    weather_coverage: float
    travel_allowed: bool
    has_complete_weather: bool

    @property
    def severe_miles(self) -> float:
        return self.miles_by_level.get(RiskLevel.SEVERE, 0.0)

    @property
    def high_miles(self) -> float:
        return self.miles_by_level.get(RiskLevel.HIGH, 0.0)

    @property
    def no_travel_miles(self) -> float:
        return self.miles_by_level.get(RiskLevel.NO_TRAVEL, 0.0)

    @property
    def moderate_miles(self) -> float:
        return self.miles_by_level.get(RiskLevel.MODERATE, 0.0)

    @property
    def low_miles(self) -> float:
        return self.miles_by_level.get(RiskLevel.LOW, 0.0)


def segment_risk(
    earlier: Optional[RiskLevel], later: Optional[RiskLevel]
) -> Optional[RiskLevel]:
    """Higher of two adjacent checkpoint risks; ``None`` only if both unknown."""
    known = [level for level in (earlier, later) if level is not None]
    if not known:
        return None
    return max(known)


def calculate_route_risk(
    checkpoints: Sequence[CheckpointRisk],
    total_miles: float,
    segment_miles: Sequence[float],
) -> RouteRiskSummary:
    """Aggregate scored checkpoints into a route summary.

    ``segment_miles`` must have ``len(checkpoints) - 1`` entries and sum to
    ``total_miles``; :func:`apps.routing.checkpoints.segment_lengths` guarantees
    both.
    """
    miles_by_level: dict[RiskLevel, float] = {level: 0.0 for level in RiskLevel}
    unknown_miles = 0.0
    weighted_sum = 0.0
    weighted_miles = 0.0
    observed: list[RiskLevel] = []

    for index, miles in enumerate(segment_miles):
        if index + 1 >= len(checkpoints):
            break
        level = segment_risk(checkpoints[index].level, checkpoints[index + 1].level)
        if level is None:
            unknown_miles += miles
            continue
        miles_by_level[level] += miles
        weighted_sum += float(level) * miles
        weighted_miles += miles
        observed.append(level)

    covered_count = sum(1 for checkpoint in checkpoints if checkpoint.covered)
    coverage = covered_count / len(checkpoints) if checkpoints else 0.0

    average_risk = weighted_sum / weighted_miles if weighted_miles > 0 else None
    max_risk = max(observed) if observed else None

    return RouteRiskSummary(
        total_miles=total_miles,
        miles_by_level=miles_by_level,
        unknown_miles=unknown_miles,
        average_risk=average_risk,
        max_risk=max_risk,
        weather_coverage=coverage,
        travel_allowed=miles_by_level[RiskLevel.NO_TRAVEL] <= 0.0,
        has_complete_weather=coverage >= 0.999 and unknown_miles <= 1e-6,
    )
