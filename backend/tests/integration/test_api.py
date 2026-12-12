"""API integration tests.

These exercise the full request path - validation, routing fixtures, weather
fetching, risk scoring, ranking and serialization - with the external weather
provider mocked. They verify RouteGuard's behaviour, not third-party API
compatibility.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from rest_framework.test import APIClient

PLAN_URL = "/api/v1/trips/plan/"
GEOCODE_URL = "/api/v1/geocode/"
CORRIDOR_URL = "/api/v1/weather/corridor/"
HEALTH_URL = "/api/v1/health/"


@pytest.fixture
def client() -> APIClient:
    return APIClient()


class TestHealth:
    def test_health_reports_ok_without_leaking_credentials(self, client):
        response = client.get(HEALTH_URL)
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert "routing" in body["providers"]
        serialised = response.content.decode()
        assert "TOMTOM_API_KEY" not in serialised
        assert "key" not in body["providers"]


class TestGeocode:
    def test_returns_candidates(self, client):
        response = client.get(GEOCODE_URL, {"q": "chicago"})
        assert response.status_code == 200
        body = response.json()
        assert body["results"]
        assert body["results"][0]["label"].startswith("Chicago")
        assert body["meta"]["isLive"] is False

    def test_short_query_is_rejected(self, client):
        response = client.get(GEOCODE_URL, {"q": "c"})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_input"

    def test_unknown_place_is_a_clear_error(self, client):
        response = client.get(GEOCODE_URL, {"q": "zzzzznowhere"})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "geocoding_failed"


class TestPlanTripHappyPath:
    def test_returns_three_scored_routes(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 200
        body = response.json()

        assert len(body["routes"]) == 3
        assert len({route["id"] for route in body["routes"]}) == 3
        # Routes must be genuinely distinct, never padded duplicates.
        distances = [route["distanceMiles"] for route in body["routes"]]
        assert len(set(distances)) == 3

    def test_each_route_carries_the_documented_contract(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        route = body["routes"][0]

        for field in (
            "id",
            "geometry",
            "distanceMiles",
            "durationSeconds",
            "departureTime",
            "arrivalTime",
            "checkpoints",
            "summary",
            "recommended",
            "travelAllowed",
        ):
            assert field in route

        assert route["geometry"]["type"] == "LineString"
        assert len(route["geometry"]["coordinates"]) > 50

    def test_exactly_one_route_is_recommended(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        recommended = [route for route in body["routes"] if route["recommended"]]
        assert len(recommended) == 1
        assert body["recommendation"]["recommendedRouteId"] == recommended[0]["id"]
        assert body["recommendation"]["explanation"]

    def test_summary_miles_sum_to_route_distance(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        for route in body["routes"]:
            summary = route["summary"]
            bucketed = (
                summary["lowMiles"]
                + summary["moderateMiles"]
                + summary["highMiles"]
                + summary["severeMiles"]
                + summary["noTravelMiles"]
                + summary["unknownMiles"]
            )
            assert bucketed == pytest.approx(route["distanceMiles"], abs=0.5)

    def test_checkpoints_start_at_origin_and_end_at_destination(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        for route in body["routes"]:
            checkpoints = route["checkpoints"]
            assert checkpoints[0]["isOrigin"] is True
            assert checkpoints[0]["distanceMiles"] == pytest.approx(0.0)
            assert checkpoints[-1]["isDestination"] is True
            assert checkpoints[-1]["distanceMiles"] == pytest.approx(
                route["distanceMiles"], abs=0.1
            )

    def test_checkpoint_arrival_times_increase_and_end_at_the_eta(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        route = body["routes"][0]
        times = [
            datetime.fromisoformat(cp["arrivalTime"].replace("Z", "+00:00"))
            for cp in route["checkpoints"]
        ]
        assert times == sorted(times)
        arrival = datetime.fromisoformat(route["arrivalTime"].replace("Z", "+00:00"))
        assert abs((times[-1] - arrival).total_seconds()) < 2

    def test_weather_is_evaluated_at_arrival_not_departure(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        route = body["routes"][0]
        for checkpoint in route["checkpoints"]:
            arrival = datetime.fromisoformat(
                checkpoint["arrivalTime"].replace("Z", "+00:00")
            )
            forecast = datetime.fromisoformat(
                checkpoint["forecastTime"].replace("Z", "+00:00")
            )
            # The forecast bucket is the hour the arrival falls inside.
            assert forecast == arrival.replace(minute=0, second=0, microsecond=0)

    def test_every_checkpoint_has_a_human_readable_explanation(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        for checkpoint in body["routes"][0]["checkpoints"]:
            assert checkpoint["riskExplanation"].endswith(".")
            assert checkpoint["riskLabel"]

    @pytest.mark.parametrize("interval", [10, 25, 50])
    def test_all_three_checkpoint_intervals_work(
        self, client, mock_weather, chicago_indianapolis, interval
    ):
        mock_weather()
        chicago_indianapolis["checkpointIntervalMiles"] = interval
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 200
        route = response.json()["routes"][0]
        distances = [cp["distanceMiles"] for cp in route["checkpoints"]]
        gaps = [b - a for a, b in zip(distances, distances[1:])]
        assert all(gap <= interval + 0.2 for gap in gaps)
        assert route["checkpoints"][-1]["distanceMiles"] == pytest.approx(
            route["distanceMiles"], abs=0.1
        )

    def test_meta_labels_fixture_routing_as_not_live(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        assert body["meta"]["routingIsLive"] is False
        assert body["meta"]["routingProvider"] == "fixture"


class TestRiskDrivenOutcomes:
    def test_calm_weather_yields_low_risk_everywhere(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()
        for route in body["routes"]:
            assert route["summary"]["maxRisk"] == "low"
            assert route["travelAllowed"] is True

    def test_severe_wind_with_a_heavy_load_blocks_every_route(
        self, client, mock_weather, chicago_indianapolis
    ):
        # 80 km/h = 49.7 mph. With a 42,000 lb load that is No Travel.
        mock_weather(wind_kmh=80.0)
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()

        assert body["recommendation"]["allRoutesProhibited"] is True
        assert body["recommendation"]["recommendedRouteId"] is None
        assert "delay" in body["recommendation"]["explanation"].lower()
        for route in body["routes"]:
            assert route["travelAllowed"] is False
            assert route["summary"]["noTravelMiles"] > 0

    def test_the_same_wind_with_a_light_load_is_only_severe(
        self, client, mock_weather, chicago_indianapolis
    ):
        chicago_indianapolis["loadWeightLb"] = 10_000
        mock_weather(wind_kmh=80.0)
        body = client.post(PLAN_URL, chicago_indianapolis, format="json").json()

        assert body["recommendation"]["allRoutesProhibited"] is False
        assert body["recommendation"]["recommendedRouteId"] is not None
        for route in body["routes"]:
            assert route["summary"]["maxRisk"] == "severe"
            assert route["travelAllowed"] is True

    def test_changing_load_weight_changes_the_outcome(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather(wind_kmh=64.0)  # 39.8 mph
        chicago_indianapolis["loadWeightLb"] = 30_000
        light = client.post(PLAN_URL, chicago_indianapolis, format="json").json()

        chicago_indianapolis["loadWeightLb"] = 45_000
        heavy = client.post(PLAN_URL, chicago_indianapolis, format="json").json()

        assert light["routes"][0]["summary"]["maxRisk"] == "high"
        assert heavy["routes"][0]["summary"]["maxRisk"] == "severe"

    def test_missing_weather_is_reported_as_unknown_not_low(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather(missing=True)
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 200
        body = response.json()
        route = body["routes"][0]
        assert route["summary"]["unknownMiles"] > 0
        assert route["summary"]["lowMiles"] == pytest.approx(0.0)
        assert route["summary"]["hasCompleteWeather"] is False
        assert "not confirmed clear" in body["recommendation"]["explanation"]


class TestValidation:
    def test_past_departure_is_rejected(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        past = datetime.now(timezone.utc) - timedelta(days=1)
        chicago_indianapolis["departureTimeUtc"] = past.isoformat().replace(
            "+00:00", "Z"
        )
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400
        body = response.json()
        assert body["error"]["code"] == "invalid_input"
        assert "departureTimeUtc" in body["error"]["details"]

    def test_departure_beyond_the_forecast_horizon_is_rejected(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        far = datetime.now(timezone.utc) + timedelta(days=30)
        chicago_indianapolis["departureTimeUtc"] = far.isoformat().replace(
            "+00:00", "Z"
        )
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400
        detail = response.json()["error"]["details"]["departureTimeUtc"][0]
        assert "forecast horizon" in detail

    def test_identical_origin_and_destination_is_rejected(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        chicago_indianapolis["destination"] = dict(chicago_indianapolis["origin"])
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400
        assert "destination" in response.json()["error"]["details"]

    def test_negative_load_is_rejected(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        chicago_indianapolis["loadWeightLb"] = -5
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400

    def test_absurd_load_is_rejected_with_guidance(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        chicago_indianapolis["loadWeightLb"] = 500_000
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400
        detail = response.json()["error"]["details"]["loadWeightLb"][0]
        assert "cargo weight" in detail

    def test_invalid_checkpoint_interval_is_rejected(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        chicago_indianapolis["checkpointIntervalMiles"] = 37
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 400

    def test_unknown_corridor_reports_no_route_available(
        self, client, mock_weather, chicago_indianapolis
    ):
        mock_weather()
        chicago_indianapolis["destination"] = {
            "label": "Nowhere",
            "longitude": -120.0,
            "latitude": 47.0,
        }
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "no_route_available"


class TestProviderConfiguration:
    def test_missing_tomtom_key_is_a_clear_actionable_error(
        self, client, settings, chicago_indianapolis
    ):
        settings.ROUTEGUARD = {
            **settings.ROUTEGUARD,
            "ROUTING_PROVIDER": "tomtom",
            "TOMTOM_API_KEY": "",
        }
        response = client.post(PLAN_URL, chicago_indianapolis, format="json")
        assert response.status_code == 503
        body = response.json()
        assert body["error"]["code"] == "provider_not_configured"
        assert "TOMTOM_API_KEY" in body["error"]["message"]


class TestCorridorWeather:
    def test_returns_a_bounded_columnar_grid(self, client, mock_weather, departure):
        mock_weather()
        coordinates = [[-87.63 + index * 0.02, 41.88 - index * 0.02] for index in range(60)]
        response = client.post(
            CORRIDOR_URL,
            {
                "coordinates": coordinates,
                "referenceTimeUtc": departure.isoformat().replace("+00:00", "Z"),
                "loadWeightLb": 42000,
                "hours": 48,
            },
            format="json",
        )
        assert response.status_code == 200
        body = response.json()

        assert len(body["hours"]) == 49
        assert 0 < len(body["points"]) <= 180
        for key in ("windMph", "rainInHr", "snowInHr", "temperatureF", "riskIndex"):
            assert len(body["series"][key]) == len(body["points"])
            assert all(len(row) == 49 for row in body["series"][key])
        assert body["meta"]["isForecastPreview"] is True

    def test_risk_index_reflects_the_supplied_load(
        self, client, mock_weather, departure
    ):
        mock_weather(wind_kmh=80.0)  # 49.7 mph
        coordinates = [[-87.63 + index * 0.05, 41.88] for index in range(20)]
        payload = {
            "coordinates": coordinates,
            "referenceTimeUtc": departure.isoformat().replace("+00:00", "Z"),
            "hours": 6,
        }

        light = client.post(CORRIDOR_URL, {**payload, "loadWeightLb": 1000}, format="json")
        heavy = client.post(
            CORRIDOR_URL, {**payload, "loadWeightLb": 45000}, format="json"
        )

        assert light.json()["series"]["riskIndex"][0][0] == 3  # Severe
        assert heavy.json()["series"]["riskIndex"][0][0] == 4  # No Travel

    def test_too_few_coordinates_is_rejected(self, client, mock_weather, departure):
        mock_weather()
        response = client.post(
            CORRIDOR_URL,
            {
                "coordinates": [[-87.63, 41.88]],
                "referenceTimeUtc": departure.isoformat().replace("+00:00", "Z"),
            },
            format="json",
        )
        assert response.status_code == 400
