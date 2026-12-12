"""Development fixture routing provider.

**This provider never returns live data.** It exists for two narrow purposes:

* deterministic automated tests, and
* local UI development before a TomTom key is configured.

It is opt-in: it is only selected when ``ROUTING_PROVIDER=fixture``. Its
``is_live`` flag is ``False``, and the API echoes that flag so the frontend can
label results as development fixtures rather than live routing.

Fixtures are recorded by ``python manage.py record_route_fixture`` and stored in
``tests/fixtures/routes/``.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Optional

from common.exceptions import GeocodingError, NoRouteAvailableError
from common.geo import haversine_miles

from ..domain import GeocodeResult, ProviderRoute, RouteLeg, RouteRequest

logger = logging.getLogger("routeguard.routing.fixture")

FIXTURE_ROOT = Path(__file__).resolve().parents[3] / "tests" / "fixtures" / "routes"


class FixtureRoutingProvider:
    """Serves recorded route and geocode fixtures."""

    name = "fixture"
    is_live = False

    def __init__(self, fixture_root: Optional[Path] = None) -> None:
        self.fixture_root = Path(fixture_root or FIXTURE_ROOT)

    # --- Geocoding ---------------------------------------------------------
    def geocode(self, query: str, *, limit: int = 5) -> list[GeocodeResult]:
        cleaned = (query or "").strip().lower()
        if len(cleaned) < 2:
            return []
        places = self._load("places.json").get("places", [])
        matches = [
            place
            for place in places
            if cleaned in place["label"].lower()
            or any(cleaned in alias.lower() for alias in place.get("aliases", []))
        ]
        if not matches:
            raise GeocodingError(
                "No fixture location matches that query. Configure TOMTOM_API_KEY "
                "for live geocoding."
            )
        return [
            GeocodeResult(
                label=place["label"],
                longitude=place["longitude"],
                latitude=place["latitude"],
                kind=place.get("kind", "Geography"),
                country_code="US",
            )
            for place in matches[:limit]
        ]

    # --- Routing -----------------------------------------------------------
    def calculate_routes(self, request: RouteRequest) -> list[ProviderRoute]:
        document = self._load("corridors.json")
        corridor = self._match_corridor(document.get("corridors", []), request)
        if corridor is None:
            raise NoRouteAvailableError(
                "No recorded fixture covers this origin and destination. "
                "Configure TOMTOM_API_KEY for live routing."
            )

        routes: list[ProviderRoute] = []
        for raw in corridor.get("routes", [])[: request.max_alternatives + 1]:
            coordinates = [
                (float(lon), float(lat)) for lon, lat in raw.get("coordinates", [])
            ]
            if len(coordinates) < 2:
                continue
            distance_miles = float(raw["distanceMiles"])
            duration_seconds = float(raw["durationSeconds"])
            routes.append(
                ProviderRoute(
                    coordinates=coordinates,
                    distance_miles=distance_miles,
                    duration_seconds=duration_seconds,
                    legs=[
                        RouteLeg(
                            start_index=0,
                            end_index=len(coordinates) - 1,
                            distance_miles=distance_miles,
                            duration_seconds=duration_seconds,
                        )
                    ],
                    name=raw.get("name", ""),
                    major_roads=tuple(raw.get("majorRoads", [])),
                )
            )

        if not routes:
            raise NoRouteAvailableError(
                "The fixture for this corridor contains no usable routes."
            )
        return routes

    # --- Internals ---------------------------------------------------------
    def _match_corridor(
        self, corridors: list[dict[str, Any]], request: RouteRequest
    ) -> Optional[dict[str, Any]]:
        """Pick the corridor whose endpoints are nearest the request.

        A generous 60-mile tolerance means a fixture recorded between city
        centres still matches a nearby suburb during development.
        """
        best: Optional[dict[str, Any]] = None
        best_distance = float("inf")
        for corridor in corridors:
            origin = tuple(corridor["origin"]["coordinate"])
            destination = tuple(corridor["destination"]["coordinate"])
            distance = haversine_miles(
                origin, request.origin.coordinate
            ) + haversine_miles(destination, request.destination.coordinate)
            if distance < best_distance:
                best_distance = distance
                best = corridor
        if best is None or best_distance > 120:
            return None
        return best

    def _load(self, filename: str) -> dict[str, Any]:
        path = self.fixture_root / filename
        if not path.exists():
            raise NoRouteAvailableError(
                f"Routing fixture {filename} is missing. Record fixtures with "
                "'python manage.py record_route_fixture' or configure "
                "TOMTOM_API_KEY."
            )
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
