"""Application error taxonomy and the DRF exception handler.

Every failure the client can meaningfully distinguish gets its own code, so the
frontend can render a specific, honest state instead of a generic "something
went wrong". Internal detail (stack traces, provider URLs, credentials) never
reaches the response body.
"""
from __future__ import annotations

import logging
from typing import Any, Optional

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger("routeguard.errors")


class RouteGuardError(Exception):
    """Base class for errors that map onto a documented API error code."""

    code = "internal_error"
    http_status = status.HTTP_500_INTERNAL_SERVER_ERROR
    default_message = "An unexpected error occurred."

    def __init__(
        self,
        message: Optional[str] = None,
        *,
        details: Optional[dict[str, Any]] = None,
    ) -> None:
        self.message = message or self.default_message
        self.details = details or {}
        super().__init__(self.message)

    def to_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details:
            payload["details"] = self.details
        return {"error": payload}


class InvalidInputError(RouteGuardError):
    code = "invalid_input"
    http_status = status.HTTP_400_BAD_REQUEST
    default_message = "The request contained invalid input."


class ProviderNotConfiguredError(RouteGuardError):
    code = "provider_not_configured"
    http_status = status.HTTP_503_SERVICE_UNAVAILABLE
    default_message = (
        "The routing provider is not configured. Set TOMTOM_API_KEY on the "
        "server to enable live routing and geocoding."
    )


class RoutingProviderError(RouteGuardError):
    code = "routing_provider_error"
    http_status = status.HTTP_502_BAD_GATEWAY
    default_message = "The routing provider could not be reached."


class NoRouteAvailableError(RouteGuardError):
    code = "no_route_available"
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_message = (
        "No truck-legal route could be found between these locations."
    )


class WeatherProviderError(RouteGuardError):
    code = "weather_provider_error"
    http_status = status.HTTP_502_BAD_GATEWAY
    default_message = "The weather provider could not be reached."


class InsufficientForecastCoverageError(RouteGuardError):
    code = "insufficient_forecast_coverage"
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_message = (
        "The forecast does not cover this trip, so weather risk cannot be "
        "assessed."
    )


class RateLimitedError(RouteGuardError):
    code = "rate_limited"
    http_status = status.HTTP_429_TOO_MANY_REQUESTS
    default_message = (
        "An upstream provider rate limit was reached. Please retry shortly."
    )


class GeocodingError(RouteGuardError):
    code = "geocoding_failed"
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_message = "That location could not be resolved to coordinates."


def api_exception_handler(exc: Exception, context: dict) -> Optional[Response]:
    """DRF exception handler producing a consistent ``{"error": {...}}`` body."""
    if isinstance(exc, RouteGuardError):
        if exc.http_status >= 500:
            logger.exception("RouteGuard error: %s", exc.code)
        else:
            logger.warning("RouteGuard error: %s - %s", exc.code, exc.message)
        return Response(exc.to_payload(), status=exc.http_status)

    response = drf_exception_handler(exc, context)
    if response is not None:
        detail = response.data
        message = "The request could not be processed."
        if isinstance(detail, dict) and "detail" in detail:
            message = str(detail["detail"])
        response.data = {
            "error": {
                "code": "request_failed",
                "message": message,
                "details": detail if isinstance(detail, dict) else {"detail": detail},
            }
        }
        return response

    logger.exception("Unhandled exception in API view")
    return Response(
        {
            "error": {
                "code": "internal_error",
                "message": "An unexpected server error occurred.",
            }
        },
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
