"""Route recommendation.

The assessment's preference order is applied as a strict **lexicographic**
comparison, not a weighted score:

1. Fewest Severe miles
2. Fewest High miles
3. Lowest average risk
4. Shortest travel time

A weighted score would let a large travel-time advantage buy off severe-weather
exposure, which is exactly the trade the brief forbids.

Routes containing any No Travel miles are excluded from normal
recommendations. When *every* route is prohibited, nothing is recommended and
the caller is told to delay the trip.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

from .levels import RiskLevel
from .summary import RouteRiskSummary

# Average risk is compared to this resolution so that two routes which differ
# only by floating-point noise fall through to the travel-time tiebreak.
AVERAGE_RISK_RESOLUTION = 0.01
# Likewise, travel times within a minute of each other count as equal.
DURATION_RESOLUTION_SECONDS = 60.0


@dataclass(frozen=True)
class RouteCandidate:
    """A route reduced to the fields the ranking cares about."""

    route_id: str
    label: str
    summary: RouteRiskSummary
    duration_seconds: float
    distance_miles: float


@dataclass(frozen=True)
class Recommendation:
    """The outcome of ranking a set of routes."""

    recommended_id: Optional[str]
    ranking: list[str]
    explanation: str
    all_routes_prohibited: bool
    warnings: list[str]


def sort_key(candidate: RouteCandidate) -> tuple:
    """Lexicographic ranking key. Lower is better on every component."""
    summary = candidate.summary
    average = summary.average_risk if summary.average_risk is not None else float(
        RiskLevel.NO_TRAVEL
    )
    return (
        round(summary.severe_miles, 1),
        round(summary.high_miles, 1),
        round(average / AVERAGE_RISK_RESOLUTION),
        round(candidate.duration_seconds / DURATION_RESOLUTION_SECONDS),
        # Final deterministic tiebreak so ordering is stable across runs.
        candidate.route_id,
    )


def recommend_route(candidates: Sequence[RouteCandidate]) -> Recommendation:
    """Rank routes and explain the winner using their real numbers."""
    if not candidates:
        return Recommendation(
            recommended_id=None,
            ranking=[],
            explanation="No routes were available to compare.",
            all_routes_prohibited=False,
            warnings=[],
        )

    allowed = [c for c in candidates if c.summary.travel_allowed]
    prohibited = [c for c in candidates if not c.summary.travel_allowed]
    warnings: list[str] = []

    for candidate in prohibited:
        warnings.append(
            f"{candidate.label} crosses "
            f"{candidate.summary.no_travel_miles:.0f} miles of No Travel "
            "conditions and is excluded from the recommendation."
        )

    if not allowed:
        return Recommendation(
            recommended_id=None,
            ranking=[c.route_id for c in sorted(candidates, key=sort_key)],
            explanation=(
                "Every available route crosses No Travel conditions at the "
                "planned departure time. Delay the trip or reconsider the "
                "journey - no route can be recommended."
            ),
            all_routes_prohibited=True,
            warnings=warnings,
        )

    ranked = sorted(allowed, key=sort_key)
    winner = ranked[0]
    runners_up = ranked[1:] + sorted(prohibited, key=sort_key)

    return Recommendation(
        recommended_id=winner.route_id,
        ranking=[c.route_id for c in ranked] + [c.route_id for c in sorted(prohibited, key=sort_key)],
        explanation=build_explanation(winner, runners_up),
        all_routes_prohibited=False,
        warnings=warnings,
    )


def build_explanation(
    winner: RouteCandidate, others: Sequence[RouteCandidate]
) -> str:
    """Compose the recommendation rationale from the actual computed numbers.

    Nothing here is hardcoded: every figure is a difference between the winning
    route and the best alternative it beat.
    """
    summary = winner.summary

    if not others:
        base = f"{winner.label} is the only route available"
        return _with_caveats(base + ".", summary)

    rival = min(others, key=sort_key)
    rival_summary = rival.summary
    reasons: list[str] = []

    severe_saved = rival_summary.severe_miles - summary.severe_miles
    high_saved = rival_summary.high_miles - summary.high_miles

    if severe_saved > 0.5:
        reasons.append(f"avoids {severe_saved:.0f} miles of severe weather")
    if high_saved > 0.5:
        reasons.append(f"avoids {high_saved:.0f} miles of high-risk weather")

    if not reasons and summary.average_risk is not None:
        rival_average = rival_summary.average_risk
        if (
            rival_average is not None
            and rival_average - summary.average_risk > AVERAGE_RISK_RESOLUTION
        ):
            reasons.append("has the lowest average weather risk of the options")

    time_delta = winner.duration_seconds - rival.duration_seconds
    if not reasons:
        if time_delta < -DURATION_RESOLUTION_SECONDS:
            reasons.append(
                f"is {_format_duration(abs(time_delta))} faster with no additional "
                "severe or high-risk weather"
            )
        else:
            reasons.append(
                "carries the same weather risk as the alternatives and is no slower"
            )

    clause = _join(reasons)
    if time_delta > DURATION_RESOLUTION_SECONDS and severe_saved + high_saved > 0.5:
        clause += f" despite taking {_format_duration(time_delta)} longer"
    elif time_delta < -DURATION_RESOLUTION_SECONDS and (
        severe_saved > 0.5 or high_saved > 0.5
    ):
        clause += f" and arrives {_format_duration(abs(time_delta))} sooner"

    return _with_caveats(f"Recommended because this route {clause}.", summary)


def _with_caveats(text: str, summary: RouteRiskSummary) -> str:
    if summary.unknown_miles > 0.5 or summary.weather_coverage < 0.999:
        coverage = summary.weather_coverage * 100
        text += (
            f" Weather coverage is incomplete ({coverage:.0f}% of checkpoints "
            "have a forecast), so this route is not confirmed clear."
        )
    elif summary.max_risk is not None and summary.max_risk >= RiskLevel.HIGH:
        text += (
            f" It still crosses {summary.high_miles + summary.severe_miles:.0f} "
            "miles rated High or worse - drive with caution."
        )
    return text


def _format_duration(seconds: float) -> str:
    minutes = int(round(seconds / 60))
    if minutes < 60:
        return f"{minutes} minute{'s' if minutes != 1 else ''}"
    hours, remainder = divmod(minutes, 60)
    if remainder == 0:
        return f"{hours} hour{'s' if hours != 1 else ''}"
    return f"{hours}h {remainder}m"


def _join(parts: Sequence[str]) -> str:
    items = list(parts)
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    return ", ".join(items[:-1]) + " and " + items[-1]
