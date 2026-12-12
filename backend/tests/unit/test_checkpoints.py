"""Checkpoint sampling, spacing, ETAs and partial final segments."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from apps.routing.checkpoints import (
    effective_interval,
    generate_checkpoints,
    segment_lengths,
    checkpoint_at_time,
)
from apps.routing.domain import ProviderRoute, RouteLeg, elapsed_seconds_at_distance
from common.geo import cumulative_distances, haversine_miles

DEPARTURE = datetime(2026, 6, 1, 13, 0, tzinfo=timezone.utc)


def straight_route(
    distance_miles: float, duration_seconds: float, *, vertices: int = 200
) -> ProviderRoute:
    """A due-east route whose geometry really is ``distance_miles`` long.

    Built by stepping along a parallel of latitude, then scaling so the
    haversine length matches exactly - geometry is never faked by the code
    under test, so the test fixture must be geometrically honest too.
    """
    start_lon, lat = -90.0, 40.0
    span_deg = 1.0
    probe = [
        (start_lon + span_deg * index / (vertices - 1), lat) for index in range(vertices)
    ]
    actual = cumulative_distances(probe)[-1]
    scale = distance_miles / actual
    coordinates = [
        (start_lon + span_deg * scale * index / (vertices - 1), lat)
        for index in range(vertices)
    ]
    return ProviderRoute(
        coordinates=coordinates,
        distance_miles=distance_miles,
        duration_seconds=duration_seconds,
    )


class TestEffectiveInterval:
    def test_requested_interval_is_used_for_normal_trips(self):
        interval, widened = effective_interval(180.0, 25, 160)
        assert interval == 25.0
        assert widened is False

    def test_ten_mile_interval_survives_a_long_trip(self):
        interval, widened = effective_interval(1_200.0, 10, 160)
        assert interval == 10.0
        assert widened is False

    def test_interval_widens_only_past_the_checkpoint_budget(self):
        interval, widened = effective_interval(3_000.0, 10, 160)
        assert widened is True
        assert interval > 10.0
        assert 3_000.0 / interval <= 160


class TestCheckpointGeneration:
    @pytest.mark.parametrize("interval", [10, 25, 50])
    def test_all_three_intervals_space_checkpoints_correctly(self, interval):
        route = straight_route(200.0, 4 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, interval)
        distances = [c.distance_miles for c in plan.checkpoints]

        assert distances[0] == pytest.approx(0.0)
        assert distances[-1] == pytest.approx(200.0, abs=1e-6)
        gaps = [b - a for a, b in zip(distances, distances[1:])]
        # Every gap except possibly the last is exactly the interval.
        for gap in gaps[:-1]:
            assert gap == pytest.approx(interval, abs=1e-6)
        assert 0 < gaps[-1] <= interval + 1e-6

    def test_origin_and_destination_are_always_included(self):
        route = straight_route(123.4, 2 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, 25)
        assert plan.checkpoints[0].is_origin is True
        assert plan.checkpoints[-1].is_destination is True
        assert sum(1 for c in plan.checkpoints if c.is_origin) == 1
        assert sum(1 for c in plan.checkpoints if c.is_destination) == 1

    def test_partial_final_segment_keeps_its_true_length(self):
        # 180.7 miles at 25-mile spacing: markers to 175, then a 5.7-mile tail.
        route = straight_route(180.7, 3.5 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, 25)
        distances = [c.distance_miles for c in plan.checkpoints]
        assert distances[-2] == pytest.approx(175.0)
        assert distances[-1] == pytest.approx(180.7)
        assert distances[-1] - distances[-2] == pytest.approx(5.7, abs=1e-6)

    def test_a_marker_landing_on_the_destination_is_not_duplicated(self):
        route = straight_route(200.0, 4 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, 50)
        distances = [c.distance_miles for c in plan.checkpoints]
        assert distances == pytest.approx([0.0, 50.0, 100.0, 150.0, 200.0])
        assert len(distances) == len(set(distances))

    def test_checkpoints_follow_the_route_geometry_not_a_straight_line(self):
        """A dog-legged route must place checkpoints on the bend, not the chord."""
        coordinates = [(-90.0, 40.0), (-89.0, 41.0), (-88.0, 40.0)]
        total = cumulative_distances(coordinates)[-1]
        route = ProviderRoute(
            coordinates=coordinates,
            distance_miles=total,
            duration_seconds=7200,
        )
        plan = generate_checkpoints(route, DEPARTURE, 25)
        midpoint = plan.checkpoints[len(plan.checkpoints) // 2]
        straight_line_mid = (-89.0, 40.0)
        # The real route bulges a long way north of the origin-destination chord.
        assert haversine_miles(midpoint.coordinate, straight_line_mid) > 20


class TestCheckpointEtas:
    def test_eta_is_departure_plus_distance_weighted_travel_time(self):
        route = straight_route(300.0, 6 * 3600)  # uniform 50 mph
        plan = generate_checkpoints(route, DEPARTURE, 50)
        for checkpoint in plan.checkpoints:
            expected_hours = checkpoint.distance_miles / 50.0
            assert checkpoint.arrival_time_utc == pytest.approx(
                DEPARTURE + timedelta(hours=expected_hours),
                abs=timedelta(seconds=2),
            )

    def test_destination_eta_matches_total_duration(self):
        route = straight_route(180.7, 12_996)
        plan = generate_checkpoints(route, DEPARTURE, 25)
        assert plan.checkpoints[-1].arrival_time_utc == pytest.approx(
            DEPARTURE + timedelta(seconds=12_996), abs=timedelta(seconds=1)
        )

    def test_provider_leg_times_are_preferred_over_whole_route_averaging(self):
        """A slow first leg must push later ETAs later than a flat average would."""
        route = straight_route(200.0, 4 * 3600)
        route = ProviderRoute(
            coordinates=route.coordinates,
            distance_miles=200.0,
            duration_seconds=4 * 3600,
            legs=[
                # First 100 miles crawl (3 h), second 100 miles fly (1 h).
                RouteLeg(0, 99, 100.0, 3 * 3600),
                RouteLeg(99, 199, 100.0, 1 * 3600),
            ],
        )
        halfway = elapsed_seconds_at_distance(route, 100.0)
        assert halfway == pytest.approx(3 * 3600)
        # A naive whole-route average would have said 2 h.
        assert halfway > 2 * 3600

        three_quarters = elapsed_seconds_at_distance(route, 150.0)
        assert three_quarters == pytest.approx(3.5 * 3600)

    def test_elapsed_time_is_clamped_to_the_route(self):
        route = straight_route(100.0, 3600)
        assert elapsed_seconds_at_distance(route, -5) == pytest.approx(0.0)
        assert elapsed_seconds_at_distance(route, 500) == pytest.approx(3600)


class TestSegmentLengths:
    @pytest.mark.parametrize(
        ("distance", "interval"),
        [(180.7, 25), (200.0, 50), (123.456, 10), (47.3, 50)],
    )
    def test_segments_sum_exactly_to_total_distance(self, distance, interval):
        route = straight_route(distance, 3600)
        plan = generate_checkpoints(route, DEPARTURE, interval)
        lengths = segment_lengths(plan.checkpoints, distance)
        assert len(lengths) == len(plan.checkpoints) - 1
        assert sum(lengths) == pytest.approx(distance, abs=1e-6)
        assert all(length > 0 for length in lengths)

    def test_checkpoint_count_times_interval_would_overstate_distance(self):
        """Guards the mistake the assessment calls out explicitly."""
        route = straight_route(180.7, 3600)
        plan = generate_checkpoints(route, DEPARTURE, 25)
        naive = (len(plan.checkpoints) - 1) * 25
        assert naive == 200  # the wrong answer
        assert sum(segment_lengths(plan.checkpoints, 180.7)) == pytest.approx(180.7)

    def test_single_checkpoint_route_has_no_segments(self):
        route = straight_route(5.0, 600)
        plan = generate_checkpoints(route, DEPARTURE, 50)
        # 5 miles at 50-mile spacing: origin and destination only.
        assert len(plan.checkpoints) == 2
        assert segment_lengths(plan.checkpoints[:1], 5.0) == []


class TestCheckpointAtTime:
    def test_returns_the_last_checkpoint_reached(self):
        route = straight_route(200.0, 4 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, 50)
        reached = checkpoint_at_time(plan.checkpoints, DEPARTURE + timedelta(hours=2.5))
        assert reached is not None
        assert reached.distance_miles == pytest.approx(100.0)

    def test_returns_none_before_departure(self):
        route = straight_route(200.0, 4 * 3600)
        plan = generate_checkpoints(route, DEPARTURE, 50)
        assert (
            checkpoint_at_time(plan.checkpoints, DEPARTURE - timedelta(hours=1)) is None
        )
