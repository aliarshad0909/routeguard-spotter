# RouteGuard

Weather-aware route planning for truck dispatch.

RouteGuard compares real truck-legal routes between two points, samples the
weather forecast along each one at the time a driver would actually arrive
there, scores the exposure, and recommends the route carrying the least severe
weather — not simply the fastest one.

It is built for dispatchers and fleet operators who have to decide whether to
release a truck now, re-route it, or hold it until a front passes.

| | |
| --- | --- |
| **Live application** | https://routeguard-spotter.vercel.app/ |
| **API health** | https://routeguard-spotter-api.vercel.app/api/v1/health/ |
| **Developer** | Ali Arshad |
| **For dispatchers** | [docs/CUSTOMER_USE_CASE.md](docs/CUSTOMER_USE_CASE.md) |
| **Engineering notes** | [docs/architecture.md](docs/architecture.md) |

Built for the Spotter Full Stack Developer assessment. Travel times, available
alternatives and weather vary between runs. RouteGuard applies the risk rules
supplied in that brief; it does not establish that a road is safe to travel.

---

## Contents

- [Product preview](#product-preview)
- [The problem this solves](#the-problem-this-solves)
- [Features](#features)
- [Technology](#technology)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Installation](#installation)
- [Environment variables](#environment-variables)
- [API](#api)
- [Weather and risk calculation](#weather-and-risk-calculation)
- [Recommendation algorithm](#recommendation-algorithm)
- [Performance decisions](#performance-decisions)
- [Testing](#testing)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Future improvements](#future-improvements)
- [Attribution](#attribution)

---

## Product preview

**Trip planner and route comparison** — three live truck routes, ranked, with
the reason the winner was chosen.

![Trip planner](docs/screenshots/01-trip-planner.png)

**Route comparison** — distance, duration and the risk breakdown per route.

![Route comparison](docs/screenshots/02-route-comparison.png)

**Weather heatmap** — forecast conditions across the corridor, with a 48-hour
preview slider.

![Weather heatmap](docs/screenshots/03-weather-heatmap.png)

**Checkpoint detail** — the forecast at one checkpoint, at that checkpoint's
own estimated arrival time, with the sentence explaining its risk band.

![Checkpoint detail](docs/screenshots/04-checkpoint-details.png)

**3D trip simulation (optional)** — the truck driven along the selected route.

![Trip simulation](docs/screenshots/05-trip-simulation.png)

**Mobile** — the planner collapses into a bottom sheet so the map stays usable.

![Mobile](docs/screenshots/06-mobile-experience.png)

---

## The problem this solves

A dispatcher releasing a loaded truck is making a weather bet with incomplete
information. The difficulty is not reading a forecast — it is that:

- **The forecast that matters is the one at arrival, not departure.** A storm
  over Indianapolis at 9 a.m. is irrelevant to a truck arriving at 2 p.m.
  Weather has to be sampled against each point's own ETA.
- **Risk is not uniform along a route.** A route can be clear for 180 miles and
  carry 25 miles of high wind. Total journey time hides that.
- **Cargo weight changes the answer.** A 47 mph crosswind is manageable for a
  light load and a No-Travel condition for a heavy one. The same road is
  eligible for one truck and prohibited for another.
- **The fastest route is often not the right one.** Choosing well means
  comparing weather exposure first and travel time last.
- **Consistency matters.** Two dispatchers looking at the same forecast should
  reach the same decision.

RouteGuard makes that comparison explicit and repeatable.

---

## Features

Everything listed here is implemented and covered by tests.

**Trip planning**
- Origin and destination autocomplete backed by live TomTom geocoding, with
  full keyboard navigation
- Swap origin and destination
- Departure date and time, entered and shown in the browser's time zone and
  converted to UTC for the API
- Cargo weight (the gross weight sent to the router adds a documented
  32,000 lb tare)
- Checkpoint sampling interval of 10, 25 or 50 miles
- Client and server validation with field-level messages

**Routing**
- Up to three genuinely distinct truck-legal routes from TomTom, using the
  truck profile with commercial-vehicle and gross-weight parameters
- Real road geometry, distances, durations and arrival times
- Checkpoints placed by walking the real polyline, with a correctly measured
  partial final segment
- Where fewer than three distinct routes exist, RouteGuard reports how many it
  found rather than padding the list

**Weather**
- Live Open-Meteo forecasts, batched across every checkpoint of every route
- Each checkpoint evaluated at **its own estimated arrival time**
- Conversion to mph and inches per hour
- Missing data reported as unknown — never as calm
- Per-point caching on a ~1.1 km grid, bounded concurrency, timeouts, bounded
  retries, and a distinct rate-limited error

**Risk and recommendation**
- Wind, rain and snow scored independently; the highest band wins
- Cargo-weight overrides applied as a floor, never a cap
- Strict lexicographic ranking (severe miles → high miles → average risk →
  duration)
- Routes containing No-Travel conditions are excluded from recommendation but
  still shown, flagged
- The explanation is generated from the real difference between the winner and
  the runner-up

**Map**
- All three routes with selection, plus checkpoint markers coloured by risk
- Custom SVG origin and destination pins, weather glyphs and severe-weather
  warnings, decluttered by MapLibre's collision detection
- deck.gl weather heatmap across the route corridor
- 0–48 hour forecast preview slider with playback
- Layer toggles, zoom, fit-to-routes and reset view

**Optional 3D trip simulation**
- The supplied truck model driven along the selected route
- Play, pause, restart, four playback speeds, optional follow camera
- Journey panel: progress, distance travelled and remaining, simulated time,
  current weather risk, next checkpoint, planned arrival
- Loaded only on request; the 2D map is the default and never downloads the 3D
  bundle unless asked

---

## Technology

| Layer | Choice | Why |
| --- | --- | --- |
| API | **Django 5.2 + DRF** | Serializers give declarative request validation and consistent error shapes, which matters when every field is a safety input. |
| HTTP client | **httpx** | Timeouts, connection pooling and a clean retry seam for both providers. |
| Routing | **TomTom** | One of the few APIs exposing a genuine truck profile — commercial-vehicle flags and gross weight, which drive bridge, tunnel and road-class restrictions. |
| Weather | **Open-Meteo** | Hourly forecasts, no key required, and multi-coordinate batching so a whole corridor is a handful of requests. |
| UI | **React 19 + TypeScript** | The risk domain has many narrow union types; the compiler carries them end to end. |
| Build | **Vite** | Fast dev server, and code splitting is what keeps three.js out of the default bundle. |
| Data layer | **TanStack Query** | Request deduplication and caching without hand-written state machines. |
| Forms | **React Hook Form + Zod** | One schema both validates and types the form. |
| Styling | **Tailwind 4 + Radix primitives** | Design tokens in one place; accessible primitives rather than re-implementing combobox and switch semantics. |
| Map | **MapLibre GL JS** | Open source, no token, and custom layers that share its WebGL context. |
| Overlay | **deck.gl** | GPU heatmap attached as a single `MapboxOverlay` rather than a second canvas. |
| 3D | **three.js** | Rendered through a MapLibre custom layer, dynamically imported. |
| Tests | **pytest, Vitest, Playwright** | Unit, component and real-browser coverage including WebGL. |
| Hosting | **Vercel** | Both projects deploy from `main`. |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser - React 19 + TypeScript"]
        UI[Trip planner UI]
        Q[TanStack Query cache]
        MAP[MapLibre GL JS]
        DECK[deck.gl heatmap]
        SIM[three.js simulation - lazy]
        UI --> Q
        UI --> MAP
        MAP -. shared WebGL context .- DECK
        MAP -. shared WebGL context .- SIM
    end

    subgraph API["Django REST API - Vercel"]
        V[Views and serializers]
        P[Trip planner orchestrator]
        R[Routing service]
        C[Checkpoint sampler]
        W[Weather service]
        K[Risk engine - pure functions]
        S[Summary and recommendation]
        CACHE[(In-process cache)]
        V --> P
        P --> R --> C
        P --> W
        P --> K --> S
        R --- CACHE
        W --- CACHE
    end

    subgraph External["External providers"]
        TT[TomTom Routing and Search]
        OM[Open-Meteo Forecast]
        OFM[OpenFreeMap basemap tiles]
    end

    Q -->|HTTPS /api/v1| V
    R --> TT
    W --> OM
    MAP --> OFM
```

The browser never calls TomTom or Open-Meteo directly, so no provider
credential exists in frontend code or in the shipped bundle.

A single `POST /api/v1/trips/plan/` performs the whole comparison: validate →
route → sample checkpoints → batch-fetch weather → classify risk → aggregate →
rank → present.

---

## Project structure

```
routeguard-spotter/
├── backend/                  Django REST API
│   ├── apps/
│   │   ├── risk/             Risk engine, summaries, recommendation
│   │   │   ├── engine.py         Pure classification - no Django, no I/O, no clock
│   │   │   ├── summary.py        Segment attribution, distance-weighted totals
│   │   │   └── recommendation.py Lexicographic ranking and explanation
│   │   ├── routing/          TomTom provider, checkpoint sampling, geocoding
│   │   ├── weather/          Open-Meteo provider, corridor grid
│   │   └── trips/            Orchestration, serializers, presenters
│   ├── common/               Geometry, caching, HTTP, log redaction
│   ├── config/               Settings, URLs, WSGI
│   └── tests/                unit | integration | fixtures | opt-in live
├── frontend/                 React + TypeScript client
│   ├── public/assets/
│   │   ├── icons/            Custom SVG markers, weather and warning glyphs
│   │   └── models/truck/     GLB, baked shadow texture, manifest
│   └── src/
│       ├── app/              Providers, trip context, layout
│       ├── features/
│       │   ├── trip-planner/     Form and location autocomplete
│       │   ├── route-comparison/ Ranked route cards and risk bars
│       │   ├── map/              MapLibre instance, layers, icons, popup
│       │   ├── weather/          deck.gl heatmap
│       │   ├── timeline/         48-hour forecast preview
│       │   └── simulation/       Optional 3D trip simulation
│       ├── services/         API client
│       └── utils/            Formatting, risk styles, route positions
├── e2e/                      Playwright: functional, responsive, simulation, live
├── assets-src/truck/         3D source and renders (never served)
├── docs/                     Architecture, customer use case, screenshots
└── compose.yaml              Local container stack
```

---

## Installation

### Prerequisites

- Python 3.13+
- Node.js 20+
- A free [TomTom API key](https://developer.tomtom.com) for routing and
  geocoding. Open-Meteo needs no key.

### Clone

```sh
git clone https://github.com/aliarshad0909/routeguard-spotter.git
cd routeguard-spotter
```

### Backend

```sh
cd backend
python -m venv .venv
```

Activate it — Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

macOS or Linux:

```sh
source .venv/bin/activate
```

Then install and configure:

```sh
pip install -r requirements.txt -r requirements-dev.txt
```

Copy the environment template — Windows:

```powershell
copy ..\.env.example .env
```

macOS or Linux:

```sh
cp ../.env.example .env
```

Put your key in `backend/.env`:

```
TOMTOM_API_KEY=your-key-here
```

Run it:

```sh
python manage.py runserver 8000
```

`backend/.env` is gitignored. Never put a real key in `.env.example` — that
file is tracked.

### Frontend

```sh
cd frontend
npm install
npm run dev
```

The app is at http://localhost:5173. Vite proxies `/api` to
`http://localhost:8000`, so the browser stays on one origin in development and
no CORS preflight is needed.

### Docker Compose

```sh
docker compose config        # validate the stack
docker compose up --build
```

Frontend on http://localhost:8080, backend on http://localhost:8000.

### Production build

```sh
cd frontend
npm run build                # emits dist/
```

### Running without a TomTom key

Set `ROUTING_PROVIDER=fixture` in `backend/.env` to serve recorded development
routes. **Weather stays live.** Both `meta.routingIsLive: false` and the header
status pill label the result as fixture data rather than live routing. Fixture
corridors cover Chicago ↔ Indianapolis, Dallas ↔ Houston and
New York ↔ Washington DC.

---

## Environment variables

Copy `.env.example`. Only `VITE_*` variables ever reach the browser.

### Backend

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `TOMTOM_API_KEY` | Yes | — | Routing and geocoding. Without it the API returns a configuration error rather than silently falling back to fixtures. |
| `DJANGO_SECRET_KEY` | In production | insecure dev key | Django signing key. |
| `DJANGO_DEBUG` | No | `False` | Must be `False` in production. |
| `DJANGO_ALLOWED_HOSTS` | In production | `localhost,127.0.0.1` | Comma-separated hostnames. |
| `CORS_ALLOWED_ORIGINS` | In production | `http://localhost:5173` | Origins allowed to call the API. |
| `ROUTING_PROVIDER` | No | `tomtom` | `tomtom`, or `fixture` for recorded development data. |
| `PROVIDER_TIMEOUT_SECONDS` | No | `12` | Upstream request timeout. |
| `WEATHER_MAX_CONCURRENCY` | No | `4` | Thread-pool size for forecast batches. |
| `CACHE_TTL_SECONDS` | No | `900` | Forecast cache lifetime. |
| `LOG_LEVEL` | No | `INFO` | Application log level. |
| `LOG_LEVEL_HTTPX` | No | `WARNING` | Upstream request logging. Credentials are redacted at any level. |

### Frontend

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | In production | `/api/v1` | API base. Must be absolute when the API is on another domain, as it is on Vercel. |
| `VITE_MAP_STYLE_URL` | No | OpenFreeMap Liberty | Basemap style. |

---

## API

Base URL `/api/v1`. All responses are camelCase JSON.

### `GET /health/`

```json
{
  "status": "ok",
  "service": "routeguard-api",
  "version": "1.0.0",
  "providers": {
    "routing": "tomtom",
    "routingConfigured": true,
    "weather": "open-meteo"
  }
}
```

### `GET /geocode/?q=Chicago`

```json
{
  "results": [
    { "label": "Chicago, IL", "longitude": -87.62979, "latitude": 41.87811 }
  ],
  "meta": { "provider": "tomtom", "isLive": true }
}
```

### `POST /trips/plan/`

Request:

```json
{
  "origin":      { "label": "Chicago, IL",      "longitude": -87.6298, "latitude": 41.8781 },
  "destination": { "label": "Indianapolis, IN", "longitude": -86.1581, "latitude": 39.7684 },
  "departureTimeUtc": "2026-12-13T20:00:00Z",
  "loadWeightLb": 42000,
  "checkpointIntervalMiles": 25
}
```

Response, abridged to one route and one checkpoint:

```json
{
  "routes": [
    {
      "id": "route-1",
      "label": "via I-65 S",
      "color": "#1D4ED8",
      "geometry": { "type": "LineString", "coordinates": [[-87.62978, 41.8781]] },
      "distanceMiles": 191.6,
      "durationSeconds": 11592,
      "departureTime": "2026-12-13T20:00:00Z",
      "arrivalTime": "2026-12-13T23:13:12Z",
      "effectiveIntervalMiles": 25,
      "checkpoints": [
        {
          "index": 1,
          "longitude": -87.4411,
          "latitude": 41.61051,
          "distanceMiles": 25.0,
          "elapsedSeconds": 1539,
          "arrivalTime": "2026-12-13T20:25:39Z",
          "bearing": 92.2,
          "isOrigin": false,
          "isDestination": false,
          "weather": {
            "windMph": 15.7, "windDirectionDeg": 190.0,
            "rainInHr": 0.0, "snowInHr": 0.0,
            "temperatureF": 54.7, "weatherCode": 0
          },
          "forecastTime": "2026-12-13T20:00:00Z",
          "weatherAvailable": true,
          "risk": "low",
          "riskLabel": "Low",
          "riskExplanation": "Low risk because wind speed is 15.7 mph, rainfall is 0 in/hr and snowfall is 0 in/hr."
        }
      ],
      "summary": {
        "totalMiles": 191.6, "lowMiles": 191.6, "moderateMiles": 0.0,
        "highMiles": 0.0, "severeMiles": 0.0, "noTravelMiles": 0.0,
        "unknownMiles": 0.0, "averageRisk": 0.0,
        "maxRisk": "low", "maxRiskLabel": "Low",
        "weatherCoverage": 1.0, "hasCompleteWeather": true
      },
      "recommended": true,
      "travelAllowed": true
    }
  ],
  "recommendation": {
    "recommendedRouteId": "route-1",
    "ranking": ["route-1", "route-3", "route-2"],
    "explanation": "Recommended because this route is 49 minutes faster with no additional severe or high-risk weather.",
    "allRoutesProhibited": false
  },
  "warnings": [],
  "meta": {
    "routingProvider": "tomtom", "routingIsLive": true,
    "weatherProvider": "open-meteo",
    "weatherRetrievedAt": "2026-12-13T19:41:02Z",
    "routeCount": 3, "computeMs": 1829
  }
}
```

**Validation.** Departure must fall inside the forecast horizon, origin and
destination must differ, load weight must be within legal limits, and the
checkpoint interval must be one of the supported values.

**Errors** use a consistent envelope and never leak a stack trace:

```json
{
  "error": {
    "code": "invalid_input",
    "message": "Please correct the highlighted fields.",
    "details": { "loadWeightLb": ["This field is required."] }
  }
}
```

Codes include `invalid_input`, `no_route_available`, `provider_unavailable`,
`rate_limited` and `weather_provider_error`.

### `POST /weather/corridor/`

Takes `coordinates` (a list of `[lon, lat]` pairs), `referenceTimeUtc`, and
optional `loadWeightLb` and `hours`. Returns a **columnar** payload — one array
of points, one of hour stamps, and parallel value matrices — so roughly
180 points × 49 hours is a few hundred kilobytes rather than tens of thousands
of JSON objects.

---

## Weather and risk calculation

### Thresholds

| Condition | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| Wind (mph) | < 25 | 25–34 | 35–44 | 45–54 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | > 3.0 |

Wind, rain and snow are evaluated **independently** and the highest band wins.

### Documented boundary decisions

The published bands share endpoints (rain `0.10–0.25` Moderate and `0.25–0.50`
High), so two rules resolve the ambiguity:

1. **A shared endpoint resolves to the higher adjacent band.** Rain of exactly
   0.25 in/hr is High. Bands are therefore continuous half-open intervals,
   which also settles decimals: 34.5 mph is Moderate, because Moderate is
   `[25, 35)`.
2. **No-Travel boundaries are preserved exactly as written.** Wind is `>= 55`,
   rain is `> 1.00`, snow is `> 3.0`. Because the rain and snow No-Travel
   boundaries are strict, exactly 1.00 in/hr and exactly 3.0 in/hr remain
   Severe.

**Floating-point tolerance.** 6.35 mm/hr is exactly 0.25 in/hr, but `6.35 / 25.4`
evaluates to `0.24999999999999997`, which would classify as Moderate instead of
High. Band comparisons therefore use a `1e-9` tolerance — far below forecast
precision, so it only ever absorbs representation error. A test caught this;
inspection did not.

### Cargo weight rules

Applied as a **floor**, never a cap:

| Condition | Result |
| --- | --- |
| Wind ≥ 55 mph, any load | No Travel |
| Wind 45–54 mph **and** load > 30,000 lb | No Travel |
| Wind 35–44 mph **and** load > 40,000 lb | Severe |

The dispatcher enters **cargo** weight. The router is sent **gross** vehicle
weight, because that is what determines bridge, tunnel and road-class
restrictions; RouteGuard adds a documented 32,000 lb tare (tractor plus 53 ft
dry van). The risk engine uses the cargo weight as entered.

### Checkpoints, ETAs and weather matching

- Checkpoints are placed by walking the provider's **real polyline**, never by
  interpolating a straight line between endpoints.
- Travel time uses provider **segment-level** times where available; only
  within the leg containing the target is time interpolated by distance. Where
  a provider returns a single leg — common for point-to-point truck routing —
  this degrades to distance-weighted interpolation, a documented approximation
  that assumes uniform average speed within the leg.
- Each checkpoint's forecast is resolved at **its own arrival time**.
- Open-Meteo returns km/h and millimetres; RouteGuard converts to mph and
  inches per hour.
- Each **segment** between two checkpoints takes the **higher** of its two
  bounding risks — the conservative choice. Segment lengths come from real
  cumulative distances, so the final partial segment counts at its true length
  and bucket miles always sum to the route distance.
- Average risk is **distance-weighted**, so a short stretch of bad weather
  cannot be outweighed by a long calm one simply by counting checkpoints.
- A segment whose bounding checkpoints are both uncovered contributes to
  `unknownMiles`, never to a risk bucket. **Missing weather is never Low.**

---

## Recommendation algorithm

A strict **lexicographic** comparison. Each criterion is only a tiebreak for
the one above it; a later criterion can never outweigh an earlier one:

1. Fewest **Severe** miles
2. Fewest **High** miles
3. Lowest **distance-weighted average risk**
4. Shortest **travel time**

Routes containing any No-Travel miles are excluded from recommendation but
still shown, flagged. If every route is prohibited, nothing is recommended and
the UI says to delay.

### Worked example

| Route | Distance | Duration | Severe mi | High mi | Avg risk |
| --- | --- | --- | --- | --- | --- |
| A | 192 mi | 3h 18m | 15 | 25 | 0.94 |
| B | 218 mi | 4h 05m | 0 | 10 | 0.41 |
| C | 222 mi | 4h 12m | 0 | 5 | 0.33 |

Criterion 1 eliminates A: it carries 15 severe miles against zero for B and C,
and no amount of time saved can buy that back. B and C tie at zero, so
criterion 2 decides: C has 5 high miles against B's 10. **C wins** — the
longest and slowest route — because it is the only one that minimises exposure
at every level that matters before speed is considered.

This is exactly why a weighted score was rejected. A weighted model would let a
54-minute advantage offset 15 miles of severe weather, which is the trade the
brief forbids.

Comparison tolerances are deliberately coarse-grained only *within* a
criterion — severe and high miles round to 0.1 mi and duration to the nearest
minute, so floating-point noise cannot flip an otherwise exact tie. They never
let one criterion override another, because each is compared in sequence.

---

## Performance decisions

- **Batched weather.** Open-Meteo accepts comma-separated coordinate lists, so
  every checkpoint on every route is fetched in a handful of requests.
- **Deduplication and caching.** Coordinates snap to a ~1.1 km grid — finer
  than any operational forecast cell — collapsing nearby checkpoints onto one
  cache key. Concurrent callers for the same key compute once.
- **Bounded concurrency**, timeouts, and bounded retries with backoff.
- **Even corridor sampling.** The heatmap grid is a ribbon of evenly spaced
  points: sampling raw provider vertices would crowd points at interchanges and
  imply weather intensity where there is only geometry detail.
- **Columnar corridor payload.** Changing the forecast hour is one array index
  — no fetch, no layer rebuild.
- **One map instance, shared sources.** Routes and checkpoints flow into
  existing GeoJSON sources; selecting a route updates paint properties rather
  than adding or removing layers.
- **One WebGL context.** deck.gl attaches as a `MapboxOverlay` and the 3D truck
  as a MapLibre custom layer. Neither stacks a second canvas.
- **Lazy 3D.** three.js, the GLTF loader and the merge utility are dynamically
  imported. The default 2D experience never downloads them — an E2E test
  asserts that no three.js request occurs until simulation is opened.
- **Runtime model optimisation.** The geometry shadow is dropped in favour of
  the baked texture and static meshes are merged by material at load, taking
  the rig from 34,478 triangles across 124 draw calls to **29,734 triangles
  across 36 draw calls** without modifying the shipped asset.

---

## Testing

```sh
# Backend unit + integration (live tests excluded by default)
cd backend && python -m pytest

# Backend live provider smoke tests (requires TOMTOM_API_KEY)
cd backend && python -m pytest -m live

# Backend lint
cd backend && ruff check .

# Frontend unit and component tests
cd frontend && npm run test:run

# TypeScript, lint and production build
cd frontend && npm run typecheck && npm run lint && npm run build

# End-to-end, fixture-backed and deterministic
cd e2e && npx playwright test --project=e2e

# Responsive layouts
cd e2e && npx playwright test --project=responsive

# 3D trip simulation, real WebGL
cd e2e && npx playwright test --project=simulation
```

### Current results

Executed 2026-12-13 against commit `afe8334`:

| Suite | Result |
| --- | --- |
| Backend (`pytest`) | **198 passed**, 6 deselected |
| Backend live providers (`-m live`) | **6 passed** |
| Frontend (`vitest`) | **94 passed** across 8 files |
| E2E functional | **18 passed** |
| Responsive | **10 passed** |
| 3D simulation | **6 passed** |
| `ruff check` | clean |
| `tsc --noEmit` | clean |
| `oxlint` | 12 warnings, 0 errors |
| Production build | succeeds |

Fixture-backed suites prove RouteGuard's own logic deterministically. They
prove nothing about third-party API compatibility — only `pytest -m live` does
that, and it is excluded from the default run so a provider outage can never be
mistaken for a code failure.

---

## Deployment

Both projects deploy from `main` on Vercel.

| | Project root | URL |
| --- | --- | --- |
| Frontend | `frontend/` | https://routeguard-spotter.vercel.app/ |
| Backend | `backend/` | https://routeguard-spotter-api.vercel.app/ |

**Frontend environment.** `VITE_API_BASE_URL` must be the absolute backend URL
(`https://routeguard-spotter-api.vercel.app/api/v1`), because the two run on
different domains and a relative `/api/v1` would resolve against the frontend.

**Backend environment.** `TOMTOM_API_KEY`, `DJANGO_SECRET_KEY`,
`DJANGO_DEBUG=False`, `DJANGO_ALLOWED_HOSTS`, and `CORS_ALLOWED_ORIGINS`
including the frontend origin.

### Verifying a deployment

```sh
curl https://routeguard-spotter-api.vercel.app/api/v1/health/

curl "https://routeguard-spotter-api.vercel.app/api/v1/geocode/?q=Chicago" \
  -H "Origin: https://routeguard-spotter.vercel.app" -i | head -20
```

The health response should report `"routingConfigured": true`, and the geocode
response should carry an `Access-Control-Allow-Origin` header matching the
frontend origin.

---

## Known limitations

- **Adverse risk bands are unobserved on live data.** Live verification has so
  far fallen on calm forecasts, so every live checkpoint classified Low.
  Moderate through No Travel are covered by unit tests and by an
  adverse-weather E2E fixture whose risk levels are generated by the real risk
  engine — but no live forecast has yet exercised them end to end.
- **Alternative route count varies.** TomTom returned three distinct routes for
  New York → Washington DC on one run and two on another; alternatives depend
  on traffic and time of day. RouteGuard reports what it receives and never
  pads the list.
- **Segment travel times** are only as granular as the provider's legs.
- **Forecast horizon** is capped at 120 hours. Open-Meteo publishes further
  ahead, but hourly skill degrades and the UI should not imply precision it
  does not have.
- **In-process cache.** Each backend worker keeps its own forecast cache; a
  shared cache such as Redis would be the natural first addition.
- **Docker Compose is configuration-verified, not runtime-verified.**
  `docker compose config` validates the stack and the images have built, but
  the Docker daemon was unavailable during final verification, so the stack has
  not been started end to end. Both services run directly without Docker.
- **Basemap glyph warning.** The OpenFreeMap Liberty style requests a font
  stack that returns 404. MapLibre falls back to locally rendered glyphs and
  labels display correctly; it is cosmetic console noise from the upstream
  style, not an application fault.
- **Development route fixtures are car-profile geometry** recorded from the
  public OSRM demo server. They exist so the UI and tests are deterministic,
  are opt-in, and are never presented as live data.

---

## Future improvements

- A shared cache so multiple workers reuse forecasts.
- Persisted trips, so a dispatcher can revisit a plan and see how the forecast
  moved since it was made.
- Road-condition and closure data alongside weather.
- Driver hours-of-service constraints in the ranking.
- Server-rendered map thumbnails, so a plan can be shared without opening the
  app.

---

## Attribution

- Routing and geocoding — [TomTom](https://developer.tomtom.com)
- Weather forecasts — [Open-Meteo](https://open-meteo.com)
- Basemap tiles — [OpenFreeMap](https://openfreemap.org) and
  [OpenMapTiles](https://openmaptiles.org); map data © OpenStreetMap
  contributors
- Map rendering — [MapLibre GL JS](https://maplibre.org)
- GPU overlays — [deck.gl](https://deck.gl)
- 3D rendering — [three.js](https://threejs.org)
- UI primitives — [Radix](https://www.radix-ui.com); icons by
  [Lucide](https://lucide.dev)
- Development route fixtures recorded from the public
  [OSRM](http://project-osrm.org) demo server
- Truck model and map icon set supplied with the assessment brief

---

## Author

**Ali Arshad** — Full Stack Developer
GitHub: https://github.com/aliarshad0909
