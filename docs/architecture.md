# RouteGuard architecture

This document records the engineering decisions behind RouteGuard, the
assumptions made where the assessment brief was ambiguous, and the known limits
of the implementation.

## System overview

```mermaid
flowchart LR
    subgraph Browser
        UI[React 19 + TypeScript]
        Q[TanStack Query cache]
        MAP[MapLibre GL JS]
        DECK[deck.gl HeatmapLayer]
        UI --> Q
        UI --> MAP
        MAP -. shared WebGL context .- DECK
    end

    subgraph Django[Django + DRF API]
        V[Views and serializers]
        P[Trip planner orchestrator]
        R[Routing service]
        C[Checkpoint sampler]
        W[Weather service]
        K[Risk engine]
        S[Summary and recommendation]
        CACHE[(LocMem cache)]
        V --> P
        P --> R --> C
        P --> W
        P --> K --> S
        R --- CACHE
        W --- CACHE
    end

    subgraph External
        TT[TomTom Routing + Search]
        OM[Open-Meteo Forecast]
        OFM[OpenFreeMap tiles]
    end

    Q -->|"/api/v1"| V
    R --> TT
    W --> OM
    MAP --> OFM
```

The browser never talks to TomTom or Open-Meteo directly, so no provider
credential exists in frontend code or in the shipped bundle.

## Request flow

A single `POST /api/v1/trips/plan/` performs the whole comparison:

1. **Validate** the request (`apps/trips/serializers.py`) — departure inside the
   forecast horizon, load within limits, origin and destination distinct.
2. **Route** via the configured provider (`apps/routing/`), asking for the
   primary route plus up to two alternatives.
3. **Sample checkpoints** along each route's real geometry
   (`apps/routing/checkpoints.py`).
4. **Fetch weather once** for every checkpoint on every route in one batched
   call (`apps/weather/provider.py`).
5. **Classify risk** per checkpoint at its own arrival time
   (`apps/risk/engine.py`).
6. **Aggregate and rank** (`apps/risk/summary.py`, `apps/risk/recommendation.py`).
7. **Present** as camelCase JSON (`apps/trips/presenters.py`).

## Layer boundaries

| Layer | Location | Knows about |
| --- | --- | --- |
| Risk rules | `apps/risk/engine.py` | Nothing. Pure functions, no Django, no I/O, no clock |
| Aggregation | `apps/risk/summary.py` | Risk levels and distances |
| Ranking | `apps/risk/recommendation.py` | Route summaries |
| Geometry | `common/geo.py` | Coordinates only |
| Providers | `apps/routing/providers/`, `apps/weather/provider.py` | One upstream API each |
| Orchestration | `apps/trips/planner.py` | The order of operations |
| Presentation | `apps/trips/presenters.py` | The JSON contract |

The risk engine having no dependencies is deliberate: it is the part of the
system most worth proving correct, and it can be tested exhaustively without a
database, a network or a test client.

## Decisions and assumptions

### Risk threshold boundaries

The brief states bands that share endpoints (rain `0.10–0.25` Moderate and
`0.25–0.50` High). Two rules resolve this, both documented in `engine.py`:

1. **A shared endpoint resolves to the higher adjacent band.** Rain of exactly
   0.25 in/hr is High.
2. **"No Travel" boundaries are preserved exactly as written.** Wind is `>= 55`
   mph, rain is `> 1.00` in/hr, snow is `> 3.0` in/hr. Because the rain and snow
   No Travel boundaries are strict, exactly 1.00 in/hr of rain and exactly
   3.0 in/hr of snow remain Severe.

Bands are therefore continuous half-open intervals, which also settles decimal
readings: 34.5 mph is Moderate, because the Moderate band is `[25, 35)`.

**Floating-point tolerance.** Unit conversion lands exact thresholds a hair off:
6.35 mm/hr is exactly 0.25 in/hr, but `6.35 / 25.4` evaluates to
`0.24999999999999997`, which would classify as Moderate instead of High. Band
comparisons therefore use a `1e-9` tolerance — far below forecast precision, so
it only ever absorbs representation error.

### Cargo weight versus gross vehicle weight

The driver enters **cargo** weight. The routing provider is sent **gross**
vehicle weight, because that is what determines bridge, tunnel and road-class
restrictions. RouteGuard adds a documented tare weight of 32,000 lb (a standard
tractor plus 53 ft dry van) in `apps/routing/domain.py`. The risk engine's load
rules use the cargo weight the driver entered, exactly as the brief specifies.

### Checkpoint ETAs

Checkpoints are placed by walking the provider's real polyline, never by
interpolating a straight line between origin and destination.

Travel time to a checkpoint uses provider **segment-level** times where
available: elapsed time accumulates leg by leg, and only within the leg
containing the target is time interpolated by distance. Where a provider returns
a single leg — the common case for point-to-point truck routing — this degrades
to distance-weighted interpolation across the route, a documented approximation
that assumes uniform average speed within the leg.

### Segment risk attribution

Each checkpoint-to-checkpoint **segment** is assigned the *higher* risk of its
two bounding checkpoints — the conservative choice. Segment lengths come from
real cumulative distances, so the final partial segment is counted at its true
length, and the bucket miles always sum to the route distance. Checkpoint counts
are never multiplied by the requested interval.

A segment whose bounding checkpoints are both uncovered contributes to
`unknownMiles` instead of any risk bucket, so missing forecast data can never be
presented as Low risk.

### Recommendation ranking

Ranking is a strict **lexicographic** comparison: fewest Severe miles, then
fewest High miles, then lowest distance-weighted average risk, then shortest
travel time. A weighted score was rejected because it would let a large travel
time advantage buy off severe-weather exposure, which the brief forbids.

Routes containing any No Travel miles are excluded from recommendation but still
appear in the ranking, flagged. When every route is prohibited, nothing is
recommended and the UI tells the driver to delay.

Explanations are generated from the real difference between the winning route
and the best alternative it beat; nothing is hardcoded.

### Weather sampling and performance

* **Batching** — Open-Meteo accepts comma-separated coordinate lists, so every
  checkpoint on every route is fetched in a handful of requests.
* **Deduplication** — coordinates snap to a ~1.1 km cache grid (finer than any
  operational forecast grid cell), collapsing nearby checkpoints onto one key.
* **Caching** — hourly series are cached per point for a configurable TTL;
  concurrent callers for the same key compute once (`common/caching.py`).
* **Bounded concurrency** — batches run on a small thread pool.
* **Timeouts and bounded retries with backoff** — `common/http.py`, which also
  maps an exhausted 429 to a distinct `rate_limited` error.
* **Freshness** — every series records when it was retrieved; the UI shows it.

### Forecast preview versus the trip recommendation

Two separate surfaces, deliberately not conflated:

* **Checkpoint weather** drives risk and the recommendation, evaluated at each
  checkpoint's estimated **arrival time**.
* **Corridor weather** drives the heatmap and the 0–48 hour slider, on an
  absolute clock. Scrubbing or playing never re-plans the trip or changes the
  recommendation, and the UI says so.

The corridor response is **columnar** — one array of points, one of hour stamps,
and parallel value matrices — so ~180 points × 49 hours is a few hundred
kilobytes instead of tens of thousands of JSON objects. Changing timestep is one
array index: no fetch, no layer rebuild.

### Heatmap honesty

The corridor grid is a ribbon: evenly spaced points along the route spine plus
lateral offsets. Even spacing matters — sampling the provider's raw vertices
would crowd points at interchanges and imply weather intensity where there is
only geometry detail.

The layer uses `aggregation: "MEAN"`, so colour reflects the forecast value and
not the number of samples. Grid cells with no forecast are omitted rather than
weighted zero, so a coverage gap reads as "no data", not "calm". Alpha rises
with risk, keeping roads and route lines legible where the weather is fine.

Weights are the risk band shifted up by one. deck.gl normalises a heatmap
against the maximum weight, so a raw 0–4 band made an all-Low trip degenerate
into a meaningless blob; shifting the scale renders "calm everywhere" as an
even, faint wash.

### Frontend rendering

* The MapLibre instance is created **once** and never recreated; route and
  checkpoint data flow into existing GeoJSON sources.
* All routes share one source and all checkpoints another, with appearance
  driven by data-driven styling expressions — selecting a route updates paint
  properties rather than adding or removing layers.
* deck.gl attaches as a single `MapboxOverlay` control sharing the map's WebGL
  context, rather than stacking a second canvas.
* Map readiness is tied to the style being parsed, not to `load` or
  `isStyleLoaded()` — both additionally wait for tile sources to settle, which
  would leave the app behind a loading placeholder when tiles are slow.
* Every listener, popup, overlay and timer is torn down on unmount.
* `maplibre-gl` is excluded from Vite's dependency optimizer: the rewritten
  worker entry fails to load, leaving the map blank in development.

### Map icons

The supplied SVG markers are multi-colour, so they cannot be registered as
single-channel SDF images and tinted at runtime. They are rasterised once at
twice their natural size and registered with a matching `pixelRatio`
(`features/map/icons.ts`), which keeps them sharp on high-density displays
while MapLibre continues to lay them out in CSS pixels.

They are drawn by **symbol layers over shared GeoJSON sources**, not as one DOM
marker per point, so marker cost does not grow with the checkpoint count.

Three rules keep the corridor legible rather than badged into noise:

* Indicators are emitted for the **selected route only**. Three overlapping
  corridors each badging their checkpoints would bury the route lines.
* **Low-risk checkpoints get no badge.** They stay plain dots, so the few
  checkpoints that matter are the ones carrying a glyph.
* Collision detection stays **on** (`icon-allow-overlap: false`) with padding,
  and `symbol-sort-key` ranks severe warnings above weather glyphs, so zooming
  out thins the badges from the least important first instead of piling them up.

The glyph names a *condition*; it never states a level. Colour already carries
the level the risk engine computed, and `conditionIconFor` is deliberately
unable to contradict it: a checkpoint with no forecast gets no badge at all,
rather than one implying calm. Endpoints fall back to their original circle
layer if either pin fails to rasterise, so a missing asset degrades styling
instead of losing the marker.

### Keeping credentials out of logs

TomTom authenticates with a `key` query parameter, and `httpx` logs the full
request URL at INFO on every call — so an unfiltered log stream writes the API
key to the console, to CI output, and to anything downstream.

`common/logging.py` installs a redaction filter. Two details matter:

* It is attached to the **loggers**, not only to the console handler. Logger
  filters run in `Logger.handle()` before `callHandlers()`, so the record is
  scrubbed for every handler, including ones this configuration does not own
  (pytest's capture handler, gunicorn's, a log shipper's).
* It redacts the **formatted** message rather than inspecting arguments by
  type. `httpx` passes the URL as a lazy `httpx.URL` argument, which is not a
  `str`, so a type-based filter misses it entirely.

`httpx` is additionally raised to WARNING, since a line per upstream call has
no diagnostic value; `LOG_LEVEL_HTTPX=INFO` restores it, still redacted.

### No database

Trips are computed on demand and nothing is persisted, so no database service is
defined. Django's local-memory cache backs geocoding and forecast reuse. This
keeps the deployment surface small; a shared cache (Redis) would be the natural
first addition if the app ran on more than one process.

## 3D trip simulation

The optional simulation drives the supplied rig along the selected route. It is
**opt-in**: the 2D map is the default and fetches nothing 3D until the user
asks.

### One WebGL context

The truck is a **MapLibre custom layer**, rendering three.js into the map's own
context rather than stacking a second canvas. One context, one depth buffer,
one render loop. MapLibre supplies the view-projection matrix each frame and
the model is placed in Mercator space from it.

### Lazy by construction

`three`, `GLTFLoader` and `BufferGeometryUtils` are dynamic imports, so they
land in separate chunks fetched only on first activation. `TRUCK_LAYER_ID`
lives in its own tiny module precisely so the host component can reference it
without statically importing the loader, which would defeat the split. An E2E
test asserts that no three.js request occurs before simulation is opened.

### Optimised at load, not in the file

The shipped GLB is never modified, so the optimisation is reproducible rather
than baked into a derived binary:

* the `shadow` group is dropped in favour of the baked PNG plane — 4,746
  triangles and 26 blended draw calls, and the geometry version renders as
  visible concentric steps;
* static meshes are merged by material, with wheels excluded so they can still
  rotate independently.

Measured in the running app: **34,478 → 29,734 triangles, 124 → 36 draw
calls.**

### Scale is derived, not tuned

The rig is modelled at true scale (23.2 m), which at the follow zoom is a few
pixels. Fixed per-zoom scale stops were tried first; they were 4–5x too small
in practice and drifted whenever the camera moved. Exaggeration is now computed
from ground resolution for a constant on-screen length, clamped so the truck is
never smaller than life and never stretches across states.

### Camera

Entry eases into a 55-degree chase view; following uses `jumpTo` per frame,
because starting a new eased transition every frame fights the previous one.
Smoothing lives in the bearing interpolation, which takes the **shortest**
angular path — without that, following a route north through 359 to 1 degrees
unwinds the camera 358 degrees backwards. The pre-simulation camera is captured
on entry and restored on exit.

### Lifetime

The layer is built once and kept across activations; exiting hides it and
unmounting disposes geometries, materials and textures. Re-entering therefore
cannot re-parse the GLB or stack a second model — asserted by a test that
counts GLB downloads across three activate/exit cycles.

`renderer.autoClear` is false and `onRemove` does not dispose the renderer,
because it shares MapLibre's canvas and context; tearing it down there would
take the basemap with it.

### Degradation

A missing WebGL context or a failed model download falls back to the 2D map
with an explanation rather than a broken map. The reduced-motion preference
steps the journey on a timer instead of animating per frame.

### Foundations this reused

* `frontend/src/utils/routePosition.ts` resolves a `RoutePosition`
  (longitude, latitude, bearing, distance, elapsed seconds) from either a
  distance or an elapsed time, and the two are inverses. The simulation calls
  `positionAtElapsedSeconds` per frame with no change to the routing layer.
* Cumulative distances are cached per route in a `WeakMap`, so a per-frame
  lookup is a binary search rather than a re-measure.
* The map is created with `pitchWithRotate` and `dragRotate` disabled rather
  than unavailable, so enabling the 3D camera was a configuration change.

## Serving the map worker

MapLibre derives its web-worker URL from the module's own location. Once Rollup
merges the package into a single chunk that path no longer exists, Vite never
emits the worker as a separate asset, and the request 404s. Without the worker,
vector tiles and GeoJSON are never parsed — the page looks healthy and the map
renders completely empty.

The worker is therefore imported with Vite's `?url`, which emits it as a hashed
asset, and the result is assigned to `config.WORKER_URL` in
`features/map/useMapInstance.ts`.

This failed **only in the built application**. The development server serves
maplibre unbundled because of `optimizeDeps.exclude`, so the worker path stayed
valid there and every local check passed while production was broken. It was
found by driving the deployed site and reading the network log.

## Known limitations

* **Live truck routing is verified** as of 2026-12-13: `pytest -m live` passes
  against real TomTom and Open-Meteo, returning three distinct truck
  alternatives for each assessment journey. See the table in the README.
* **Adverse risk bands are unobserved on live data.** The live run happened to
  fall on a calm forecast, so every live checkpoint classified as Low. Moderate
  through No Travel are covered by unit tests and by an adverse-weather E2E
  fixture generated by the real risk engine, but no live forecast has yet
  exercised them end to end.
* **Development route fixtures are car-profile geometry** recorded from the
  public OSRM demo server, not truck routing. They exist so the UI and tests are
  deterministic; they are opt-in via `ROUTING_PROVIDER=fixture` and are never
  presented as live data.
* **Alternative route count depends on the provider.** Where fewer than three
  genuinely distinct truck routes exist, RouteGuard reports how many it found
  rather than padding the list with duplicates.
* **Segment travel times** are only as granular as the provider's legs; see
  "Checkpoint ETAs" above.
* **The forecast horizon** is capped at 120 hours. Open-Meteo publishes further
  ahead, but hourly skill degrades and the UI should not imply precision it does
  not have.
* **In-process cache.** Running multiple backend workers means each keeps its
  own forecast cache.
* **Deployed on Vercel**, frontend and backend as separate projects from
  `main`. Because they sit on different domains, `VITE_API_BASE_URL` must be
  the absolute backend URL; a relative `/api/v1` resolves against the frontend
  and 404s.
* **Docker Compose is configuration-verified, not runtime-verified.** The
  daemon was unavailable during final verification.
* **The OpenFreeMap basemap style requests a font stack that 404s.** MapLibre
  falls back to locally rendered glyphs and labels display correctly; this is
  upstream style noise, not an application fault.
