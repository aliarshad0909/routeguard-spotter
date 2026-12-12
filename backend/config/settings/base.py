"""Settings shared by every environment.

Environment-specific modules (``dev``, ``prod``, ``test``) import from here and
override only what differs. Secrets are read from the environment, never
hardcoded.
"""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Load backend/.env when present. Real environments (Docker, CI) inject real
# environment variables instead, which take precedence.
load_dotenv(BASE_DIR / ".env", override=False)


def env_str(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


def env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def env_list(name: str, default: str = "") -> list[str]:
    raw = os.environ.get(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


SECRET_KEY = env_str("DJANGO_SECRET_KEY", "insecure-dev-key-do-not-use-in-production")
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "apps.routing",
    "apps.weather",
    "apps.risk",
    "apps.trips",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.middleware.common.CommonMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": []},
    }
]

# No persistent domain data is stored: trips are computed on demand. Django
# still wants a DATABASES entry, so an in-memory SQLite placeholder is used and
# no migrations or models are defined.
DATABASES: dict = {}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "routeguard-local",
        "TIMEOUT": env_int("CACHE_TTL_SECONDS", 900),
        "OPTIONS": {"MAX_ENTRIES": 5000, "CULL_FREQUENCY": 4},
    }
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    "UNAUTHENTICATED_USER": None,
}

CORS_ALLOWED_ORIGINS = env_list(
    "CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
)
CORS_ALLOW_CREDENTIALS = False

# --- RouteGuard application configuration ----------------------------------
ROUTEGUARD = {
    "ROUTING_PROVIDER": env_str("ROUTING_PROVIDER", "tomtom"),
    "TOMTOM_API_KEY": env_str("TOMTOM_API_KEY", ""),
    "PROVIDER_TIMEOUT_SECONDS": env_float("PROVIDER_TIMEOUT_SECONDS", 12.0),
    "PROVIDER_MAX_RETRIES": env_int("PROVIDER_MAX_RETRIES", 2),
    "WEATHER_MAX_CONCURRENCY": env_int("WEATHER_MAX_CONCURRENCY", 4),
    "WEATHER_BATCH_SIZE": env_int("WEATHER_BATCH_SIZE", 50),
    "CACHE_TTL_SECONDS": env_int("CACHE_TTL_SECONDS", 900),
    # Open-Meteo publishes a 16-day forecast; hourly detail useful for routing
    # risk is capped here to the horizon the UI advertises.
    "FORECAST_HORIZON_HOURS": env_int("FORECAST_HORIZON_HOURS", 120),
    "MAX_ALTERNATIVE_ROUTES": env_int("MAX_ALTERNATIVE_ROUTES", 2),
    "MAX_CHECKPOINTS_PER_ROUTE": env_int("MAX_CHECKPOINTS_PER_ROUTE", 160),
    "MAX_LOAD_LB": env_float("MAX_LOAD_LB", 80_000.0),
    "HEATMAP_MAX_SAMPLES": env_int("HEATMAP_MAX_SAMPLES", 180),
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        # Attached to the handler so it covers every logger, including
        # third-party clients that log request URLs containing an API key.
        "redact_credentials": {
            "()": "common.logging.RedactCredentialsFilter",
        }
    },
    "formatters": {
        "structured": {
            "format": (
                '{{"level":"%(levelname)s","logger":"%(name)s",'
                '"time":"%(asctime)s","message":"%(message)s"}}'
            )
        }
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "structured",
            "filters": ["redact_credentials"],
        }
    },
    "root": {"handlers": ["console"], "level": env_str("LOG_LEVEL", "INFO")},
    "loggers": {
        "routeguard": {
            "handlers": ["console"],
            "filters": ["redact_credentials"],
            "level": env_str("LOG_LEVEL", "INFO"),
            "propagate": False,
        },
        # httpx logs the full request URL at INFO, and TomTom authenticates via
        # a `key` query parameter. The redaction filter above scrubs it, but
        # there is no diagnostic value in a line per upstream call, so the
        # default level is raised as well. Set LOG_LEVEL_HTTPX=INFO to debug.
        # The filter is also attached here, not only on the handler. Logger
        # filters run in Logger.handle() before callHandlers(), so the record
        # is scrubbed for *every* handler, including ones this config does not
        # own (pytest's capture handler, gunicorn's, a log shipper's).
        "httpx": {
            "handlers": ["console"],
            "filters": ["redact_credentials"],
            "level": env_str("LOG_LEVEL_HTTPX", "WARNING"),
            "propagate": False,
        },
        "httpcore": {
            "handlers": ["console"],
            "filters": ["redact_credentials"],
            "level": env_str("LOG_LEVEL_HTTPX", "WARNING"),
            "propagate": False,
        },
    },
}
