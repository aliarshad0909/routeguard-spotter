import { MapboxOverlay } from "@deck.gl/mapbox";
import { Popup as MapLibrePopup, type MapMouseEvent } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useTrip } from "@/app/trip-context";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import type { CorridorWeather } from "@/types";
import { boundsOfRoutes } from "@/utils/routePosition";
import {
  buildHeatmapPoints,
  createHeatmapLayer,
} from "@/features/weather/heatmap";
import { CheckpointPopup } from "./CheckpointPopup";
import { MapControls } from "./MapControls";
import { RiskLegend } from "./RiskLegend";
import {
  CHECKPOINT_HIT_LAYER,
  CHECKPOINT_LAYER,
  CONDITION_LAYER,
  CONDITIONS_SOURCE,
  conditionsToGeoJson,
  ENDPOINT_LABEL_LAYER,
  ENDPOINT_LAYER,
  ENDPOINT_PIN_LAYER,
  ROUTE_CASING_LAYER,
  ROUTE_LINE_LAYER,
  ROUTES_SOURCE,
  CHECKPOINTS_SOURCE,
  ENDPOINTS_SOURCE,
  checkpointsToGeoJson,
  endpointsToGeoJson,
  installLayers,
  routesToGeoJson,
  setLayerVisibility,
  updateSource,
} from "./layers";
import { ICON_DESTINATION, ICON_ORIGIN, loadMapIcons } from "./icons";
import { TripSimulation } from "@/features/simulation/TripSimulation";
import { US_BOUNDS, useMapInstance } from "./useMapInstance";

/**
 * Camera padding that keeps the route clear of the floating overlays - the
 * legend on the left, the zoom and layer controls on the right, the forecast
 * timeline along the bottom.
 *
 * Each inset is capped at a share of the container, because on a phone the map
 * is a narrow strip: desktop-sized padding would exceed the viewport entirely
 * and `fitBounds` would frame something arbitrary.
 */
function overlayPadding(container: HTMLElement, bottomInset: number) {
  const width = container.clientWidth || 1;
  const height = container.clientHeight || 1;
  // The bottom sheet covers the lower map on compact viewports. The camera has
  // to treat that as occluded, or it centres the route in the full container
  // and frames a stretch of map the driver cannot see.
  const visibleHeight = Math.max(120, height - bottomInset);

  const horizontal = (preferred: number) =>
    Math.round(Math.min(preferred, width * 0.22));
  const vertical = (preferred: number) =>
    Math.round(Math.min(preferred, visibleHeight * 0.18));

  return {
    top: vertical(80),
    bottom: Math.round(bottomInset) + vertical(160),
    left: horizontal(240),
    right: horizontal(220),
  };
}

/**
 * The interactive map.
 *
 * Performance contract:
 * - The MapLibre instance is created once and never recreated.
 * - Route and checkpoint data flow into existing GeoJSON sources.
 * - deck.gl is attached as a single `MapboxOverlay` control, sharing the
 *   map's WebGL context instead of stacking a second canvas.
 * - Every listener, popup and overlay is torn down on unmount.
 */
export function MapView({
  corridor,
  bottomInset = 0,
}: {
  corridor: CorridorWeather | null;
  /** Pixels of map hidden behind the compact planner sheet. */
  bottomInset?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const { map, ready, mapRef } = useMapInstance(container);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const popupRef = useRef<MapLibrePopup | null>(null);
  const [popupNode, setPopupNode] = useState<HTMLElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const {
    plan,
    selectedRouteId,
    selectedCheckpoint,
    selectedCheckpointData,
    layers,
    heatmapMetric,
    timeline,
    selectRoute,
    selectCheckpoint,
  } = useTrip();

  // Memoized because `plan?.routes ?? []` would be a fresh array on every
  // render, re-running the source-update effect and rebuilding `fitRoutes` -
  // meaning every unrelated state change would push GeoJSON into the map again.
  const routes = useMemo(() => plan?.routes ?? [], [plan]);

  // `null` until icon registration has been attempted; then the names that
  // failed, so each layer can decide whether to use its fallback.
  const [failedIcons, setFailedIcons] = useState<string[] | null>(null);

  // The 3D preview is strictly opt-in: the 2D map is the default experience
  // and nothing in the three.js chunk is fetched until this turns true.
  const [simulating, setSimulating] = useState(false);

  const selectedRoute = useMemo(
    () => routes.find((route) => route.id === selectedRouteId) ?? null,
    [routes, selectedRouteId],
  );

  // A plan change (or losing the plan entirely) must not leave the
  // simulation running against a route that no longer exists.
  useEffect(() => {
    if (!selectedRoute) setSimulating(false);
  }, [selectedRoute]);

  // --- Layer installation -------------------------------------------------
  useEffect(() => {
    if (!map || !ready) return;
    installLayers(map);

    // Icons rasterise asynchronously. `cancelled` stops a late resolution from
    // setting state against an unmounted map.
    let cancelled = false;
    void loadMapIcons(map).then((failures) => {
      if (!cancelled) setFailedIcons(failures);
    });

    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);
    overlayRef.current = overlay;

    return () => {
      cancelled = true;
      overlayRef.current?.finalize();
      overlayRef.current = null;
    };
  }, [map, ready]);

  // --- Data updates -------------------------------------------------------
  useEffect(() => {
    if (!map || !ready) return;
    updateSource(map, ROUTES_SOURCE, routesToGeoJson(routes, selectedRouteId));
    updateSource(
      map,
      CHECKPOINTS_SOURCE,
      checkpointsToGeoJson(routes, selectedRouteId),
    );
    updateSource(
      map,
      ENDPOINTS_SOURCE,
      plan
        ? endpointsToGeoJson(plan)
        : { type: "FeatureCollection", features: [] },
    );
    updateSource(
      map,
      CONDITIONS_SOURCE,
      conditionsToGeoJson(routes, selectedRouteId),
    );
  }, [map, ready, routes, selectedRouteId, plan]);

  // --- Layer visibility ---------------------------------------------------
  useEffect(() => {
    if (!map || !ready) return;
    setLayerVisibility(
      map,
      [ROUTE_CASING_LAYER, ROUTE_LINE_LAYER],
      layers.routes,
    );
    setLayerVisibility(
      map,
      [CHECKPOINT_LAYER, CHECKPOINT_HIT_LAYER],
      layers.checkpoints,
    );
    // Condition badges annotate checkpoints, so they follow that toggle.
    setLayerVisibility(map, [CONDITION_LAYER], layers.checkpoints);
    setLayerVisibility(map, [ENDPOINT_LABEL_LAYER], true);

    // Endpoints render as SVG pins once the icons are registered, and fall
    // back to plain circles if either pin failed to rasterise.
    const pinsAvailable =
      failedIcons !== null &&
      !failedIcons.includes(ICON_ORIGIN) &&
      !failedIcons.includes(ICON_DESTINATION);
    setLayerVisibility(map, [ENDPOINT_PIN_LAYER], pinsAvailable);
    setLayerVisibility(map, [ENDPOINT_LAYER], !pinsAvailable);
  }, [map, ready, layers.routes, layers.checkpoints, failedIcons]);

  // --- Heatmap ------------------------------------------------------------
  const heatmapPoints = useMemo(
    () =>
      corridor
        ? buildHeatmapPoints(corridor, heatmapMetric, timeline.hourIndex)
        : [],
    [corridor, heatmapMetric, timeline.hourIndex],
  );

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.setProps({
      layers: [
        createHeatmapLayer(heatmapPoints, {
          visible: layers.heatmap,
          metric: heatmapMetric,
          hourIndex: timeline.hourIndex,
        }),
      ],
    });
  }, [heatmapPoints, layers.heatmap, heatmapMetric, timeline.hourIndex]);

  // --- Camera -------------------------------------------------------------
  const fitRoutes = useCallback(() => {
    const current = mapRef.current;
    if (!current || routes.length === 0) return;
    const bounds = boundsOfRoutes(routes);
    if (!bounds) return;
    current.fitBounds(
      [
        [bounds[0], bounds[1]],
        [bounds[2], bounds[3]],
      ],
      {
        padding: overlayPadding(current.getContainer(), bottomInset),
        duration: reducedMotion ? 0 : 900,
        maxZoom: 11,
      },
    );
  }, [mapRef, routes, reducedMotion, bottomInset]);

  // Frame the comparison whenever a new plan arrives.
  const planSignature = plan
    ? `${plan.departureTimeUtc}:${plan.origin.label}:${plan.destination.label}`
    : null;
  // Re-frame on a new plan, and whenever the sheet changes how much of the map
  // is actually visible.
  useEffect(() => {
    if (!ready || !planSignature) return;
    fitRoutes();
    // fitRoutes is intentionally excluded: re-framing should follow new plans
    // and occlusion changes, not every change of the routes array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, planSignature, bottomInset]);

  const resetView = useCallback(() => {
    mapRef.current?.fitBounds(
      [
        [US_BOUNDS[0], US_BOUNDS[1]],
        [US_BOUNDS[2], US_BOUNDS[3]],
      ],
      { padding: 48, duration: reducedMotion ? 0 : 700 },
    );
  }, [mapRef, reducedMotion]);

  // --- Interaction --------------------------------------------------------
  useEffect(() => {
    if (!map || !ready) return;

    const handleRouteClick = (event: MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(event.point, {
        layers: [ROUTE_LINE_LAYER],
      })[0];
      const routeId = feature?.properties?.routeId;
      if (typeof routeId === "string") selectRoute(routeId);
    };

    const handleCheckpointClick = (event: MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(event.point, {
        layers: [CHECKPOINT_HIT_LAYER],
      })[0];
      if (!feature?.properties) return;
      const { routeId, checkpointIndex } = feature.properties as {
        routeId: string;
        checkpointIndex: number;
      };
      selectCheckpoint({
        routeId,
        checkpointIndex: Number(checkpointIndex),
      });
    };

    const pointerOn = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const pointerOff = () => {
      map.getCanvas().style.cursor = "";
    };

    // Checkpoints are registered first so they win over the route line.
    map.on("click", CHECKPOINT_HIT_LAYER, handleCheckpointClick);
    map.on("click", ROUTE_LINE_LAYER, handleRouteClick);
    map.on("mouseenter", CHECKPOINT_HIT_LAYER, pointerOn);
    map.on("mouseleave", CHECKPOINT_HIT_LAYER, pointerOff);
    map.on("mouseenter", ROUTE_LINE_LAYER, pointerOn);
    map.on("mouseleave", ROUTE_LINE_LAYER, pointerOff);

    return () => {
      map.off("click", CHECKPOINT_HIT_LAYER, handleCheckpointClick);
      map.off("click", ROUTE_LINE_LAYER, handleRouteClick);
      map.off("mouseenter", CHECKPOINT_HIT_LAYER, pointerOn);
      map.off("mouseleave", CHECKPOINT_HIT_LAYER, pointerOff);
      map.off("mouseenter", ROUTE_LINE_LAYER, pointerOn);
      map.off("mouseleave", ROUTE_LINE_LAYER, pointerOff);
    };
  }, [map, ready, selectRoute, selectCheckpoint]);

  // --- Checkpoint popup ---------------------------------------------------
  useEffect(() => {
    if (!map || !ready) return;

    if (!selectedCheckpointData) {
      popupRef.current?.remove();
      popupRef.current = null;
      setPopupNode(null);
      return;
    }

    const node = document.createElement("div");
    const popup = new MapLibrePopup({
      closeButton: false,
      closeOnClick: false,
      maxWidth: "none",
      offset: 14,
      anchor: undefined,
    })
      .setLngLat([
        selectedCheckpointData.longitude,
        selectedCheckpointData.latitude,
      ])
      .setDOMContent(node)
      .addTo(map);

    popupRef.current = popup;
    setPopupNode(node);

    return () => {
      popup.remove();
      popupRef.current = null;
    };
  }, [map, ready, selectedCheckpointData]);

  // Dismiss the popup when the map background is clicked.
  useEffect(() => {
    if (!map || !ready || !selectedCheckpoint) return;
    const dismiss = (event: MapMouseEvent) => {
      const hits = map.queryRenderedFeatures(event.point, {
        layers: [CHECKPOINT_HIT_LAYER],
      });
      if (hits.length === 0) selectCheckpoint(null);
    };
    map.on("click", dismiss);
    return () => {
      map.off("click", dismiss);
    };
  }, [map, ready, selectedCheckpoint, selectCheckpoint]);

  const popupRoute = routes.find(
    (route) => route.id === selectedCheckpoint?.routeId,
  );

  return (
    <div className="relative h-full w-full">
      <div
        ref={container}
        role="application"
        aria-label="Route and weather map"
        className="h-full w-full bg-slate-100"
      />

      {!ready ? (
        <div className="absolute inset-0 grid place-items-center bg-slate-100">
          <p className="text-sm text-muted">Loading map...</p>
        </div>
      ) : null}

      <RiskLegend hasCorridor={Boolean(corridor)} />

      <MapControls
        onZoomIn={() => mapRef.current?.zoomIn({ duration: 220 })}
        onZoomOut={() => mapRef.current?.zoomOut({ duration: 220 })}
        onFitRoutes={fitRoutes}
        onResetView={resetView}
        canFit={routes.length > 0}
        canSimulate={Boolean(selectedRoute)}
        simulating={simulating}
        onToggleSimulation={() => setSimulating((previous) => !previous)}
      />

      <TripSimulation
        map={map}
        mapReady={ready}
        route={selectedRoute}
        active={simulating}
        onExit={() => setSimulating(false)}
      />

      {popupNode && selectedCheckpointData && popupRoute
        ? createPortal(
            <CheckpointPopup
              checkpoint={selectedCheckpointData}
              route={popupRoute}
            />,
            popupNode,
          )
        : null}
    </div>
  );
}
