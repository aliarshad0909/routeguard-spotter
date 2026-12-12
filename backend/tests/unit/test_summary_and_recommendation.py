"""Route risk aggregation and the recommendation ranking."""
from __future__ import annotations

import pytest

from apps.risk.levels import RiskLevel
from apps.risk.recommendation import RouteCandidate, recommend_route, sort_key
from apps.risk.summary import (
    CheckpointRisk,
    RouteRiskSummary,
    calculate_route_risk,
    segment_risk,
)

L = RiskLevel


def checkpoints(levels, *, spacing=25.0, covered=None):
    covered = covered if covered is not None else [level is not None for level in levels]
    return [
        CheckpointRisk(
            distance_miles=index * spacing, level=level, covered=is_covered
        )
        for index, (level, is_covered) in enumerate(zip(levels, covered))
    ]


def even_segments(count, length):
    return [length] * count


def summarise(levels, *, segment_miles=None, covered=None, total=None):
    points = checkpoints(levels, covered=covered)
    segments = segment_miles or even_segments(len(levels) - 1, 25.0)
    return calculate_route_risk(points, total or sum(segments), segments)


class TestSegmentRisk:
    def test_higher_of_two_adjacent_checkpoints_wins(self):
        assert segment_risk(L.LOW, L.SEVERE) is L.SEVERE
        assert segment_risk(L.HIGH, L.MODERATE) is L.HIGH

    def test_one_known_endpoint_is_enough(self):
        assert segment_risk(None, L.MODERATE) is L.MODERATE
        assert segment_risk(L.HIGH, None) is L.HIGH

    def test_two_unknown_endpoints_stay_unknown(self):
        assert segment_risk(None, None) is None


class TestRouteSummary:
    def test_miles_are_attributed_to_the_higher_adjacent_risk(self):
        summary = summarise([L.LOW, L.SEVERE, L.LOW])
        assert summary.severe_miles == pytest.approx(50.0)
        assert summary.low_miles == pytest.approx(0.0)

    def test_bucket_miles_always_sum_to_total_distance(self):
        segments = [25.0, 25.0, 25.0, 5.7]
        summary = summarise(
            [L.LOW, L.MODERATE, L.HIGH, L.SEVERE, L.LOW],
            segment_miles=segments,
            total=80.7,
        )
        bucketed = sum(summary.miles_by_level.values()) + summary.unknown_miles
        assert bucketed == pytest.approx(80.7)

    def test_unknown_segments_are_not_counted_as_low(self):
        summary = summarise([None, None, L.LOW])
        assert summary.unknown_miles == pytest.approx(25.0)
        assert summary.low_miles == pytest.approx(25.0)
        assert summary.has_complete_weather is False

    def test_weather_coverage_is_the_fraction_of_covered_checkpoints(self):
        summary = summarise(
            [L.LOW, L.LOW, None, L.LOW], covered=[True, True, False, True]
        )
        assert summary.weather_coverage == pytest.approx(0.75)
        assert summary.has_complete_weather is False

    def test_full_coverage_is_reported_as_complete(self):
        summary = summarise([L.LOW, L.LOW, L.LOW])
        assert summary.weather_coverage == pytest.approx(1.0)
        assert summary.has_complete_weather is True

    def test_average_risk_is_distance_weighted_not_checkpoint_weighted(self):
        # 10 miles of Severe (3) then 90 miles of Low (0).
        summary = summarise(
            [L.SEVERE, L.LOW, L.LOW], segment_miles=[10.0, 90.0], total=100.0
        )
        # Segment 1 = max(SEVERE, LOW) = SEVERE over 10 mi; segment 2 = LOW.
        assert summary.average_risk == pytest.approx((3 * 10 + 0 * 90) / 100)
        # A checkpoint-count average would have given 1.0.
        assert summary.average_risk < 1.0

    def test_max_risk_and_travel_allowed(self):
        summary = summarise([L.LOW, L.HIGH, L.LOW])
        assert summary.max_risk is L.HIGH
        assert summary.travel_allowed is True

    def test_no_travel_miles_block_travel(self):
        summary = summarise([L.LOW, L.NO_TRAVEL])
        assert summary.no_travel_miles == pytest.approx(25.0)
        assert summary.travel_allowed is False

    def test_fully_uncovered_route_has_no_average_or_max(self):
        summary = summarise([None, None, None], covered=[False, False, False])
        assert summary.average_risk is None
        assert summary.max_risk is None
        assert summary.weather_coverage == pytest.approx(0.0)


def candidate(
    route_id,
    *,
    severe=0.0,
    high=0.0,
    average=0.0,
    duration=3600.0,
    no_travel=0.0,
    coverage=1.0,
    label=None,
):
    miles = {level: 0.0 for level in RiskLevel}
    miles[RiskLevel.SEVERE] = severe
    miles[RiskLevel.HIGH] = high
    miles[RiskLevel.NO_TRAVEL] = no_travel
    summary = RouteRiskSummary(
        total_miles=200.0,
        miles_by_level=miles,
        unknown_miles=0.0,
        average_risk=average,
        max_risk=RiskLevel.SEVERE if severe else RiskLevel.LOW,
        weather_coverage=coverage,
        travel_allowed=no_travel <= 0.0,
        has_complete_weather=coverage >= 0.999,
    )
    return RouteCandidate(
        route_id=route_id,
        label=label or f"Route {route_id}",
        summary=summary,
        duration_seconds=duration,
        distance_miles=200.0,
    )


class TestRecommendationPriority:
    def test_fewest_severe_miles_wins_even_when_much_slower(self):
        fast = candidate("fast", severe=40.0, duration=3 * 3600)
        safe = candidate("safe", severe=0.0, duration=9 * 3600)
        result = recommend_route([fast, safe])
        assert result.recommended_id == "safe"

    def test_high_miles_break_a_severe_tie(self):
        a = candidate("a", severe=10.0, high=80.0, duration=3 * 3600)
        b = candidate("b", severe=10.0, high=20.0, duration=6 * 3600)
        assert recommend_route([a, b]).recommended_id == "b"

    def test_average_risk_breaks_a_severe_and_high_tie(self):
        a = candidate("a", severe=5.0, high=5.0, average=1.8, duration=3 * 3600)
        b = candidate("b", severe=5.0, high=5.0, average=0.4, duration=5 * 3600)
        assert recommend_route([a, b]).recommended_id == "b"

    def test_travel_time_is_the_final_tiebreak(self):
        a = candidate("a", severe=0.0, high=0.0, average=0.2, duration=5 * 3600)
        b = candidate("b", severe=0.0, high=0.0, average=0.2, duration=3 * 3600)
        assert recommend_route([a, b]).recommended_id == "b"

    def test_ranking_is_deterministic_for_identical_routes(self):
        a = candidate("alpha")
        b = candidate("beta")
        first = recommend_route([a, b])
        second = recommend_route([b, a])
        assert first.ranking == second.ranking
        assert first.recommended_id == second.recommended_id

    def test_ordering_is_lexicographic_not_a_weighted_score(self):
        """A huge time saving must never buy off a single severe mile."""
        risky = candidate("risky", severe=1.0, duration=1 * 3600)
        slow = candidate("slow", severe=0.0, duration=20 * 3600)
        assert sort_key(slow) < sort_key(risky)
        assert recommend_route([risky, slow]).recommended_id == "slow"


class TestNoTravelHandling:
    def test_no_travel_routes_are_excluded_from_recommendation(self):
        blocked = candidate("blocked", no_travel=30.0, duration=2 * 3600)
        open_route = candidate("open", severe=20.0, duration=8 * 3600)
        result = recommend_route([blocked, open_route])
        assert result.recommended_id == "open"
        assert result.all_routes_prohibited is False
        assert any("No Travel" in warning for warning in result.warnings)

    def test_blocked_routes_still_appear_in_the_ranking(self):
        blocked = candidate("blocked", no_travel=30.0)
        open_route = candidate("open")
        result = recommend_route([blocked, open_route])
        assert set(result.ranking) == {"blocked", "open"}
        assert result.ranking[0] == "open"

    def test_all_routes_prohibited_recommends_nothing(self):
        result = recommend_route(
            [candidate("a", no_travel=10.0), candidate("b", no_travel=50.0)]
        )
        assert result.recommended_id is None
        assert result.all_routes_prohibited is True
        assert "delay" in result.explanation.lower()

    def test_no_candidates_is_handled(self):
        result = recommend_route([])
        assert result.recommended_id is None
        assert result.all_routes_prohibited is False


class TestExplanations:
    def test_explanation_quotes_real_avoided_miles_and_time_cost(self):
        winner = candidate("safe", severe=0.0, duration=8 * 3600 + 480)
        loser = candidate("fast", severe=12.0, duration=8 * 3600)
        result = recommend_route([winner, loser])
        assert result.recommended_id == "safe"
        assert "12 miles of severe weather" in result.explanation
        assert "8 minutes longer" in result.explanation

    def test_explanation_is_not_a_hardcoded_string(self):
        first = recommend_route(
            [
                candidate("safe", severe=0.0, duration=3600),
                candidate("fast", severe=35.0, duration=1800),
            ]
        ).explanation
        second = recommend_route(
            [
                candidate("safe", severe=0.0, duration=3600),
                candidate("fast", severe=7.0, duration=1800),
            ]
        ).explanation
        assert first != second
        assert "35 miles" in first
        assert "7 miles" in second

    def test_incomplete_weather_is_never_described_as_safe(self):
        winner = candidate("partial", severe=0.0, coverage=0.6)
        result = recommend_route([winner])
        assert "not confirmed clear" in result.explanation
        assert "safe" not in result.explanation.lower()

    def test_single_route_explanation(self):
        result = recommend_route([candidate("only")])
        assert result.recommended_id == "only"
        assert "only route available" in result.explanation
