"""Test settings.

Tests never touch a live provider: the TomTom key is blanked and the routing
layer is driven through recorded fixtures or respx mocks.
"""
from .base import *  # noqa: F401,F403
from .base import ROUTEGUARD

DEBUG = False
ALLOWED_HOSTS = ["*"]

ROUTEGUARD = {**ROUTEGUARD, "TOMTOM_API_KEY": "", "PROVIDER_MAX_RETRIES": 0}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "routeguard-test",
    }
}
