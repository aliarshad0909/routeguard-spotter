"""Geocoding endpoint."""
from __future__ import annotations

from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.trips.serializers import GeocodeQuerySerializer
from common.exceptions import InvalidInputError

from .registry import get_routing_provider


class GeocodeView(APIView):
    """``GET /api/v1/geocode/?q=...`` - address autocomplete candidates.

    The provider key lives on the server, so the browser never sees it.
    """

    def get(self, request: Request) -> Response:
        serializer = GeocodeQuerySerializer(data=request.query_params)
        if not serializer.is_valid():
            raise InvalidInputError(
                "Enter at least two characters to search.",
                details=serializer.errors,
            )

        provider = get_routing_provider()
        results = provider.geocode(
            serializer.validated_data["q"],
            limit=serializer.validated_data["limit"],
        )

        return Response(
            {
                "results": [
                    {
                        "label": result.label,
                        "longitude": result.longitude,
                        "latitude": result.latitude,
                        "kind": result.kind,
                        "countryCode": result.country_code,
                    }
                    for result in results
                ],
                "meta": {
                    "provider": getattr(provider, "name", "unknown"),
                    "isLive": bool(getattr(provider, "is_live", False)),
                },
            }
        )
