import type {
  CircleLayerSpecification,
  GeoJSONSource,
  LineLayerSpecification,
  Map as MapLibreMap,
  SymbolLayerSpecification,
} from "maplibre-gl";

import type { Checkpoint, TripPlan, TripRoute } from "@/types";
import { RISK_STYLES } from "@/utils/risk";

import {
  ICON_DESTINATION,
  ICON_ORIGIN,
  ICON_RAIN,
  ICON_SNOW,
  ICON_WARNING,
  ICON_WIND,
} from "./icons";

/**
 * Map layer construction.
 *
 * All routes share one GeoJSON source and all checkpoints share another.
 * Per-feature appearance is driven by feature properties and data-driven
 * styling expressions, so selecting a route updates a couple of paint
 * properties rather than adding or removing layers - which is what keeps
 * interaction smooth.
 */

export const ROUTES_SOURCE = "rg-routes";
export const CHECKPOINTS_SOURCE = "rg-checkpoints";
export const ENDPOINTS_SOURCE = "rg-endpoints";
export const CONDITIONS_SOURCE = "rg-conditions";

export const ROUTE_CASING_LAYER = "rg-route-casing";
export const ROUTE_LINE_LAYER = "rg-route-line";
export const CHECKPOINT_LAYER = "rg-checkpoint-circle";
export const CHECKPOINT_HIT_LAYER = "rg-checkpoint-hit";
export const ENDPOINT_LAYER = "rg-endpoint-circle";
export const ENDPOINT_PIN_LAYER = "rg-endpoint-pin";
export const ENDPOINT_LABEL_LAYER = "rg-endpoint-label";
export const CONDITION_LAYER = "rg-checkpoint-condition";

export const INTERACTIVE_LAYERS = [
  ROUTE_LINE_LAYER,
  CHECKPOINT_HIT_LAYER,
] as const;

/**
 * Which indicator a checkpoint shows.
 *
 * This chooses an *illustration*, never a risk level: the colour of the
 * checkpoint already carries the level the backend computed, and this function
 * must not be able to contradict it. The cut-offs below mirror the Moderate
 * entry points of the documented bands purely so the glyph names the condition
 * that actually crossed a threshold; they are presentational and the risk
 * engine remains the single authority on severity.
 */
const SNOW_MODERATE_IN_HR = 0.1;
const RAIN_MODERATE_IN_HR = 0.1;

export function conditionIconFor(checkpoint: Checkpoint): string | null {
  // Missing data is never dressed up as a calm or known condition.
  if (!checkpoint.weatherAvailable || checkpoint.risk === null) return null;

  if (checkpoint.risk === "severe" || checkpoint.risk === "no_travel") {
    return ICON_WARNING;
  }
  // Low-risk checkpoints stay as plain dots; badging every one would bury the
  // few that matter.
  if (checkpoint.risk === "low") return null;

  const { snowInHr, rainInHr } = checkpoint.weather;
  if ((snowInHr ?? 0) >= SNOW_MODERATE_IN_HR) return ICON_SNOW;
  if ((rainInHr ?? 0) >= RAIN_MODERATE_IN_HR) return ICON_RAIN;
  return ICON_WIND;
}

export function routesToGeoJson(
  routes: TripRoute[],
  selectedRouteId: string | null,
): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: routes.map((route) => ({
      type: "Feature",
      id: route.id,
      geometry: route.geometry,
      properties: {
        routeId: route.id,
        color: route.color,
        selected: route.id === selectedRouteId,
        recommended: route.recommended,
        // Selected route draws last so it sits above the others.
        sortKey: route.id === selectedRouteId ? 2 : route.recommended ? 1 : 0,
      },
    })),
  };
}

export function checkpointsToGeoJson(
  routes: TripRoute[],
  selectedRouteId: string | null,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const route of routes) {
    const isSelected = route.id === selectedRouteId;
    for (const checkpoint of route.checkpoints) {
      // Origin and destination get their own pin layer.
      if (checkpoint.isOrigin || checkpoint.isDestination) continue;
      features.push({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [checkpoint.longitude, checkpoint.latitude],
        },
        properties: {
          routeId: route.id,
          checkpointIndex: checkpoint.index,
          color: RISK_STYLES[checkpoint.risk ?? "unknown"].hex,
          selected: isSelected,
          riskLabel: checkpoint.riskLabel,
        },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

/**
 * Weather and warning indicators for the selected route only.
 *
 * Restricting them to the selected route is the main defence against clutter:
 * three overlapping corridors each badging their checkpoints would bury the
 * route line. MapLibre's own collision detection handles the rest, and the
 * sort key below lets severe warnings win any contest for space.
 */
export function conditionsToGeoJson(
  routes: TripRoute[],
  selectedRouteId: string | null,
): GeoJSON.FeatureCollection {
  const route = routes.find((candidate) => candidate.id === selectedRouteId);
  if (!route) return { type: "FeatureCollection", features: [] };

  const features: GeoJSON.Feature[] = [];
  for (const checkpoint of route.checkpoints) {
    const icon = conditionIconFor(checkpoint);
    if (!icon) continue;
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [checkpoint.longitude, checkpoint.latitude],
      },
      properties: {
        icon,
        // Higher sort key wins placement when icons collide, so a severe
        // warning is never dropped in favour of a wind badge.
        priority: icon === ICON_WARNING ? 2 : 1,
        riskLabel: checkpoint.riskLabel,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

export function endpointsToGeoJson(plan: TripPlan): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [plan.origin.longitude, plan.origin.latitude],
        },
        properties: { kind: "origin", label: plan.origin.label },
      },
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [
            plan.destination.longitude,
            plan.destination.latitude,
          ],
        },
        properties: { kind: "destination", label: plan.destination.label },
      },
    ],
  };
}

const routeCasing: Omit<LineLayerSpecification, "id" | "source"> = {
  type: "line",
  layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] },
  paint: {
    "line-color": "#ffffff",
    "line-width": [
      "interpolate",
      ["linear"],
      ["zoom"],
      4, ["case", ["get", "selected"], 7, 5],
      10, ["case", ["get", "selected"], 11, 8],
    ],
    "line-opacity": ["case", ["get", "selected"], 0.95, 0.5],
  },
};

const routeLine: Omit<LineLayerSpecification, "id" | "source"> = {
  type: "line",
  layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] },
  paint: {
    "line-color": ["get", "color"],
    "line-width": [
      "interpolate",
      ["linear"],
      ["zoom"],
      4, ["case", ["get", "selected"], 4, 2.5],
      10, ["case", ["get", "selected"], 7, 4],
    ],
    // Unselected routes recede but stay legible enough to click.
    "line-opacity": ["case", ["get", "selected"], 1, 0.42],
  },
};

const checkpointCircle: Omit<CircleLayerSpecification, "id" | "source"> = {
  type: "circle",
  paint: {
    "circle-color": ["get", "color"],
    "circle-radius": [
      "interpolate",
      ["linear"],
      ["zoom"],
      4, ["case", ["get", "selected"], 3.5, 2],
      10, ["case", ["get", "selected"], 6, 3.5],
    ],
    "circle-stroke-width": ["case", ["get", "selected"], 1.5, 1],
    "circle-stroke-color": "#ffffff",
    "circle-opacity": ["case", ["get", "selected"], 1, 0.55],
    "circle-stroke-opacity": ["case", ["get", "selected"], 1, 0.55],
  },
};

/** A wider invisible circle so checkpoints are easy to hit on touch screens. */
const checkpointHit: Omit<CircleLayerSpecification, "id" | "source"> = {
  type: "circle",
  paint: {
    "circle-color": "#000000",
    "circle-opacity": 0,
    "circle-radius": 14,
  },
};

const endpointCircle: Omit<CircleLayerSpecification, "id" | "source"> = {
  type: "circle",
  paint: {
    "circle-color": [
      "case",
      ["==", ["get", "kind"], "origin"],
      "#101828",
      "#008F88",
    ],
    "circle-radius": 7,
    "circle-stroke-width": 3,
    "circle-stroke-color": "#ffffff",
  },
};

/**
 * Origin and destination pins.
 *
 * `icon-anchor: "bottom"` matches the assets' documented anchor - the pin tip
 * sits at (16, 38) of a 32x40 artboard - so the pin points at its coordinate
 * instead of floating centred over it. Overlap is allowed because there are
 * only ever two, and dropping either one would be worse than a collision.
 */
const endpointPin: Omit<SymbolLayerSpecification, "id" | "source"> = {
  type: "symbol",
  layout: {
    "icon-image": [
      "case",
      ["==", ["get", "kind"], "origin"],
      ICON_ORIGIN,
      ICON_DESTINATION,
    ],
    "icon-anchor": "bottom",
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
    // Scaled down when zoomed out so the pins stay proportionate to the
    // route line, and never above 1 so they keep their original proportions.
    "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.62, 7, 0.82, 11, 1],
  },
};

/**
 * Weather and severe-warning indicators.
 *
 * Collision detection is left on (`icon-allow-overlap: false`) with padding,
 * which is what keeps a dense corridor from turning into a wall of badges:
 * MapLibre drops the lower-priority icons as the map zooms out and restores
 * them on zoom in.
 */
const conditionIcon: Omit<SymbolLayerSpecification, "id" | "source"> = {
  type: "symbol",
  layout: {
    "icon-image": ["get", "icon"],
    "icon-anchor": "center",
    "icon-allow-overlap": false,
    "icon-ignore-placement": false,
    // Breathing room between badges, in pixels.
    "icon-padding": 6,
    "symbol-sort-key": ["-", 0, ["get", "priority"]],
    // The rain and snow glyphs share a cloud shape, so the asset README asks
    // for 20px or larger to keep them apart. The 24px artboard never scales
    // below 0.85 (20.4px) for that reason.
    "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.85, 9, 1],
    // Offset clear of the checkpoint dot it annotates.
    "icon-offset": [0, -14],
  },
};

const endpointLabel: Omit<SymbolLayerSpecification, "id" | "source"> = {
  type: "symbol",
  layout: {
    "text-field": ["get", "label"],
    "text-size": 11,
    "text-offset": [0, 1.4],
    "text-anchor": "top",
    "text-max-width": 12,
    "text-allow-overlap": false,
  },
  paint: {
    "text-color": "#101828",
    "text-halo-color": "#ffffff",
    "text-halo-width": 1.6,
  },
};

/** Install sources and layers. Safe to call once after the style loads. */
export function installLayers(map: MapLibreMap): void {
  const empty: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: [],
  };

  for (const id of [
    ROUTES_SOURCE,
    CHECKPOINTS_SOURCE,
    ENDPOINTS_SOURCE,
    CONDITIONS_SOURCE,
  ]) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "geojson", data: empty });
    }
  }

  const add = (id: string, source: string, spec: object) => {
    if (!map.getLayer(id)) {
      map.addLayer({ id, source, ...spec } as never);
    }
  };

  add(ROUTE_CASING_LAYER, ROUTES_SOURCE, routeCasing);
  add(ROUTE_LINE_LAYER, ROUTES_SOURCE, routeLine);
  add(CHECKPOINT_LAYER, CHECKPOINTS_SOURCE, checkpointCircle);
  add(CHECKPOINT_HIT_LAYER, CHECKPOINTS_SOURCE, checkpointHit);
  add(CONDITION_LAYER, CONDITIONS_SOURCE, conditionIcon);
  // The circle endpoints are installed first and act as the fallback: if the
  // SVG icons fail to rasterise, they stay visible and the map still reads.
  add(ENDPOINT_LAYER, ENDPOINTS_SOURCE, endpointCircle);
  add(ENDPOINT_PIN_LAYER, ENDPOINTS_SOURCE, endpointPin);
  add(ENDPOINT_LABEL_LAYER, ENDPOINTS_SOURCE, endpointLabel);

  // Until the icons are registered the pin layer would render nothing, so the
  // circles own the endpoints and the pins stay hidden.
  setLayerVisibility(map, [ENDPOINT_PIN_LAYER], false);
}

/**
 * Promote the SVG pins once their images are registered.
 *
 * Called with the set of icons that failed to load; the circle fallback is
 * kept wherever its pin is unavailable, so a missing asset degrades styling
 * rather than losing the marker.
 */
export function activateIconMarkers(
  map: MapLibreMap,
  failedIcons: readonly string[],
): void {
  const pinsAvailable =
    !failedIcons.includes(ICON_ORIGIN) && !failedIcons.includes(ICON_DESTINATION);

  setLayerVisibility(map, [ENDPOINT_PIN_LAYER], pinsAvailable);
  setLayerVisibility(map, [ENDPOINT_LAYER], !pinsAvailable);
}

export function setLayerVisibility(
  map: MapLibreMap,
  layerIds: string[],
  visible: boolean,
): void {
  for (const id of layerIds) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  }
}

export function updateSource(
  map: MapLibreMap,
  sourceId: string,
  data: GeoJSON.FeatureCollection,
): void {
  const source = map.getSource(sourceId);
  if (source && "setData" in source) {
    (source as GeoJSONSource).setData(data);
  }
}
