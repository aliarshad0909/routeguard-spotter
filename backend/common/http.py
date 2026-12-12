"""Shared outbound HTTP behaviour for external providers.

Centralises timeouts, bounded retries with exponential backoff, rate-limit
detection and error translation so each provider module stays small and the
failure modes are consistent across the application.
"""
from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable, Mapping
from typing import Any

import httpx

from .exceptions import RateLimitedError, RouteGuardError

logger = logging.getLogger("routeguard.http")

RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})
DEFAULT_USER_AGENT = "RouteGuard/1.0 (Spotter assessment; weather-aware truck routing)"


class ProviderClient:
    """A thin, synchronous HTTP client for one upstream provider.

    Parameters
    ----------
    name:
        Used in log lines and error messages (never the URL, which may carry a
        key in its query string).
    error_class:
        The :class:`RouteGuardError` subclass raised when the provider fails in
        a non-rate-limit way.
    """

    def __init__(
        self,
        *,
        name: str,
        error_class: type[RouteGuardError],
        timeout_seconds: float = 12.0,
        max_retries: int = 2,
        client_factory: Callable[[], httpx.Client] | None = None,
    ) -> None:
        self.name = name
        self.error_class = error_class
        self.timeout_seconds = timeout_seconds
        self.max_retries = max(0, max_retries)
        self._client_factory = client_factory

    def _build_client(self) -> httpx.Client:
        if self._client_factory is not None:
            return self._client_factory()
        return httpx.Client(
            timeout=httpx.Timeout(self.timeout_seconds),
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=True,
        )

    def get_json(
        self,
        url: str,
        *,
        params: Mapping[str, Any] | None = None,
        context: str = "",
    ) -> dict[str, Any]:
        """GET a JSON document, retrying transient failures.

        Raises :class:`RateLimitedError` on an exhausted 429 and
        ``self.error_class`` for every other failure. Provider response bodies
        are logged but never returned to the API caller verbatim.
        """
        attempt = 0
        last_error: str | None = None
        rate_limited = False

        while attempt <= self.max_retries:
            try:
                with self._build_client() as client:
                    response = client.get(url, params=dict(params or {}))
            except httpx.TimeoutException:
                last_error = "timed out"
            except httpx.HTTPError as exc:
                last_error = f"transport error ({type(exc).__name__})"
            else:
                if response.status_code == 429:
                    rate_limited = True
                    last_error = "rate limited"
                elif response.status_code in RETRYABLE_STATUS:
                    last_error = f"HTTP {response.status_code}"
                elif response.is_success:
                    try:
                        return response.json()
                    except ValueError:
                        raise self.error_class(
                            f"The {self.name} provider returned a malformed response."
                        ) from None
                else:
                    logger.warning(
                        "%s rejected a request (%s): %s",
                        self.name,
                        response.status_code,
                        response.text[:400],
                    )
                    raise self.error_class(
                        f"The {self.name} provider rejected the request "
                        f"(HTTP {response.status_code})."
                    )

            attempt += 1
            if attempt <= self.max_retries:
                self._sleep_backoff(attempt)

        logger.warning(
            "%s request failed after %s attempt(s): %s %s",
            self.name,
            self.max_retries + 1,
            last_error,
            context,
        )
        if rate_limited:
            raise RateLimitedError(
                f"The {self.name} provider is rate limiting requests. "
                "Please retry in a moment."
            )
        raise self.error_class(
            f"The {self.name} provider could not be reached ({last_error})."
        )

    @staticmethod
    def _sleep_backoff(attempt: int) -> None:
        delay = min(2.0, 0.25 * (2 ** (attempt - 1)))
        time.sleep(delay + random.uniform(0, 0.1))
