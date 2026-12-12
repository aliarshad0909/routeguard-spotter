# RouteGuard

**Weather-aware truck routing.** RouteGuard compares truck routes between two
points and recommends the safest one, scoring the weather forecast at every
checkpoint's *estimated arrival time* against the load being carried.

Built for the Spotter Full Stack Developer assessment.
Developer: **Ali Arshad**.

---

[Open RouteGuard](https://routeguard-spotter.vercel.app/) · [Check API health](https://routeguard-spotter-api.vercel.app/api/v1/health/)

## Try a trip

1. Choose **Chicago, IL** and **Indianapolis, IN** from the suggestions.
2. Pick a future departure in the displayed time zone, enter **42,000 lb**, and select **25 miles**.
3. Click **Compare routes**. Read the recommendation, then select another card and inspect a checkpoint for its ETA and forecast.
4. Play the forecast or drag the slider to **+48 h**. Reset it to the departure hour. The preview changes the weather layer while the route scores stay tied to checkpoint arrival times.

Travel times, available alternatives and weather vary. This assessment demo illustrates the supplied risk rules. It does not establish that a road is safe to travel.

## Contents

- [What it does](#what-it-does)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Running locally](#running-locally)
- [Environment variables](#environment-variables)
- [API](#api)
- [Risk rules](#risk-rules)
- [Recommendation algorithm](#recommendation-algorithm)
- [Weather sampling](#weather-sampling)
- [Forecast visualization](#forecast-visualization)
- [Testing](#testing)
- [Performance decisions](#performance-decisions)
- [Known limitations](#known-limitations)
- [Attribution](#attribution)

---

## What it does

The driver enters an origin, a destination, a departure date and time, a cargo
weight and a checkpoint interval. RouteGuard then:

- generates up to **three distinct truck routes**;
- samples weather every **10, 25 or 50 miles** along each route's real geometry;
- evaluates the forecast at each checkpoint's **estimated arrival time**, not at
  the departure time;
- classifies risk from wind, rain, snow and load-specific rules;
- **recommends** a route by a strict priority order, with an explanation
  generated from the actual numbers;
- draws everything on an interactive map: three routes, risk-coloured
  checkpoints, a weather heatmap over the trip corridor, and a **0–48 hour
  forecast timeline** with playback.

### Features

| | |
| --- | --- |
| Trip planner | Address autocomplete with debounced search and keyboard navigation, origin/destination swap, time-zone-aware departure, numeric load validation, inline errors |
| Routing | Up to three genuinely distinct truck routes; near-identical alternatives are discarded, never duplicated to reach a count |
| Checkpoints | Sampled along real route geometry, with correct partial final segments and per-checkpoint ETAs |
| Risk engine | Deterministic, dependency-free Python; every checkpoint carries a human-readable explanation |
| Recommendation | Lexicographic ranking with a generated rationale; No Travel routes excluded and flagged |
| Map | MapLibre GL JS + OpenFreeMap, route selection in both directions, checkpoint popups, layer toggles, fit-to-route, risk legend |
| Heatmap | deck.gl corridor heatmap over real forecast samples, with honest handling of missing data |
| Timeline | 0–48 hour slider with play/pause, hourly steps and 0/12/24/36/48 h markers; never alters the recommendation |
| States | Distinct, actionable UI for 13 loading, empty, partial and error conditions |

---

## Technology stack

**Frontend** — React 19, Vite, TypeScript, Tailwind CSS, shadcn-style components
on Radix primitives, Lucide icons, MapLibre GL JS, deck.gl, TanStack Query,
React Hook Form + Zod.

**Backend** — Python 3.13, Django 5, Django REST Framework, httpx.

**Data** — TomTom Routing and Search APIs, Open-Meteo forecasts, OpenFreeMap
tiles, OpenStreetMap data.

**Testing** — pytest + pytest-django + respx, Vitest + Testing Library,
Playwright.

**Tooling** — Docker Compose, GitHub Actions, ruff, oxlint.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React + TypeScript]
        MAP[MapLibre GL JS]
        DECK[deck.gl heatmap]
        UI --> MAP
        MAP -. shared WebGL context .- DECK
    end

    subgraph API[Django REST API]
        V[Views and validation]
        P[Trip planner]
        R[Routing provider]
        C[Checkpoint sampler]
        W[Weather service]
        K[Risk engine]
        S[Summary and ranking]
        V --> P
        P --> R --> C
        P --> W
        P --> K --> S
    end

    subgraph External
        TT[TomTom]
        OM[Open-Meteo]
        OFM[OpenFreeMap]
    end

    UI -->|/api/v1| V
    R --> TT
    W --> OM
    MAP --> OFM
```

Provider credentials live only on the server; the browser never calls TomTom or
Open-Meteo directly.

The risk engine is pure: no Django, no I/O, no clock access. That is what makes
it exhaustively testable and the reason it is the best-covered part of the
system.

Full decisions, assumptions and trade-offs: **[docs/architecture.md](docs/architecture.md)**.

---

## Repository structure

```
routeguard-spotter/
├── backend/
│   ├── apps/
│   │   ├── routing/        # providers, domain types, checkpoint sampling
│   │   ├── weather/        # Open-Meteo client, unit conversion, corridor grid
│   │   ├── risk/           # risk engine, summaries, recommendation
│   │   └── trips/          # orchestration, serializers, presenters, views
│   ├── common/             # errors, geospatial maths, HTTP client, caching
│   ├── config/             # settings (base/dev/prod/test), URLs, WSGI
│   └── tests/              # unit, integration, fixtures, opt-in live
├── frontend/
│   └── src/
│       ├── app/            # shell, providers, session state
│       ├── components/     # ui primitives, layout
│       ├── features/       # trip-planner, route-comparison, map, weather, timeline
│       ├── hooks/ services/ types/ utils/ styles/ tests/
├── e2e/                    # Playwright specs and recorded fixtures
├── docs/architecture.md
├── .github/workflows/ci.yml
├── compose.yaml
└── .env.example
```

---

## Running locally

### With Docker (recommended)

```bash
cp .env.example .env          # optional: add TOMTOM_API_KEY
docker compose up --build
```

| | |
| --- | --- |
| Frontend | <http://localhost:5173> |
| Backend | <http://localhost:8000> |
| Health | <http://localhost:8000/api/v1/health/> |

### Without Docker

**Backend**

```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate        # Windows (Git Bash)
# source .venv/bin/activate          # macOS / Linux
pip install -r requirements-dev.txt

cp ../.env.example .env              # then set TOMTOM_API_KEY
python manage.py runserver 8000
```

**Frontend** (in a second terminal)

```bash
cd frontend
npm install
npm run dev
```

Vite proxies `/api` to `http://localhost:8000`, so the browser stays on one
origin and no CORS preflight is needed.

### Running without a TomTom key

Routing and geocoding require a key. To explore the UI without one, set
`ROUTING_PROVIDER=fixture` in `backend/.env`. The backend then serves recorded
development fixtures for routing and geocoding — **weather stays live** — and
both the API response (`meta.routingIsLive: false`) and the header status pill
label the results as fixtures rather than live data.

Fixture corridors cover Chicago ↔ Indianapolis, Dallas ↔ Houston and
New York ↔ Washington DC.

### Live provider verification

Run the opt-in live suite with a real key in `backend/.env`:

```sh
cd backend && ./.venv/Scripts/python -m pytest -m live
```

This is the only evidence of external API compatibility; the rest of the suite
proves RouteGuard's own logic against deterministic fixtures.

Last executed 2026-12-13 against live TomTom and Open-Meteo — 6 passed. Three
distinct truck alternatives were returned for every assessment journey, with
`travelMode=truck`, `vehicleCommercial=true` and a gross weight of 33,566 kg
(42,000 lb cargo plus the documented 32,000 lb tare):

| Journey | Routes | Distances / durations |
| --- | --- | --- |
| Chicago → Indianapolis | 3 | 191.6 mi / 3.27 h · 222.3 mi / 4.07 h · 218.4 mi / 4.14 h |
| Dallas → Houston | 3 | 238.6 mi / 3.36 h · 274.2 mi / 4.33 h · 241.4 mi / 3.37 h |
| New York → Washington DC | 3 | 241.7 mi / 4.43 h · 252.6 mi / 4.81 h · 301.6 mi / 5.24 h |

Checkpoint weather coverage was 1.0 on every route, with zero unknown miles.
Figures are a point-in-time record: live traffic moves distances and durations
between runs.

---

## Environment variables

Copy `.env.example`. Only `VITE_*` variables ever reach the browser.

| Variable | Side | Default | Purpose |
| --- | --- | --- | --- |
| `TOMTOM_API_KEY` | backend | — | Routing and geocoding. Free tier at [developer.tomtom.com](https://developer.tomtom.com) |
| `ROUTING_PROVIDER` | backend | `tomtom` | `tomtom`, or `fixture` for recorded development data |
| `DJANGO_SECRET_KEY` | backend | dev placeholder | Must be set in production |
| `DJANGO_DEBUG` | backend | `False` | |
| `DJANGO_ALLOWED_HOSTS` | backend | `localhost,127.0.0.1` | Comma separated |
| `CORS_ALLOWED_ORIGINS` | backend | `http://localhost:5173` | Comma separated |
| `PROVIDER_TIMEOUT_SECONDS` | backend | `12` | External request timeout |
| `PROVIDER_MAX_RETRIES` | backend | `2` | Bounded retries with backoff |
| `WEATHER_MAX_CONCURRENCY` | backend | `4` | Forecast batch thread pool |
| `WEATHER_BATCH_SIZE` | backend | `50` | Coordinates per forecast request |
| `CACHE_TTL_SECONDS` | backend | `900` | Forecast cache lifetime |
| `FORECAST_HORIZON_HOURS` | backend | `120` | Maximum departure lead time |
| `HEATMAP_MAX_SAMPLES` | backend | `180` | Corridor grid budget |
| `MAX_CHECKPOINTS_PER_ROUTE` | backend | `160` | Guard against very long trips |
| `VITE_API_BASE_URL` | frontend | `/api/v1` | |
| `VITE_MAP_STYLE_URL` | frontend | OpenFreeMap Liberty | |

**No provider key belongs in the frontend.** Geocoding is proxied through the
backend precisely so the key stays server-side.

---

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/health/` | Liveness and provider configuration (never the key itself) |
| `GET` | `/api/v1/geocode/?q=` | Address autocomplete candidates |
| `POST` | `/api/v1/trips/plan/` | Compare, score and rank routes |
| `POST` | `/api/v1/weather/corridor/` | Bounded forecast grid for the heatmap and slider |

Errors use a consistent envelope and a specific code, so the UI can render an
actionable state rather than a generic failure:

```json
{ "error": { "code": "no_route_available", "message": "..." } }
```

`invalid_input` (400) · `rate_limited` (429) · `no_route_available` (422) ·
`geocoding_failed` (422) · `insufficient_forecast_coverage` (422) ·
`routing_provider_error` (502) · `weather_provider_error` (502) ·
`provider_not_configured` (503)

Stack traces, provider URLs and credentials are never returned to the client.

---

## Risk rules

Weather is classified at each checkpoint, at that checkpoint's arrival time.

| Condition | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| Wind | < 25 mph | 25–34 | 35–44 | 45–54 | ≥ 55 |
| Rain | < 0.10 in/hr | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | > 1.00 |
| Snow | < 0.5 in/hr | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | > 3.0 |

### Load-specific rules

- Wind ≥ 55 mph → **No Travel**, any load
- Wind 45–54 mph **and** load > 30,000 lb → **No Travel**
- Wind 35–44 mph **and** load > 40,000 lb → **Severe**

### Documented boundary assumptions

The bands above share their endpoints, so RouteGuard applies two rules:

1. **A shared endpoint resolves to the higher adjacent band** — rain of exactly
   0.25 in/hr is High.
2. **No Travel boundaries are preserved exactly as written** — wind is `>= 55`,
   rain is `> 1.00`, snow is `> 3.0`. Since the rain and snow boundaries are
   strict, exactly 1.00 in/hr of rain and exactly 3.0 in/hr of snow are Severe.

Bands are therefore continuous half-open intervals, which also settles decimal
readings: 34.5 mph is Moderate, because Moderate is `[25, 35)`. Measurements are
never rounded before classification. Band comparisons carry a `1e-9` tolerance
so that unit conversion cannot push an exact threshold value into the wrong band
(6.35 mm/hr is exactly 0.25 in/hr, but evaluates to `0.24999999999999997`).

Wind, rain, snow and the load rules are evaluated **independently**, and the
**highest** applicable risk becomes the checkpoint's classification. Each
checkpoint carries an explanation such as:

> Severe risk because wind speed is 39 mph and the load is 45,000 lb.

**Missing weather is never Low.** A checkpoint with no forecast is reported as
unknown, contributes to `unknownMiles` rather than any risk bucket, and
suppresses any claim that a route is clear.

---

## Recommendation algorithm

Routes are ranked by a strict **lexicographic** comparison — not a weighted
score, which would let a large time saving buy off severe-weather exposure:

1. Fewest **Severe** miles
2. Fewest **High** miles
3. Lowest distance-weighted **average risk**
4. Shortest **travel time**

Routes containing No Travel miles are excluded from recommendation but still
shown, flagged. If *every* route is prohibited, nothing is recommended and the
driver is told to delay or reconsider.

**Segment attribution.** Each checkpoint-to-checkpoint segment takes the
*higher* risk of its two bounding checkpoints. Segment lengths come from real
cumulative distances along the route, so the final partial segment is counted at
its true length and the bucket miles always sum to the route distance.
Checkpoint counts are never multiplied by the interval.

**Explanations are generated**, never hardcoded — computed from the real
difference between the winner and the best alternative it beat:

> Recommended because this route avoids 12 miles of severe weather despite
> taking 8 minutes longer.

---

## Weather sampling

Source units are verified from Open-Meteo's own `hourly_units` block and
converted in tested code: wind `km/h → mph`, rain `mm → in`, snow `cm → in`,
temperature `°C → °F`. The hourly series is a **one-hour accumulation**, so
mm and cm convert directly to inches *per hour* with no time scaling — an
assumption asserted in the unit tests.

A checkpoint's arrival time resolves to the forecast hour it falls **inside**
(11:45 uses the 11:00 bucket), because precipitation is accumulated over the
preceding hour.

Performance: batched multi-coordinate requests, deduplication onto a ~1.1 km
cache grid, per-point caching with request coalescing, a bounded thread pool,
timeouts, bounded retries with backoff, explicit rate-limit handling and
retrieval-time tracking.

---

## Forecast visualization

The corridor grid is a **ribbon**: evenly spaced points along the route spine
plus lateral offsets. Even spacing matters — sampling raw provider vertices
would crowd points at interchanges and imply intensity where there is only
geometry detail.

The deck.gl layer uses `aggregation: "MEAN"` so colour reflects the forecast
value rather than sample density, with a fixed colour domain tied to the risk
bands so the legend stays meaningful and playback does not shimmer. Cells with
no forecast are omitted rather than weighted zero. Alpha rises with risk, so
roads and route lines stay readable where the weather is fine.

The **timeline is a preview on an absolute clock** and is deliberately decoupled
from the plan: scrubbing or playing never re-plans the trip, changes the
departure time or alters the recommendation — which remains tied to each
checkpoint's own arrival time. The UI states this. All 49 hours are downloaded
once, so changing timestep is a single array index: no fetch, no layer rebuild.

---

## Testing

```bash
# Backend — run from the repository root
cd backend && python -m pytest
python -m pytest -m live                     # opt-in: hits real providers

# Frontend — start in a new terminal at the repository root
cd frontend && npm run test:run
npm run typecheck
npm run lint
npm run build

# End-to-end — start at the repository root
cd e2e && npx playwright test --project=e2e --project=responsive
npx playwright test --project=live          # needs a running backend
npx playwright test --project=screenshots   # visual QA captures
```

Backend coverage includes the assessment's wind/load table verbatim, decimal and
precipitation boundaries, combined risk, missing data, unit conversions,
checkpoint spacing at all three intervals, partial final segments, checkpoint
ETAs, time zones, departure validation, recommendation tie-breaking, No Travel
handling, all-routes-prohibited and route distance totals.

**Fixture tests prove application behaviour, not third-party API compatibility.**
Only the `live` suites touch real providers, and they are excluded from the
default run and from CI.

CI (`.github/workflows/ci.yml`) runs backend lint and tests, frontend lint,
TypeScript, unit tests and production build, then the fixture-backed E2E suites.
## Production deployment

Two Vercel projects follow `main` in the same repository.

| Project | Root | Production configuration |
| --- | --- | --- |
| routeguard-spotter | `frontend` (Vite) | `VITE_API_BASE_URL=https://routeguard-spotter-api.vercel.app/api/v1` |
| routeguard-spotter-api | `backend` (Django) | `DJANGO_SETTINGS_MODULE=config.settings.prod`, `DJANGO_ALLOWED_HOSTS=routeguard-spotter-api.vercel.app`, `CORS_ALLOWED_ORIGINS=https://routeguard-spotter.vercel.app` |

Set `TOMTOM_API_KEY` and a unique `DJANGO_SECRET_KEY` as backend secrets only. Keep `ROUTING_PROVIDER=tomtom` for live routing. After a change, redeploy the affected project and verify the example trip above. The health endpoint confirms configuration, while a real trip checks provider access.

---

## Performance decisions

- The MapLibre instance is created **once** and never recreated; data flows into
  existing GeoJSON sources.
- All routes share one source and all checkpoints another, styled by data-driven
  expressions — selecting a route updates paint properties, not the layer list.
- deck.gl attaches as a single `MapboxOverlay` sharing the map's WebGL context
  instead of stacking a second canvas.
- The corridor forecast is fetched once per plan and held in the query cache;
  the slider indexes into it.
- The corridor payload is columnar, keeping ~180 points × 49 hours small.
- Route arrays are memoized so unrelated state changes do not rewrite map
  sources; cumulative distances are cached per route.
- Autocomplete is debounced and cached by query string.
- Map and visualization libraries are split into their own bundle chunks.
- Listeners, popups, overlays and timers are cleaned up on unmount; playback
  pauses when the weather layer is hidden.
- Camera movement respects `prefers-reduced-motion`.

---

## Known limitations

- **Development route fixtures are car-profile geometry** from the public OSRM
  demo server — real OpenStreetMap roads, but not truck routing. They are
  opt-in and always labelled as fixtures in the API and the UI.
- **Adverse-weather risk banding has not been observed on live data.** Live
  verification ran on a calm forecast, so every live checkpoint classified as
  Low. The Moderate through No Travel bands are covered by unit tests and by
  the adverse-weather E2E fixture, whose risk levels are generated by the real
  risk engine — but no live forecast has yet exercised them end to end.
- **3D assets are staged but inactive.** The truck GLB and its manifest sit in
  `frontend/public/assets/models/truck/` and are referenced by no code; no 3D
  dependency is installed. See the asset notes below.
- Where a provider offers fewer than three genuinely distinct truck routes,
  RouteGuard says so rather than padding the list.
- Segment travel times are only as granular as the provider's legs.
- The forecast horizon is capped at 120 hours.
- The cache is in-process; multiple workers each keep their own.
- **Docker images build successfully, but `docker compose up` was not run to
  completion** — the Docker daemon was not running on the development machine
  during live verification, so `docker compose config` validates the stack but
  nothing has been started through it. The compose stack is therefore
  configuration-verified, not runtime-verified; both services have been run
  directly without Docker.

---

## Attribution

- Map tiles © [OpenFreeMap](https://openfreemap.org) and
  [OpenMapTiles](https://openmaptiles.org)
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors
- Weather forecasts from [Open-Meteo](https://open-meteo.com) (CC BY 4.0)
- Routing and geocoding from [TomTom](https://developer.tomtom.com)
- Development route fixtures recorded from the
  [OSRM](http://project-osrm.org) public demo server

Map attribution is preserved and visible in the application at all times.
