"""Routing provider selection.

The rest of the application depends on the :class:`RoutingProvider` protocol,
never on a concrete provider, so swapping TomTom out is a one-line change here.
"""
from __future__ import annotations

import logging

from django.conf import settings

from common.exceptions import ProviderNotConfiguredError

from .providers.base import RoutingProvider
from .providers.fixture import FixtureRoutingProvider
from .providers.tomtom import TomTomProvider

logger = logging.getLogger("routeguard.routing")


def get_routing_provider() -> RoutingProvider:
    """Build the configured routing provider.

    ``ROUTING_PROVIDER=fixture`` is an explicit development opt-in and returns
    recorded data flagged with ``is_live = False``. Any other value requires a
    real TomTom key; a missing key raises :class:`ProviderNotConfiguredError`
    rather than silently degrading to fixtures, so live routing is never
    misrepresented.
    """
    config = settings.ROUTEGUARD
    name = (config.get("ROUTING_PROVIDER") or "tomtom").strip().lower()

    if name == "fixture":
        logger.warning(
            "Routing provider is FIXTURE: responses are recorded development "
            "data, not live routing."
        )
        return FixtureRoutingProvider()

    if name != "tomtom":
        raise ProviderNotConfiguredError(
            f"Unknown routing provider {name!r}. Supported: 'tomtom', 'fixture'."
        )

    api_key = config.get("TOMTOM_API_KEY") or ""
    if not api_key:
        raise ProviderNotConfiguredError()

    return TomTomProvider(
        api_key,
        timeout_seconds=config.get("PROVIDER_TIMEOUT_SECONDS", 12.0),
        max_retries=config.get("PROVIDER_MAX_RETRIES", 2),
    )


def get_weather_provider():
    """Build the Open-Meteo provider from settings."""
    from apps.weather.provider import OpenMeteoProvider

    config = settings.ROUTEGUARD
    return OpenMeteoProvider(
        timeout_seconds=config.get("PROVIDER_TIMEOUT_SECONDS", 12.0),
        max_retries=config.get("PROVIDER_MAX_RETRIES", 2),
        batch_size=config.get("WEATHER_BATCH_SIZE", 50),
        max_concurrency=config.get("WEATHER_MAX_CONCURRENCY", 4),
        cache_ttl_seconds=config.get("CACHE_TTL_SECONDS", 900),
    )
