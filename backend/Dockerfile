# syntax=docker/dockerfile:1

# --- Base -------------------------------------------------------------------
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# curl is used by the container health check only.
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# --- Dependencies -----------------------------------------------------------
FROM base AS deps

COPY requirements.txt requirements-dev.txt ./
RUN pip install -r requirements.txt

# --- Development ------------------------------------------------------------
FROM deps AS development

RUN pip install -r requirements-dev.txt

ENV DJANGO_SETTINGS_MODULE=config.settings.dev \
    DJANGO_DEBUG=True

COPY . .

EXPOSE 8000
HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=5 \
    CMD curl -fsS http://localhost:8000/api/v1/health/ || exit 1

CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]

# --- Production -------------------------------------------------------------
FROM deps AS production

ENV DJANGO_SETTINGS_MODULE=config.settings.prod \
    DJANGO_DEBUG=False

COPY . .

# Collect static files for WhiteNoise. A build-time secret key is fine here:
# the real one is injected as an environment variable at run time.
RUN DJANGO_SECRET_KEY=build-time-only python manage.py collectstatic --noinput

# Run as an unprivileged user.
RUN useradd --create-home --uid 10001 routeguard \
    && chown -R routeguard:routeguard /app
USER routeguard

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://localhost:8000/api/v1/health/ || exit 1

CMD ["gunicorn", "config.wsgi:application", \
     "--bind", "0.0.0.0:8000", \
     "--workers", "3", \
     "--threads", "4", \
     "--timeout", "90", \
     "--access-logfile", "-"]
