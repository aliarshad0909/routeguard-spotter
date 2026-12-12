"""The routing provider interface.

Any provider that can geocode and return truck-legal route alternatives can be
dropped in by implementing this protocol and registering it in
``apps.routing.registry``.
"""
from __future__ import annotations

from typing import Protocol, runtime_checkable

from ..domain import GeocodeResult, ProviderRoute, RouteRequest


@runtime_checkable
class RoutingProvider(Protocol):
    """Geocoding + truck routing."""

    #: Short identifier reported to the client, e.g. ``"tomtom"``.
    name: str

    #: ``True`` when the provider is talking to a live upstream service.
    #: ``False`` means results come from recorded development fixtures and must
    #: be labelled as such in the API response.
    is_live: bool

    def geocode(self, query: str, *, limit: int = 5) -> list[GeocodeResult]:
        """Resolve free text to ranked coordinate candidates."""
        ...

    def calculate_routes(self, request: RouteRequest) -> list[ProviderRoute]:
        """Return the primary route plus any distinct alternatives.

        Implementations must never pad the result by duplicating a route to
        reach a requested count.
        """
        ...
