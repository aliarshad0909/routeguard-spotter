"""TomTom Routing + Search provider.

Docs:
* Calculate Route - https://developer.tomtom.com/routing-api/documentation/routing/calculate-route
* Search (fuzzy)  - https://developer.tomtom.com/search-api/documentation/search-service/fuzzy-search

Coverage note: TomTom truck routing covers the United States, which is the
market this assessment targets. The API key is read from the server
environment and is never sent to the browser.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from common.caching import get_or_set, make_key
from common.exceptions import (
    GeocodingError,
    NoRouteAvailableError,
    ProviderNotConfiguredError,
    RoutingProviderError,
)
from common.geo import Coordinate
from common.http import ProviderClient

from ..domain import (
    GeocodeResult,
    ProviderRoute,
    RouteLeg,
    RouteRequest,
    meters_to_miles,
)

logger = logging.getLogger("routeguard.routing.tomtom")

ROUTING_BASE = "https://api.tomtom.com/routing/1/calculateRoute"
SEARCH_BASE = "https://api.tomtom.com/search/2/search"

GEOCODE_CACHE_SECONDS = 24 * 60 * 60
ROUTE_CACHE_SECONDS = 10 * 60


class TomTomProvider:
    """Live TomTom-backed routing provider."""

    name = "tomtom"
    is_live = True

    def __init__(
        self,
        api_key: str,
        *,
        timeout_seconds: float = 12.0,
        max_retries: int = 2,
        client: Optional[ProviderClient] = None,
    ) -> None:
        if not api_key:
            raise ProviderNotConfiguredError()
        self._api_key = api_key
        self._client = client or ProviderClient(
            name="TomTom",
            error_class=RoutingProviderError,
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
        )

    # --- Geocoding ---------------------------------------------------------
    def geocode(self, query: str, *, limit: int = 5) -> list[GeocodeResult]:
        cleaned = (query or "").strip()
        if len(cleaned) < 2:
            return []

        cache_key = make_key("tomtom:geocode", {"q": cleaned.lower(), "n": limit})

        def fetch() -> list[dict[str, Any]]:
            payload = self._client.get_json(
                f"{SEARCH_BASE}/{_url_segment(cleaned)}.json",
                params={
                    "key": self._api_key,
                    "limit": limit,
                    "countrySet": "US",
                    "typeahead": "true",
                    "idxSet": "PAD,Addr,Str,Geo,POI",
                },
                context="geocode",
            )
            return [
                _serialise_geocode(item) for item in payload.get("results", []) or []
            ]

        try:
            raw = get_or_set(cache_key, fetch, GEOCODE_CACHE_SECONDS)
        except RoutingProviderError as exc:
            raise GeocodingError(str(exc)) from exc

        return [
            GeocodeResult(
                label=item["label"],
                longitude=item["longitude"],
                latitude=item["latitude"],
                kind=item.get("kind", ""),
                country_code=item.get("country_code", ""),
            )
            for item in (raw or [])
            if item.get("label")
        ]

    # --- Routing -----------------------------------------------------------
    def calculate_routes(self, request: RouteRequest) -> list[ProviderRoute]:
        origin = request.origin
        destination = request.destination
        locations = (
            f"{origin.latitude:.6f},{origin.longitude:.6f}:"
            f"{destination.latitude:.6f},{destination.longitude:.6f}"
        )

        params = {
            "key": self._api_key,
            "travelMode": "truck",
            "vehicleCommercial": "true",
            # Gross vehicle weight, not cargo weight: this is what determines
            # bridge, tunnel and road-class restrictions.
            "vehicleWeight": request.truck.gross_weight_kg,
            "routeType": "fastest",
            "traffic": "true",
            "departAt": _format_depart_at(request.departure_time_utc),
            "maxAlternatives": max(0, min(5, request.max_alternatives)),
            "alternativeType": "anyRoute",
            "instructionsType": "coded",
            "computeTravelTimeFor": "all",
            "routeRepresentation": "polyline",
        }

        cache_key = make_key(
            "tomtom:route",
            {
                "loc": locations,
                "w": request.truck.gross_weight_kg,
                "d": params["departAt"],
                "alt": params["maxAlternatives"],
            },
        )

        payload = get_or_set(
            cache_key,
            lambda: self._client.get_json(
                f"{ROUTING_BASE}/{locations}/json",
                params=params,
                context="calculateRoute",
            ),
            ROUTE_CACHE_SECONDS,
        )

        raw_routes = payload.get("routes") or []
        if not raw_routes:
            raise NoRouteAvailableError()

        routes = [parsed for parsed in map(_parse_route, raw_routes) if parsed]
        if not routes:
            raise NoRouteAvailableError(
                "The routing provider returned no usable route geometry."
            )
        return deduplicate_routes(routes)


# --- Parsing helpers --------------------------------------------------------


def _url_segment(value: str) -> str:
    from urllib.parse import quote

    return quote(value, safe="")


def _format_depart_at(moment: datetime) -> str:
    """TomTom expects an ISO-8601 instant with an explicit offset."""
    aware = moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return aware.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _serialise_geocode(item: dict[str, Any]) -> dict[str, Any]:
    position = item.get("position") or {}
    address = item.get("address") or {}
    label = address.get("freeformAddress") or item.get("poi", {}).get("name", "")
    return {
        "label": label,
        "longitude": float(position.get("lon", 0.0)),
        "latitude": float(position.get("lat", 0.0)),
        "kind": item.get("type", ""),
        "country_code": address.get("countryCode", ""),
    }


def _parse_route(raw: dict[str, Any]) -> Optional[ProviderRoute]:
    summary = raw.get("summary") or {}
    legs_raw = raw.get("legs") or []

    coordinates: list[Coordinate] = []
    legs: list[RouteLeg] = []

    for leg in legs_raw:
        points = leg.get("points") or []
        if not points:
            continue
        start_index = len(coordinates)
        # Consecutive legs share a vertex; drop the duplicate join point.
        iterator: Iterable[dict[str, Any]] = points[1:] if coordinates else points
        for point in iterator:
            try:
                coordinates.append(
                    (float(point["longitude"]), float(point["latitude"]))
                )
            except (KeyError, TypeError, ValueError):
                continue
        leg_summary = leg.get("summary") or {}
        legs.append(
            RouteLeg(
                start_index=max(0, start_index - 1),
                end_index=len(coordinates) - 1,
                distance_miles=meters_to_miles(
                    float(leg_summary.get("lengthInMeters", 0) or 0)
                ),
                duration_seconds=float(
                    leg_summary.get("travelTimeInSeconds", 0) or 0
                ),
            )
        )

    if len(coordinates) < 2:
        return None

    distance_miles = meters_to_miles(float(summary.get("lengthInMeters", 0) or 0))
    duration_seconds = float(summary.get("travelTimeInSeconds", 0) or 0)

    # Fall back to summed legs if the top-level summary is absent.
    if distance_miles <= 0 and legs:
        distance_miles = sum(leg.distance_miles for leg in legs)
    if duration_seconds <= 0 and legs:
        duration_seconds = sum(leg.duration_seconds for leg in legs)

    if distance_miles <= 0 or duration_seconds <= 0:
        return None

    usable_legs = [leg for leg in legs if leg.distance_miles > 0]

    return ProviderRoute(
        coordinates=coordinates,
        distance_miles=distance_miles,
        duration_seconds=duration_seconds,
        legs=usable_legs,
        major_roads=_extract_road_numbers(raw),
    )


def _extract_road_numbers(raw: dict[str, Any]) -> tuple[str, ...]:
    """Pull the most-used road numbers out of TomTom guidance instructions."""
    guidance = raw.get("guidance") or {}
    instructions = guidance.get("instructions") or []
    counts: dict[str, int] = {}
    for instruction in instructions:
        for number in instruction.get("roadNumbers") or []:
            cleaned = str(number).strip()
            if cleaned:
                counts[cleaned] = counts.get(cleaned, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return tuple(name for name, _ in ranked[:4])


def deduplicate_routes(
    routes: list[ProviderRoute], *, min_distance_delta_miles: float = 0.25
) -> list[ProviderRoute]:
    """Drop alternatives that are effectively the same road.

    Routes are considered duplicates when their distance *and* duration are
    within a tight tolerance and their mid-point lies within a mile of an
    already-accepted route's mid-point. Nothing is ever duplicated to pad the
    list - a near-identical alternative is removed, not kept.
    """
    from common.geo import cumulative_distances, haversine_miles, locate_distance

    accepted: list[ProviderRoute] = []
    signatures: list[tuple[float, float, Coordinate]] = []

    for route in routes:
        cumulative = cumulative_distances(route.coordinates)
        midpoint, _, _ = locate_distance(
            route.coordinates, cumulative, cumulative[-1] / 2
        )
        is_duplicate = False
        for distance, duration, other_mid in signatures:
            close_distance = (
                abs(distance - route.distance_miles) < min_distance_delta_miles
            )
            close_duration = abs(duration - route.duration_seconds) < 60
            close_shape = haversine_miles(midpoint, other_mid) < 1.0
            if close_distance and close_duration and close_shape:
                is_duplicate = True
                break
        if not is_duplicate:
            accepted.append(route)
            signatures.append(
                (route.distance_miles, route.duration_seconds, midpoint)
            )

    return accepted
