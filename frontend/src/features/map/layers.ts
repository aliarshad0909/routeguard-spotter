import type {
  CircleLayerSpecification,
  GeoJSONSource,
  LineLayerSpecification,
  Map as MapLibreMap,
  SymbolLayerSpecification,
} from "maplibre-gl";

import type { TripPlan, TripRoute } from "@/types";
import { RISK_STYLES } from "@/utils/risk";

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

export const ROUTE_CASING_LAYER = "rg-route-casing";
export const ROUTE_LINE_LAYER = "rg-route-line";
export const CHECKPOINT_LAYER = "rg-checkpoint-circle";
export const CHECKPOINT_HIT_LAYER = "rg-checkpoint-hit";
export const ENDPOINT_LAYER = "rg-endpoint-circle";
export const ENDPOINT_LABEL_LAYER = "rg-endpoint-label";

export const INTERACTIVE_LAYERS = [
  ROUTE_LINE_LAYER,
  CHECKPOINT_HIT_LAYER,
] as const;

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

  for (const id of [ROUTES_SOURCE, CHECKPOINTS_SOURCE, ENDPOINTS_SOURCE]) {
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
  add(ENDPOINT_LAYER, ENDPOINTS_SOURCE, endpointCircle);
  add(ENDPOINT_LABEL_LAYER, ENDPOINTS_SOURCE, endpointLabel);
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
